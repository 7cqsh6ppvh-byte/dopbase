// Helpers shared by the CLI specs: a pseudo-terminal for commands that need
// one, a CLI login in a fresh client dir, throwaway instances for the server
// lifecycle and offline admin commands, and a TCP proxy that can be cut to
// make the server look down.
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createWriteStream } from "node:fs";
import { chmod, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import {
  createServer,
  connect,
  type Server as NetServer,
  type Socket,
} from "node:net";
import { join } from "node:path";
import {
  ROOT,
  expect,
  test,
  type Account,
  type App,
} from "../harness/index.ts";
import {
  binaryPath,
  cleanEnv,
  freePort,
  waitForHealth,
} from "../harness/server.ts";

/** Removes ANSI escape sequences, so pty output can be matched as text. */
export function plain(text: string): string {
  return text
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "")
    .replace(/\x1b[()][A-Za-z0-9]/g, "")
    .replace(/\r/g, "");
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export type PtyStep = {
  /** Text to wait for in the output (ANSI codes are ignored). */
  wait: string | RegExp;
  /** What to type once it shows, e.g. "y\r" or "\x03" for Ctrl+C. */
  send: string;
};

export type PtyResult = { code: number | null; output: string };

/**
 * Runs `dopbase <args>` in a pseudo-terminal through `script(1)`, for
 * commands that refuse to run without one (password prompts, confirmations,
 * the secret editor). Each step waits for a prompt and types the answer.
 *
 * Commands run this way don't count toward coverage; every one of them also
 * has a plain `app.cli`/`app.cliRaw` call in its test.
 */
export async function pty(
  args: string[],
  opts: {
    env: Record<string, string>;
    steps?: PtyStep[];
    timeoutMs?: number;
  },
): Promise<PtyResult> {
  // script(1) refuses a socket or a FIFO as its input on macOS, and Node's
  // stdio is a socket, so keystrokes reach it through `cat |`. cat only ends
  // when its input closes, so script's exit code comes back as a marker
  // line, and seeing it closes the input.
  const inner = [binaryPath(), ...args].map(shellQuote).join(" ");
  const scriptCommand =
    process.platform === "darwin"
      ? `script -q /dev/null ${inner}`
      : `script -qfec ${shellQuote(inner)} /dev/null`;
  const run = `cat | { ${scriptCommand}; printf '\\n${EXIT_MARKER}%s\\n' "$?"; }`;
  // Its own process group, so a kill reaches cat and script too. Killing
  // only sh would leave them holding the pipes, and "close" would never come.
  const child = spawn("sh", ["-c", run], {
    env: cleanEnv({ TERM: "xterm-256color", ...opts.env }),
    detached: true,
  });
  let raw = "";
  let code: number | null = null;
  let exited = false;
  let closedYet = false;
  let timedOut = false;
  let waiter: (() => void) | undefined;
  const killGroup = () => {
    try {
      process.kill(-child.pid!, "SIGKILL");
    } catch {
      // Already gone.
    }
  };
  const onData = (chunk: Buffer) => {
    raw += chunk.toString();
    // Wait for the newline printf ends with: a chunk can split the code.
    const marker = raw.match(new RegExp(`${EXIT_MARKER}(\\d+)\\r?\\n`));
    if (marker && !exited) {
      code = Number(marker[1]);
      raw = raw.slice(0, marker.index);
      exited = true;
      child.stdin.end();
    }
    waiter?.();
  };
  child.stdout.on("data", onData);
  child.stderr.on("data", onData);
  const closed = once(child, "close").then(() => {
    closedYet = true;
    exited = true;
    waiter?.();
  });
  const timeoutMs = opts.timeoutMs ?? 30_000;
  const timer = setTimeout(() => {
    timedOut = true;
    killGroup();
  }, timeoutMs);

  let cursor = 0;
  try {
    for (const step of opts.steps ?? []) {
      await new Promise<void>((done, fail) => {
        const check = () => {
          const text = plain(raw).slice(cursor);
          let index = -1;
          let length = 0;
          if (typeof step.wait === "string") {
            index = text.indexOf(step.wait);
            length = step.wait.length;
          } else {
            const found = step.wait.exec(text);
            if (found) {
              index = found.index;
              length = found[0].length;
            }
          }
          if (index >= 0) {
            cursor += index + length;
            waiter = undefined;
            done();
          } else if (exited) {
            waiter = undefined;
            const why = timedOut
              ? `was still waiting after ${timeoutMs} ms for`
              : "exited before showing";
            fail(
              new Error(
                `dopbase ${args.join(" ")} ${why} ${String(step.wait)}:\n${plain(raw)}`,
              ),
            );
          }
        };
        waiter = check;
        check();
      });
      child.stdin.write(step.send);
    }
    await closed;
    if (timedOut) {
      throw new Error(
        `dopbase ${args.join(" ")} didn't finish within ${timeoutMs} ms:\n${plain(raw)}`,
      );
    }
    return { code, output: plain(raw) };
  } finally {
    clearTimeout(timer);
    if (!closedYet) {
      child.stdin.end();
      killGroup();
    }
    try {
      await test.info().attach(`pty: dopbase ${args.join(" ")}`, {
        body: plain(raw),
        contentType: "text/plain",
      });
    } catch {
      // Outside a test.
    }
  }
}

const EXIT_MARKER = "__dopbase_pty_exit__:";

/** A fresh directory under the file's server root. */
export async function tempDir(app: App, prefix: string): Promise<string> {
  const base = join(app.server.root, "work");
  await mkdir(base, { recursive: true });
  return mkdtemp(join(base, `${prefix}-`));
}

/** A child command for `dopbase run` that prints the value of `key`. */
export function printVar(key: string): string[] {
  return ["sh", "-c", `printf %s "$${key}"`];
}

/**
 * The value `dopbase run <ref>` injects for `key`, read back by a child
 * shell, as root.
 */
export async function injected(
  app: App,
  ref: string,
  key: string,
): Promise<string> {
  const result = await app.cli(["run", ref, "--", ...printVar(key)]).ok();
  return result.stdout;
}

/** Env for a CLI process signed in as `account` (root by default). */
export async function signedInEnv(
  app: App,
  account: Account = ROOT,
): Promise<Record<string, string>> {
  return {
    ...app.server.cliEnv,
    DOPBASE_DATA_DIR: await app.cliLogin(account),
  };
}

/** Env for a CLI process with an empty client dir of its own. */
export async function freshClientEnv(
  app: App,
  prefix = "client",
): Promise<Record<string, string>> {
  return {
    ...app.server.cliEnv,
    DOPBASE_DATA_DIR: await tempDir(app, prefix),
  };
}

/**
 * Runs `dopbase login --browser` with `env` and approves (or denies) the
 * code it prints through `account`'s browser session, the way a person
 * would in the Admin UI.
 */
export async function browserLogin(
  app: App,
  env: Record<string, string>,
  opts: { account?: Account; decision?: "approve" | "deny" } = {},
) {
  const approver = await app.apiAs(opts.account ?? ROOT);
  const route =
    opts.decision === "deny" ? "/auth/cli/deny" : "/auth/cli/approve";
  let answered: Promise<unknown> | undefined;
  // Kept until the login finishes, so a failed approval surfaces as itself
  // instead of as an unhandled rejection mid-login.
  let answerError: { error: unknown } | undefined;
  const result = await app.cliRaw(["login", "--browser"], {
    env,
    timeoutMs: 45_000,
    onStderr: (text) => {
      const code = text.match(/shows this code:\s+(\S+)/)?.[1];
      if (code && !answered) {
        answered = approver
          .send("POST", route, { userCode: code }, { record: false })
          .catch((error: unknown) => {
            answerError = { error };
          });
      }
    },
  });
  await answered;
  if (answerError) throw answerError.error;
  return result;
}

/** Gives `user` a level on a project through the API, as root. */
export async function grant(
  app: App,
  user: { id: string },
  project: string,
  level: "metadata" | "read" | "write" | "project_manager",
): Promise<void> {
  await app.api.must(
    "PUT",
    "/grants",
    {
      principalType: "user",
      principalId: user.id,
      scopeType: "project",
      scope: project,
      level,
    },
    { record: false },
  );
}

/** A file in a fresh temp dir with these contents. */
export async function writeTemp(
  app: App,
  name: string,
  contents: string,
): Promise<string> {
  const path = join(await tempDir(app, "file"), name);
  await writeFile(path, contents);
  return path;
}

/** Writes an executable shell script and returns its path. */
export async function script(
  app: App,
  name: string,
  body: string,
): Promise<string> {
  const path = join(await tempDir(app, "bin"), name);
  await writeFile(path, `#!/bin/sh\n${body}\n`);
  await chmod(path, 0o755);
  return path;
}

/**
 * A data dir and HOME of its own, for `server` and offline `admin` commands
 * that must not touch the file's shared server.
 */
export class Instance {
  readonly app: App;
  readonly dir: string;
  readonly dataDir: string;
  readonly env: Record<string, string>;
  port = 0;
  private readonly foreground: ChildProcess[] = [];

  private constructor(app: App, dir: string) {
    this.app = app;
    this.dir = dir;
    this.dataDir = join(dir, "data");
    this.env = { HOME: dir };
  }

  static async create(app: App, prefix = "instance"): Promise<Instance> {
    const instance = new Instance(app, await tempDir(app, prefix));
    instance.port = await freePort();
    return instance;
  }

  get url(): string {
    return `http://127.0.0.1:${this.port}`;
  }

  /** Listener options for `server start`. */
  get listen(): string[] {
    return [
      "--host",
      "127.0.0.1",
      "--port",
      String(this.port),
      "--public-url",
      this.url,
    ];
  }

  /** `dopbase --data-dir <dir> <args>` with this instance's HOME. */
  cli(args: string[], env: Record<string, string> = {}) {
    return this.app.cliRaw(["--data-dir", this.dataDir, ...args], {
      env: { ...this.env, ...env },
      timeoutMs: 45_000,
    });
  }

  /** `server setup --email` and the generated password. */
  async setup(email = "owner@dopbase.com"): Promise<string> {
    const result = await this.cli([
      "--json",
      "server",
      "setup",
      "--email",
      email,
    ]).json();
    expect(result.initialized).toBe(true);
    return result.password as string;
  }

  /**
   * Starts `server start <args>` in the foreground as a child process and
   * waits for it to answer health (or, for a fresh instance, to print its
   * setup token). Stopped by `stop()`.
   */
  async startForeground(
    args: string[] = [],
    env: Record<string, string> = {},
  ): Promise<{ log: () => Promise<string> }> {
    const logPath = join(this.dir, `foreground-${this.foreground.length}.log`);
    const log = createWriteStream(logPath);
    const child = spawn(
      binaryPath(),
      ["--data-dir", this.dataDir, "server", "start", ...this.listen, ...args],
      { env: cleanEnv({ ...this.env, DOPBASE_ROOT_EMAIL: "", ...env }) },
    );
    child.stdout.pipe(log);
    child.stderr.pipe(log);
    this.foreground.push(child);
    await waitForHealth(this.url);
    return { log: () => readFile(logPath, "utf8") };
  }

  /** Stops foreground children and any background server. */
  async stop(): Promise<void> {
    for (const child of this.foreground) {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill("SIGTERM");
        await once(child, "exit");
      }
    }
    this.foreground.length = 0;
    await this.app.cliRaw(
      ["--data-dir", this.dataDir, "server", "stop", "--timeout", "2"],
      { env: this.env, record: false },
    );
  }
}

/** POST /api/v1/auth/login with a password; returns the status code. */
export async function passwordLogin(
  url: string,
  email: string,
  password: string,
): Promise<number> {
  const response = await fetch(`${url}/api/v1/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password, sessionKind: "browser" }),
  });
  return response.status;
}

/**
 * A TCP proxy in front of the server. CLI calls through `proxy.url` reach
 * the server until `cut()`, after which connections are refused, the way a
 * stopped server looks to the CLI.
 */
export class Proxy {
  private readonly server: NetServer;
  private readonly sockets: Set<Socket>;
  readonly port: number;

  private constructor(server: NetServer, sockets: Set<Socket>, port: number) {
    this.server = server;
    this.sockets = sockets;
    this.port = port;
  }

  static async start(targetPort: number): Promise<Proxy> {
    const sockets = new Set<Socket>();
    const server = createServer((client) => {
      const upstream = connect(targetPort, "127.0.0.1");
      sockets.add(client);
      sockets.add(upstream);
      client.pipe(upstream).pipe(client);
      const drop = () => {
        client.destroy();
        upstream.destroy();
        sockets.delete(client);
        sockets.delete(upstream);
      };
      client.on("error", drop);
      upstream.on("error", drop);
      client.on("close", drop);
      upstream.on("close", drop);
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    return new Proxy(server, sockets, port);
  }

  get url(): string {
    return `http://127.0.0.1:${this.port}`;
  }

  /** Closes the listener and every open connection. */
  async cut(): Promise<void> {
    for (const socket of this.sockets) socket.destroy();
    await new Promise<void>((done) => this.server.close(() => done()));
  }
}

// node:sqlite has no type definitions in this workspace, so it is loaded by
// name at runtime.
const SQLITE = "node:sqlite";

async function open(dataDir: string, readOnly: boolean) {
  const { DatabaseSync } = await import(SQLITE);
  const db = new DatabaseSync(join(dataDir, "dopbase.db"), { readOnly });
  db.exec("PRAGMA busy_timeout = 5000");
  return db;
}

/** Runs one SQL statement against the instance database in `dataDir`. */
export async function sql(
  dataDir: string,
  statement: string,
  ...params: unknown[]
): Promise<void> {
  const db = await open(dataDir, false);
  try {
    db.prepare(statement).run(...params);
  } finally {
    db.close();
  }
}

/** Reads rows from the instance database in `dataDir`. */
export async function query<T = Record<string, unknown>>(
  dataDir: string,
  statement: string,
  ...params: unknown[]
): Promise<T[]> {
  const db = await open(dataDir, true);
  try {
    return db.prepare(statement).all(...params) as T[];
  } finally {
    db.close();
  }
}

// Helpers shared by the journeys: the bits of the Admin UI and the CLI that
// several stories go through.
import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createWriteStream, existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, type Locator, type Page } from "@playwright/test";
import { ApiClient, type ApiCall } from "../harness/api.ts";
import {
  ROOT_PASSWORD,
  test,
  type Account,
  type App,
} from "../harness/index.ts";
import {
  binaryPath,
  cleanEnv,
  freePort,
  runCli,
  waitForHealth,
} from "../harness/server.ts";

/**
 * A named step whose screenshot comes from `page`, for a second person's
 * browser. `step()` always shoots the test's own `page`.
 */
export async function stepOn<T>(
  page: Page,
  title: string,
  body: () => Promise<T>,
): Promise<T> {
  return test.step(title, async () => {
    const result = await body();
    if (!page.isClosed()) {
      try {
        await test.info().attach(`screenshot: ${title}`, {
          body: await page.screenshot(),
          contentType: "image/png",
        });
      } catch {
        // A page mid-navigation can refuse a screenshot.
      }
    }
    return result;
  });
}

/**
 * Some actions open "Confirm your password" before they go through. Clicks
 * through `trigger`, types `password` if that dialog shows, and waits until
 * `done` is visible (or hidden, with `{ hidden: true }`).
 */
export async function withReauth(
  page: Page,
  trigger: () => Promise<void>,
  done: Locator,
  opts: { hidden?: boolean; password?: string } = {},
): Promise<void> {
  await trigger();
  const reauth = page.getByRole("dialog", { name: "Confirm your password" });
  const finished = async () =>
    opts.hidden ? !(await done.isVisible()) : await done.isVisible();
  await expect
    .poll(async () => (await reauth.isVisible()) || (await finished()))
    .toBe(true);
  if (await reauth.isVisible()) {
    await reauth.getByLabel("Password").fill(opts.password ?? ROOT_PASSWORD);
    await reauth.getByRole("button", { name: "Confirm" }).click();
    await expect(reauth).toBeHidden();
  }
  if (opts.hidden) await expect(done).toBeHidden();
  else await expect(done).toBeVisible();
}

/** A client data dir nobody has used yet, like a fresh CI runner. */
export async function freshClientDir(app: App, name: string): Promise<string> {
  const dir = join(app.server.root, app.uniq(`runner-${name}`));
  await mkdir(dir, { recursive: true });
  return dir;
}

/** The CLI env for a runner or personal token, with no saved login. */
export function tokenEnv(
  app: App,
  token: string,
  dataDir: string,
): Record<string, string> {
  return {
    ...app.server.cliEnv,
    DOPBASE_TOKEN: token,
    DOPBASE_DATA_DIR: dataDir,
  };
}

export type Level = "none" | "metadata" | "read" | "write" | "manage";

/**
 * Gives `principal` a level on one environment as root, through the API.
 * Setup only: it doesn't count toward coverage.
 */
export async function grantEnvironment(
  app: App,
  principal: { id: string; type?: "user" | "agent" },
  environmentId: string,
  level: Level,
): Promise<{ id: string }> {
  return app.api.must(
    "PUT",
    "/grants",
    {
      principalType: principal.type ?? "user",
      principalId: principal.id,
      scopeType: "environment",
      scope: environmentId,
      level,
    },
    { record: false },
  );
}

/** `sh -c` that prints one variable with no newline, for `dopbase run`. */
export function printVar(name: string): string[] {
  return ["sh", "-c", `printf %s "$${name}"`];
}

/**
 * A server the test starts and stops itself, on a data dir that outlives
 * the process. The harness server can't do that: its `stop()` also deletes
 * the data dir, and offline commands such as `admin factory-reset` need the
 * server stopped with its files still there.
 */
export class LocalServer {
  readonly root: string;
  readonly dataDir: string;
  readonly logPath: string;
  url = "";
  setupToken?: string;
  private child?: ChildProcess;
  private closed?: Promise<void>;

  constructor(root: string) {
    this.root = root;
    this.dataDir = join(root, "data");
    this.logPath = join(root, "server.log");
  }

  /** CLI env pointing at this server, with client state under `root`. */
  cliEnv(clientDir = join(this.root, "client")): Record<string, string> {
    return {
      HOME: this.root,
      DOPBASE_URL: this.url,
      DOPBASE_DATA_DIR: clientDir,
    };
  }

  /** Boots on the data dir; on an empty one, also waits for the setup token. */
  async start(): Promise<void> {
    const fresh = !existsSync(join(this.dataDir, "dopbase.db"));
    await mkdir(this.root, { recursive: true });
    const port = await freePort();
    this.url = `http://127.0.0.1:${port}`;
    this.setupToken = undefined;
    const log = createWriteStream(this.logPath, { flags: "a" });
    const child = spawn(
      binaryPath(),
      [
        "--data-dir",
        this.dataDir,
        "server",
        "start",
        "--host",
        "127.0.0.1",
        "--port",
        String(port),
        "--public-url",
        this.url,
      ],
      { env: cleanEnv({ HOME: this.root, DOPBASE_ROOT_EMAIL: "" }) },
    );
    this.child = child;
    // "close" comes after both pipes end, so no chunk reaches an ended log.
    // stop() awaits it too, so the log is complete once the server stops.
    // A failed spawn (e.g. a missing binary) emits only "error", which would
    // crash the worker without a listener and never reach "close".
    this.closed = new Promise<void>((done) => {
      child.once("close", () => log.end(done));
      child.on("error", (error) => {
        log.write(`spawn error: ${error.message}\n`);
        log.end(done);
      });
    });
    let output = "";
    const token = new Promise<void>((done, fail) => {
      const onData = (chunk: Buffer) => {
        log.write(chunk);
        output += chunk.toString();
        // The trailing \s waits for the whole token when a chunk splits it.
        const match = output.match(/^(setup_\S+)\s/m);
        if (match && !this.setupToken) {
          this.setupToken = match[1];
          done();
        }
      };
      child.stdout!.on("data", onData);
      child.stderr!.on("data", onData);
      child.once("exit", (code) =>
        fail(new Error(`Server exited with code ${code}:\n${output}`)),
      );
      child.once("error", (error) =>
        fail(new Error(`Server failed to start: ${error.message}`)),
      );
    });
    token.catch(() => undefined);
    // Settles only on a failure, so a dead server stops the health wait.
    const died = token.then(() => new Promise<never>(() => undefined));
    try {
      await Promise.race([waitForHealth(this.url), died]);
      if (fresh) await token;
    } catch (error) {
      // Don't leave a half-started server holding the port and data dir.
      await this.stop();
      throw error;
    }
  }

  /** Stops the process and keeps every file. */
  async stop(): Promise<void> {
    const child = this.child;
    const closed = this.closed;
    this.child = undefined;
    this.closed = undefined;
    if (!child) return;
    if (child.exitCode === null && child.signalCode === null) {
      child.kill("SIGTERM");
    }
    await closed;
  }

  async log(): Promise<string> {
    return existsSync(this.logPath) ? readFile(this.logPath, "utf8") : "";
  }

  /** An API session signed in with a password, like `app.apiAs`. */
  async apiAs(account: Account): Promise<ApiClient> {
    const calls: ApiCall[] = [];
    const anonymous = await ApiClient.create(this.url, account.email, calls);
    const login = await anonymous.send(
      "POST",
      "/auth/login",
      {
        email: account.email,
        password: account.password,
        sessionKind: "browser",
      },
      { record: false },
    );
    await anonymous.dispose();
    expect(login.ok, JSON.stringify(login.body)).toBe(true);
    return ApiClient.create(this.url, account.email, calls, {
      "x-dopbase-csrf": login.data.csrfToken,
      cookie: login.cookies.join("; "),
    });
  }

  /**
   * Signs a new CLI client dir in as `account` with `login --browser`,
   * approving the code over the API, and returns the env to use it.
   */
  async cliLogin(account: Account): Promise<Record<string, string>> {
    const env = this.cliEnv(join(this.root, `client-${randomUUID()}`));
    const api = await this.apiAs(account);
    let approval: Promise<unknown> | undefined;
    // Kept until the login finishes, so a failed approval surfaces as itself
    // instead of as an unhandled rejection mid-login.
    let approvalError: { error: unknown } | undefined;
    let result: Awaited<ReturnType<typeof runCli>>;
    try {
      result = await runCli(["login", "--browser"], {
        env,
        timeoutMs: 45_000,
        onStderr: (text) => {
          const code = text.match(/shows this code:\s+(\S+)/)?.[1];
          if (code && !approval)
            approval = api
              .send(
                "POST",
                "/auth/cli/approve",
                { userCode: code },
                { record: false },
              )
              .catch((error: unknown) => {
                approvalError = { error };
              });
        },
      });
      await approval;
    } finally {
      await api.dispose();
    }
    if (approvalError) throw approvalError.error;
    expect(result.code, result.stderr).toBe(0);
    return env;
  }
}

/**
 * Runs the CLI in a pseudo-terminal, for commands that insist on one, and
 * types each reply once its prompt shows. Uses Python's pty module, which
 * macOS and Linux both ship.
 */
export async function runInTerminal(
  args: string[],
  opts: {
    env: Record<string, string>;
    replies: { prompt: RegExp; text: string }[];
  },
): Promise<{ code: number | null; output: string }> {
  const pending = [...opts.replies];
  const child = spawn(
    "python3",
    [
      "-c",
      "import pty, sys\nsys.exit(pty.spawn(sys.argv[1:]) >> 8)",
      binaryPath(),
      ...args,
    ],
    { env: cleanEnv({ TERM: "xterm", ...opts.env }) },
  );
  let output = "";
  let unanswered = "";
  const onData = (chunk: Buffer) => {
    output += chunk.toString();
    unanswered += chunk.toString();
    // Prompts redraw as you type, so only output since the last reply counts.
    while (pending[0] && pending[0].prompt.test(unanswered)) {
      child.stdin.write(`${pending.shift()!.text}\r`);
      unanswered = "";
    }
  };
  child.stdout.on("data", onData);
  child.stderr.on("data", onData);
  const timer = setTimeout(() => child.kill("SIGKILL"), 60_000);
  // "close" waits for both pipes too, so the tail of the output is kept.
  const [code] = (await once(child, "close")) as [number | null];
  clearTimeout(timer);
  // Drop terminal escapes so the output reads like a log.
  return { code, output: output.replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, "") };
}

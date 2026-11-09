// Starts a real Dopbase server for end-to-end tests and runs the CLI against
// it. The boot flow matches app/scripts/verify-backend.sh: a fresh data dir,
// the setup token from the server log, then POST /api/v1/bootstrap/admin.
//
// Only node: modules are used here, so the same code runs under Bun (the CLI
// suite) and under Node (Playwright).
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export const ROOT_EMAIL = "root@dopbase.com";
export const ROOT_PASSWORD = "e2e-fixture-password-123";

export type Server = {
  url: string;
  dataDir: string;
  /** Env for CLI calls: points at this server and keeps client config in the temp dir. */
  cliEnv: Record<string, string>;
  stop: () => Promise<void>;
};

export type CliResult = {
  code: number | null;
  stdout: string;
  stderr: string;
};

/** The binary under test. Set DOPBASE_BIN to test a different build. */
export function binaryPath(): string {
  return (
    process.env.DOPBASE_BIN ??
    resolve(import.meta.dirname, "../app/target/release/dopbase")
  );
}

// Child processes get PATH and the values set here, nothing else. A
// DOPBASE_TOKEN or DOPBASE_URL in your shell must never reach a test.
function cleanEnv(extra: Record<string, string>): Record<string, string> {
  return { PATH: process.env.PATH ?? "", ...extra };
}

function freePort(): Promise<number> {
  return new Promise((done, fail) => {
    const probe = createServer();
    probe.on("error", fail);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const port = typeof address === "object" && address ? address.port : 0;
      probe.close(() => done(port));
    });
  });
}

function waitForSetupToken(child: ChildProcess): Promise<string> {
  return new Promise((done, fail) => {
    let log = "";
    const timer = setTimeout(
      () => fail(new Error(`No setup token after 15s:\n${log}`)),
      15_000,
    );
    const onData = (chunk: Buffer) => {
      log += chunk.toString();
      const match = log.match(/^setup_\S+/m);
      if (match) {
        clearTimeout(timer);
        done(match[0]);
      }
    };
    child.stdout?.on("data", onData);
    child.stderr?.on("data", onData);
    child.once("exit", (code) => {
      clearTimeout(timer);
      fail(new Error(`Server exited with code ${code}:\n${log}`));
    });
  });
}

async function waitForHealth(url: string): Promise<void> {
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      if ((await fetch(`${url}/api/v1/health`)).ok) return;
    } catch {
      // Not listening yet.
    }
    await new Promise((wait) => setTimeout(wait, 250));
  }
  throw new Error(`Server at ${url} never became healthy`);
}

/** Starts a fresh server with root claimed. Pass a port to pin it. */
export async function startServer(port?: number): Promise<Server> {
  const root = await mkdtemp(join(tmpdir(), "dopbase-e2e-"));
  const dataDir = join(root, "data");
  const listenPort = port ?? (await freePort());
  const url = `http://127.0.0.1:${listenPort}`;

  const child = spawn(
    binaryPath(),
    [
      "--data-dir",
      dataDir,
      "server",
      "start",
      "--host",
      "127.0.0.1",
      "--port",
      String(listenPort),
      "--public-url",
      url,
    ],
    { env: cleanEnv({ HOME: root, DOPBASE_ROOT_EMAIL: "" }) },
  );

  const stop = async () => {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill("SIGTERM");
      await once(child, "exit");
    }
    await rm(root, { recursive: true, force: true });
  };

  try {
    const setupToken = await waitForSetupToken(child);
    await waitForHealth(url);

    const claim = await fetch(`${url}/api/v1/bootstrap/admin`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        setupToken,
        email: ROOT_EMAIL,
        password: ROOT_PASSWORD,
      }),
    });
    if (!claim.ok) {
      throw new Error(
        `Claiming root failed: ${claim.status} ${await claim.text()}`,
      );
    }
  } catch (error) {
    await stop();
    throw error;
  }

  return {
    url,
    dataDir,
    cliEnv: {
      HOME: root,
      DOPBASE_URL: url,
      DOPBASE_DATA_DIR: join(root, "client"),
    },
    stop,
  };
}

/** Runs the dopbase CLI with a clean environment plus `env`. */
export async function runCli(
  args: string[],
  env: Record<string, string> = {},
): Promise<CliResult> {
  const child = spawn(binaryPath(), args, { env: cleanEnv(env) });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk) => (stdout += chunk));
  child.stderr.on("data", (chunk) => (stderr += chunk));
  const [code] = (await once(child, "close")) as [number | null];
  return { code, stdout, stderr };
}

/** Mints a one-time /launch link with `dopbase admin passcode`. */
export async function mintLaunchLink(
  dataDir: string,
  email = ROOT_EMAIL,
): Promise<string> {
  const result = await runCli([
    "--data-dir",
    dataDir,
    "--json",
    "admin",
    "passcode",
    email,
  ]);
  if (result.code !== 0) {
    throw new Error(`admin passcode failed:\n${result.stderr}`);
  }
  const link = result.stdout.match(/\/launch#[^"\s]+/)?.[0];
  if (!link) throw new Error(`No launch link in:\n${result.stdout}`);
  return link;
}

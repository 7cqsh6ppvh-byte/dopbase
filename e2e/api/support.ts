// Helpers shared by the API specs. Setup calls here pass { record: false },
// so they never count toward route coverage; the specs make the calls they
// test themselves.
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  expect,
  type ApiResult,
  type App,
  type Environment,
  type User,
} from "../harness/index.ts";
import { ApiClient } from "../harness/api.ts";
import { startServer } from "../harness/server.ts";

/** Every optional feature on: people and groups, custom roles, SSO. */
export const ALL_FEATURES: Record<string, string> = {
  DOPBASE_RBAC: "true",
  DOPBASE_RBAC_ROLES: "true",
  DOPBASE_SSO: "true",
};

export const QUIET = { record: false } as const;

export type Level =
  "none" | "metadata" | "read" | "write" | "manage" | "project_manager";

/** Asserts an error answer: the status and the error code in `error`. */
export function expectError(
  result: ApiResult,
  status: number,
  code?: string,
): void {
  const detail = `${status} ${code ?? ""} expected, got ${result.status} ${JSON.stringify(result.body)}`;
  expect(result.status, detail).toBe(status);
  expect(result.body?.success, detail).toBe(false);
  if (code)
    expect(Object.keys(result.body?.error ?? {}), detail).toContain(code);
}

/** Asserts a 2xx answer with `success: true` and returns `data`. */
export function expectOk<T = any>(result: ApiResult<T>, status = 200): T {
  expect(
    result.status,
    `expected ${status}, got ${result.status} ${JSON.stringify(result.body)}`,
  ).toBe(status);
  expect(result.body?.success).toBe(true);
  return result.data;
}

/**
 * A new browser session for `account`, not cached like `app.apiAs`. For
 * tests that end sessions (role changes, password changes, logout) and
 * need to sign in again. Dispose it when done.
 */
export async function freshSession(
  app: App,
  account: { email: string; password: string },
): Promise<ApiClient> {
  const client = await ApiClient.create(app.url, "login", []);
  const login = await client.send(
    "POST",
    "/auth/login",
    {
      email: account.email,
      password: account.password,
      sessionKind: "browser",
    },
    QUIET,
  );
  await client.dispose();
  expect(
    login.ok,
    `login ${account.email}: ${JSON.stringify(login.body)}`,
  ).toBe(true);
  return ApiClient.create(app.url, account.email, [], {
    cookie: login.cookies.join("; "),
    "x-dopbase-csrf": login.data.csrfToken,
  });
}

/** Gives `principal` a level on all projects, a project or an environment. */
export async function grant(
  app: App,
  principal: { type?: "user" | "agent" | "group"; id: string },
  level: Level,
  scope: { all: true } | { project: string } | { environment: string } = {
    all: true,
  },
): Promise<{ id: string }> {
  const body =
    "all" in scope
      ? { scopeType: "all" }
      : "project" in scope
        ? { scopeType: "project", scope: scope.project }
        : { scopeType: "environment", scope: scope.environment };
  return app.api.must(
    "PUT",
    "/grants",
    {
      principalType: principal.type ?? "user",
      principalId: principal.id,
      level,
      ...body,
    },
    QUIET,
  );
}

/** A role id by name, or a new custom role. */
export async function customRole(
  app: App,
  opts: {
    name?: string;
    maxLevel?: Level;
    capabilities?: string[];
    tokenMaxLevel?: Level;
  } = {},
): Promise<{ id: string; name: string }> {
  return app.api.must(
    "POST",
    "/roles",
    {
      name: opts.name ?? app.uniq("role"),
      maxLevel: opts.maxLevel ?? "project_manager",
      capabilities: opts.capabilities ?? [],
      ...(opts.tokenMaxLevel ? { tokenMaxLevel: opts.tokenMaxLevel } : {}),
    },
    QUIET,
  );
}

/** A person with a role given by id (custom roles) instead of name. */
export async function userWithRole(app: App, roleId: string): Promise<User> {
  const email = `${app.uniq("user")}@dopbase.com`;
  const password = `pw-${randomBytes(12).toString("hex")}`;
  const created = await app.api.must(
    "POST",
    "/users",
    { email, password, roleId },
    QUIET,
  );
  return { ...created, email, password };
}

/** An AI agent, owned by root unless `as` (its creator) is given. */
export async function agent(
  app: App,
  opts: { as?: ApiClient; name?: string } = {},
): Promise<{ id: string; name: string; ownerId: string }> {
  const api = opts.as ?? app.api;
  return api.must(
    "POST",
    "/agents",
    { name: opts.name ?? app.uniq("bot") },
    QUIET,
  );
}

/** A personal token for a person (`/users`) or an AI agent (`/agents`). */
export async function personalToken(
  app: App,
  owner: { id: string; kind?: "users" | "agents" },
  opts: {
    as?: ApiClient;
    level?: Level;
    scopeType?: "all" | "project" | "environment" | "audit";
    scope?: string;
    name?: string;
  } = {},
): Promise<{ id: string; token: string }> {
  const api = opts.as ?? app.api;
  const created = await api.must(
    "POST",
    `/${owner.kind ?? "users"}/${owner.id}/tokens`,
    {
      name: opts.name ?? app.uniq("tok"),
      level: opts.level ?? "read",
      scopeType: opts.scopeType ?? "all",
      ...(opts.scope ? { scope: opts.scope } : {}),
      expiresIn: "7d",
    },
    QUIET,
  );
  return { id: created.token.id, token: created.plaintextToken };
}

/** A runner token for `env`, as root. */
export async function runnerToken(
  app: App,
  env: Environment,
  name = app.uniq("runner"),
): Promise<{ id: string; token: string }> {
  const created = await app.api.must(
    "POST",
    `/environments/${env.id}/tokens`,
    { name, role: "runner" },
    QUIET,
  );
  return { id: created.token.id, token: created.plaintextToken };
}

export type AuditEvent = {
  id: string;
  action: string;
  actorType: string;
  actorId: string | null;
  actorLabel: string | null;
  projectId: string | null;
  environmentId: string | null;
  resourceType: string | null;
  resourceId: string | null;
  metadata: Record<string, any>;
  createdAt: string;
  seq: number;
};

/** Root's view of the audit log, newest first, filtered by `query`. */
export async function auditEvents(
  app: App,
  query: Record<string, string> = {},
): Promise<AuditEvent[]> {
  const params = new URLSearchParams({ limit: "200", ...query });
  const page = await app.api.must(
    "GET",
    `/audit-events?${params}`,
    undefined,
    QUIET,
  );
  return page.items;
}

/** A multipart/form-data body for `send(…, { headers })`. */
export function multipart(
  fields: Record<
    string,
    string | { filename: string; data: ArrayLike<number> }
  >,
): { body: Buffer; headers: Record<string, string> } {
  const boundary = `----e2e${randomBytes(8).toString("hex")}`;
  const parts: Uint8Array[] = [];
  for (const [name, value] of Object.entries(fields)) {
    const head =
      typeof value === "string"
        ? `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n`
        : `--${boundary}\r\nContent-Disposition: form-data; name="${name}"; filename="${value.filename}"\r\nContent-Type: application/octet-stream\r\n\r\n`;
    parts.push(new TextEncoder().encode(head));
    parts.push(
      typeof value === "string"
        ? new TextEncoder().encode(value)
        : new Uint8Array(value.data),
    );
    parts.push(new TextEncoder().encode("\r\n"));
  }
  parts.push(new TextEncoder().encode(`--${boundary}--\r\n`));
  return {
    body: Buffer.concat(parts),
    headers: { "content-type": `multipart/form-data; boundary=${boundary}` },
  };
}

/** A backup file in this server's data dir, read from disk. */
export function readBackupFile(app: App, key: string): Promise<Buffer> {
  return readFile(join(app.dataDir, "backups", key));
}

/** The master key file of a data dir, as the hex string restore accepts. */
export async function masterKeyHex(dataDir: string): Promise<string> {
  const bytes = await readFile(join(dataDir, "master.key"));
  const text = bytes.toString("utf8").trim();
  return /^[0-9a-f]{64}$/i.test(text) ? text : bytes.toString("hex");
}

/**
 * Boots a second, throwaway 0.2.0 server, seeds one project with a secret,
 * takes a backup and returns the file, its master key and what it holds.
 * For tests that restore a backup onto the file's own fresh server.
 */
export async function backupFromAnotherServer(
  seed: (env: { project: string; key: string }) => string,
): Promise<{
  file: Buffer;
  masterKey: string;
  project: string;
  environment: string;
  key: string;
  value: string;
}> {
  const source = await startServer();
  try {
    const { ROOT_EMAIL, ROOT_PASSWORD } = await import("../harness/server.ts");
    const login = await fetch(`${source.url}/api/v1/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: ROOT_EMAIL,
        password: ROOT_PASSWORD,
        sessionKind: "cli",
      }),
    });
    const token = ((await login.json()) as any).data.token as string;
    const call = async (method: string, path: string, body?: unknown) => {
      const res = await fetch(`${source.url}/api/v1${path}`, {
        method,
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const json: any = await res.json();
      if (!res.ok)
        throw new Error(`${method} ${path}: ${JSON.stringify(json)}`);
      return json.data;
    };
    const project = `restored-${randomBytes(3).toString("hex")}`;
    const key = "RESTORED_KEY";
    const value = seed({ project, key });
    await call("POST", "/projects", { name: project });
    const env = await call("POST", `/projects/${project}/environments`, {
      name: "prod",
    });
    await call("PUT", `/environments/${env.id}/secrets/${key}`, { value });
    const backup = await call("POST", "/backups", { name: "seed" });
    return {
      file: await readFile(join(source.dataDir, "backups", backup.key)),
      masterKey: await masterKeyHex(source.dataDir),
      project,
      environment: "prod",
      key,
      value,
    };
  } finally {
    await source.stop();
  }
}

/** Polls `read` until `done` holds, without fixed sleeps longer than 100ms. */
export async function until<T>(
  read: () => Promise<T>,
  done: (value: T) => boolean,
  timeoutMs = 10_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let value = await read();
  while (!done(value)) {
    if (Date.now() > deadline)
      throw new Error(
        `Timed out waiting, last value: ${JSON.stringify(value)}`,
      );
    await new Promise((wait) => setTimeout(wait, 100));
    value = await read();
  }
  return value;
}

// Helpers shared by the journeys: the bits of the Admin UI and the CLI that
// several stories go through.
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { expect, type Locator, type Page } from "@playwright/test";
import { ROOT_PASSWORD, test, type App } from "../harness/index.ts";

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

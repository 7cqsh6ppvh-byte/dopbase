import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import {
  ROOT_EMAIL,
  about,
  expect,
  step,
  test,
  useServer,
  type App,
} from "../harness/index.ts";
import type { CliRun } from "../harness/cli.ts";
import { confirmPasswordWhenAsked } from "./support.ts";

const app = useServer();

type PendingLogin = { run: CliRun; url: string; code: string };

/**
 * Starts `dopbase login --browser` in a fresh client dir and waits until it
 * prints the approval link and code, the way a person reads them off the
 * terminal. The CLI keeps waiting for the browser after that.
 */
async function startCliLogin(app: App): Promise<PendingLogin> {
  const dir = join(app.server.root, app.uniq("client-approve"));
  await mkdir(dir, { recursive: true });
  let printed: (found: { url: string; code: string }) => void;
  const shown = new Promise<{ url: string; code: string }>(
    (done) => (printed = done),
  );
  const run = app.cliRaw(["login", "--browser"], {
    env: { ...app.server.cliEnv, DOPBASE_DATA_DIR: dir },
    timeoutMs: 45_000,
    onStderr: (text) => {
      const url = text.match(/(http\S+\/cli\/approve\S*)/)?.[1];
      const code = text.match(/shows this code:\s+(\S+)/)?.[1];
      if (url && code) printed({ url, code });
    },
  });
  const found = await Promise.race([
    shown,
    run.then((result) => {
      throw new Error(
        `dopbase login --browser exited early:\n${result.stderr}`,
      );
    }),
  ]);
  return { run, ...found };
}

test(
  "approve a pending CLI login",
  {
    tag: "@auth",
    annotation: about(
      "dopbase login --browser shows a code; the approval page shows the same code and the account, and Approve signs the terminal in.",
    ),
  },
  async ({ page }) => {
    await app.signIn(page);
    await confirmPasswordWhenAsked(page);
    const login = await startCliLogin(app);

    await step("Open the link the terminal printed", async () => {
      await page.goto(login.url);
    });
    await step("The page shows the terminal's code", async () => {
      await expect(page).toHaveURL(/\/cli\/approve/);
      await expect(page.getByTestId("cli-review-code")).toHaveAccessibleName(
        new RegExp(`^Code ${login.code.split("").join("-?")}$`, "i"),
      );
      await expect(page.getByText(`Signs in as ${ROOT_EMAIL}`)).toBeVisible();
    });
    await step("Click Approve", async () => {
      await page.getByRole("button", { name: /^Approve/ }).click();
    });
    await step("The terminal is signed in", async () => {
      await expect(
        page.getByRole("heading", { name: /is signed in$/ }),
      ).toBeVisible();
      await expect(page.getByText(`Signed in as ${ROOT_EMAIL}`)).toBeVisible();
      const result = await login.run;
      expect(result.code, result.stderr).toBe(0);
    });
  },
);

test(
  "deny a pending CLI login",
  {
    tag: "@auth",
    annotation: about(
      "Deny on the approval page refuses the request, and dopbase login --browser fails without signing in.",
    ),
  },
  async ({ page }) => {
    await app.signIn(page);
    const login = await startCliLogin(app);

    await step("Open the link the terminal printed", async () => {
      await page.goto(login.url);
      await expect(page.getByText(`Signs in as ${ROOT_EMAIL}`)).toBeVisible();
    });
    await step("Click Deny", async () => {
      await page.getByRole("button", { name: "Deny" }).click();
    });
    await step("The request is denied", async () => {
      await expect(
        page.getByRole("heading", { name: "Request denied" }),
      ).toBeVisible();
    });
    await step("dopbase login --browser fails", async () => {
      const result = await login.run;
      expect(result.code).not.toBe(0);
    });
  },
);

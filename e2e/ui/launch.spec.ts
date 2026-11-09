import { about, expect, step, test, useServer } from "../harness/index.ts";

const app = useServer();

test(
  "a signed-out visitor lands on the login page",
  {
    tag: "@auth",
    annotation: about(
      "Opening a signed-in page without a session redirects to /login.",
    ),
  },
  async ({ page }) => {
    await step("Open /projects while signed out", async () => {
      await page.goto("/projects");
    });
    await step("The login page is shown", async () => {
      await expect(page).toHaveURL(/\/login/);
    });
  },
);

test(
  "a launch link opens Projects signed in",
  {
    tag: "@auth",
    annotation: about(
      "A one-time link from `dopbase admin passcode` signs root in and lands on Projects.",
    ),
  },
  async ({ page }) => {
    await step(
      "Open a launch link minted with dopbase admin passcode",
      async () => {
        await page.goto(await app.launchLink());
      },
    );
    await step("Projects is shown, signed in", async () => {
      await expect(page).toHaveURL(/\/projects$/);
    });
  },
);

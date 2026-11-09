import { expect, test } from "../fixtures.ts";

test("a signed-out visitor lands on the login page", async ({ page }) => {
  await page.goto("/projects");
  await expect(page).toHaveURL(/\/login/);
});

test("a launch link opens Projects signed in", async ({
  signedInPage: page,
}) => {
  await expect(page).toHaveURL(/\/projects$/);
});

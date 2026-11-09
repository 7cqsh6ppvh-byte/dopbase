import { test as base, expect, type Page } from "@playwright/test";
import { mintLaunchLink } from "./server.ts";

export function dataDir(): string {
  const dir = process.env.E2E_DATA_DIR;
  if (!dir) throw new Error("E2E_DATA_DIR is not set; run through playwright");
  return dir;
}

export const test = base.extend<{ signedInPage: Page }>({
  // Signs in as root through a launch passcode, skipping the login form.
  signedInPage: async ({ page }, use) => {
    await page.goto(await mintLaunchLink(dataDir()));
    await use(page);
  },
});

export { expect };

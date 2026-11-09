import { defineConfig, devices } from "@playwright/test";

// global-setup.ts starts the server on this port, so baseURL is known before
// any worker starts. Set E2E_PORT if it clashes with something local.
export const e2ePort = Number(process.env.E2E_PORT ?? 18390);

export default defineConfig({
  globalSetup: "./global-setup.ts",
  testMatch: "**/*.spec.ts",
  // One shared server holds state, so tests run one at a time.
  workers: 1,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: `http://127.0.0.1:${e2ePort}`,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "api", testDir: "./api" },
    { name: "ui", testDir: "./ui", use: { ...devices["Desktop Chrome"] } },
  ],
});

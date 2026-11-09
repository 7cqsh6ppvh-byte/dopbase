import { e2ePort } from "./playwright.config.ts";
import { startServer } from "./server.ts";

// One server for the whole Playwright run. Tests read the data dir from the
// environment to mint launch links with `dopbase admin passcode`.
export default async function globalSetup() {
  const server = await startServer(e2ePort);
  process.env.E2E_DATA_DIR = server.dataDir;
  return () => server.stop();
}

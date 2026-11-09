import { afterAll, beforeAll, expect, test } from "bun:test";
import pkg from "../../package.json" with { type: "json" };
import { mintLaunchLink, runCli, startServer, type Server } from "../server.ts";

let server: Server;

beforeAll(async () => {
  server = await startServer();
});

afterAll(async () => {
  await server?.stop();
});

test("prints the release version", async () => {
  const result = await runCli(["--version"]);
  expect(result.code).toBe(0);
  expect(result.stdout.trim()).toBe(`v${pkg.version}`);
});

test("admin passcode prints a one-time launch link", async () => {
  const link = await mintLaunchLink(server.dataDir);
  expect(link).toContain("passcode=");
});

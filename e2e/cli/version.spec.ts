import { readFileSync } from "node:fs";
import { about, expect, step, test, useServer } from "../harness/index.ts";

const app = useServer();
const pkg = JSON.parse(
  readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
) as { version: string };

test(
  "prints the release version",
  {
    tag: "@smoke",
    annotation: about(
      "`dopbase --version` prints v plus the version in package.json.",
    ),
  },
  async () => {
    await step("dopbase --version", async () => {
      expect(await app.cliRaw(["--version"]).stdout()).toBe(`v${pkg.version}`);
    });
  },
);

test(
  "admin passcode prints a one-time launch link",
  {
    tag: "@admin",
    annotation: about(
      "`dopbase admin passcode` on the server's data dir prints a /launch link with a passcode.",
    ),
  },
  async () => {
    const result = await step(
      "dopbase --json admin passcode root@dopbase.com",
      async () =>
        app
          .cliRaw([
            "--data-dir",
            app.dataDir,
            "--json",
            "admin",
            "passcode",
            "root@dopbase.com",
          ])
          .stdout(),
    );
    await step("The output holds a /launch link with a passcode", async () => {
      expect(result).toMatch(/\/launch#[^"\s]*passcode=/);
    });
  },
);

test(
  "the CLI signs in through the browser approval flow",
  {
    tag: "@auth",
    annotation: about(
      "The harness signs the CLI in with `dopbase login --browser`, approved over the API, and `client status` then shows the login.",
    ),
  },
  async () => {
    const status = await step("dopbase --json client status", async () =>
      app.cli(["--json", "client", "status"]).json(),
    );
    await step(
      "The status shows a signed-in session for this server",
      async () => {
        expect(JSON.stringify(status)).toContain(app.url);
      },
    );
  },
);

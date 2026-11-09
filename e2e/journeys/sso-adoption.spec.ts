import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import {
  about,
  expect,
  ROOT,
  ROOT_EMAIL,
  step,
  test,
  useServer,
} from "../harness/index.ts";
import { binaryPath, cleanEnv } from "../harness/server.ts";
import {
  grantEnvironment,
  printVar,
  runInTerminal,
  stepOn,
  withReauth,
} from "./support.ts";

// SSO needs the feature flag; adding a person needs RBAC.
const app = useServer({
  sso: true,
  env: { DOPBASE_SSO: "true", DOPBASE_RBAC: "true" },
});

test(
  "a team moves to single sign-on, in the browser and the CLI",
  {
    tag: "@sso",
    annotation: about(
      "Root sets up an OpenID Connect provider in the Admin UI and a teammate links their identity; once SSO is required, the teammate's password stops working and both the browser and `dopbase login --browser` go through the provider.",
    ),
  },
  async ({ browser, page }) => {
    const oidc = app.oidc!;
    const env = await app.make.environment({
      project: await app.make.project(app.uniq("billing")),
      name: "dev",
    });
    const apiKey = await app.make.secret(env, "API_KEY");
    const member = await app.make.user({ role: "Member" });
    await grantEnvironment(app, member, env.id, "read");
    const status = page.getByTestId("sso-status");

    await step(
      "Root enters the provider on the Single sign-on page",
      async () => {
        await app.signIn(page);
        await page.goto("/sso");
        await expect(status).toHaveText("Not set up");
        const form = page.getByTestId("sso-form");
        await form.getByLabel("Issuer URL").fill(oidc.issuer);
        await form.getByLabel("Client ID").fill(oidc.clientId);
        await form.getByLabel("Client secret").fill(oidc.clientSecret);
        await form.getByLabel("Button label").fill("Acme SSO");
        await withReauth(
          page,
          () => form.getByRole("button", { name: "Save", exact: true }).click(),
          status.getByText("Untested"),
        );
      },
    );

    await step(
      "Root's test sign-in at the provider links root's identity",
      async () => {
        oidc.nextUser({ email: ROOT_EMAIL, emailVerified: true });
        await page.getByTestId("sso-test").click();
        await page.waitForURL(/\/sso\?(linked|sso_error)=/);
        expect(new URL(page.url()).search).toBe("?linked=1");
        await expect(status).toHaveText("Off");
      },
    );

    await step("Root turns single sign-on on", async () => {
      await withReauth(
        page,
        () => page.getByTestId("sso-toggle").click(),
        status.getByText("On", { exact: true }),
      );
    });

    const clientDir = join(app.server.root, app.uniq("member-cli"));
    await mkdir(clientDir, { recursive: true });
    const cliEnv = { ...app.server.cliEnv, DOPBASE_DATA_DIR: clientDir };
    const memberContext = await browser.newContext({ baseURL: app.url });
    const memberPage = await memberContext.newPage();
    try {
      await stepOn(
        memberPage,
        "The teammate signs in with their password and links Acme SSO on their account",
        async () => {
          await memberPage.goto("/login");
          await memberPage.getByLabel("Email").fill(member.email);
          await memberPage
            .getByLabel("Password", { exact: true })
            .fill(member.password);
          await memberPage.getByRole("button", { name: "Sign in" }).click();
          await expect(memberPage).toHaveURL(/\/projects/);
          await memberPage.goto("/account");
          oidc.nextUser({ email: member.email, emailVerified: true });
          await memberPage
            .getByRole("button", { name: "Link Acme SSO" })
            .click();
          await expect(memberPage.getByTestId("sso-link-card")).toContainText(
            `Linked to Acme SSO as ${member.email}`,
          );
        },
      );

      await step("Root requires single sign-on", async () => {
        await page.getByTestId("sso-require").click();
        const confirm = page.getByRole("dialog", {
          name: "Require single sign-on?",
        });
        await withReauth(
          page,
          () =>
            confirm
              .getByRole("button", { name: "Require single sign-on" })
              .click(),
          confirm,
          { hidden: true },
        );
        await expect(
          page.getByText("Single sign-on is now required."),
        ).toBeVisible();
      });

      await stepOn(
        memberPage,
        "The teammate's password stops working in the browser, the CLI and the API",
        async () => {
          // Requiring SSO signed them out everywhere.
          await memberPage.goto("/projects");
          await expect(memberPage).toHaveURL(/\/login/);
          await memberPage.getByLabel("Email").fill(member.email);
          await memberPage
            .getByLabel("Password", { exact: true })
            .fill(member.password);
          await memberPage.getByRole("button", { name: "Sign in" }).click();
          await expect(memberPage.getByTestId("login-error")).toContainText(
            "Password sign-in is turned off.",
          );
          await expect(memberPage).toHaveURL(/\/login/);

          const cli = await runInTerminal(["login", "--password"], {
            env: cliEnv,
            replies: [
              { prompt: /Email:/, text: member.email },
              { prompt: /Password:/, text: member.password },
            ],
          });
          await test.info().attach("cli: dopbase login --password", {
            body: `exit ${cli.code}\n\n${cli.output}`,
            contentType: "text/plain",
          });
          expect(cli.code, cli.output).not.toBe(0);
          expect(cli.output).toContain("PASSWORD_LOGIN_DISABLED");

          const anonymous = await app.anonymousApi();
          const login = await anonymous.post("/auth/login", {
            email: member.email,
            password: member.password,
            sessionKind: "browser",
          });
          expect(login.ok).toBe(false);
          const rootLogin = await anonymous.post("/auth/login", {
            email: ROOT.email,
            password: ROOT.password,
            sessionKind: "browser",
          });
          expect(rootLogin.ok, "root keeps its password").toBe(true);
        },
      );

      await stepOn(
        memberPage,
        "The teammate signs in with Acme SSO instead",
        async () => {
          oidc.nextUser({ email: member.email, emailVerified: true });
          await memberPage
            .getByTestId("sso-login")
            .getByText("Continue with Acme SSO")
            .click();
          await expect(memberPage).toHaveURL(/\/projects/);
          await expect(memberPage.getByTestId("project-tree")).toContainText(
            env.projectName,
          );
        },
      );

      await stepOn(
        memberPage,
        "`dopbase login --browser` is approved in the SSO session",
        async () => {
          const login = spawn(binaryPath(), ["login", "--browser"], {
            env: cleanEnv(cliEnv),
          });
          let stderr = "";
          // The CLI prints the link, then the code. Stderr can arrive in
          // several chunks, so wait for the code and the whitespace after it:
          // by then the link and the code are both complete.
          const link = new Promise<{ url: string; code: string }>((done) => {
            login.stderr.on("data", (chunk) => {
              stderr += chunk;
              const url = stderr.match(/(http\S+\/cli\/approve\S*)\s/)?.[1];
              const code = stderr.match(/shows this code:\s+(\S+)\s/)?.[1];
              if (url && code) done({ url, code });
            });
          });
          const exited = new Promise<number | null>((done) =>
            login.once("exit", done),
          );
          try {
            // Fail fast with the CLI's output if it exits before the link.
            const { url, code } = await Promise.race([
              link,
              exited.then((code) => {
                throw new Error(
                  `dopbase login --browser exited ${code} before printing the approval link:\n${stderr}`,
                );
              }),
            ]);
            await memberPage.goto(url);
            // The page checks the session first; wait until it shows either
            // the review or the code form before deciding which one it is.
            const review = memberPage.getByTestId("cli-review");
            await expect(
              review.or(memberPage.getByTestId("cli-code-form")),
            ).toBeVisible();
            if (!(await review.isVisible())) {
              await memberPage.getByRole("textbox").first().fill(code);
              await memberPage
                .getByRole("button", { name: "Continue" })
                .click();
            }
            await expect(
              memberPage.getByTestId("cli-account-email"),
            ).toHaveText(member.email);
            await memberPage.getByTestId("cli-approve").click();
            await expect(memberPage.getByTestId("cli-done")).toBeVisible();
            let timer: ReturnType<typeof setTimeout> | undefined;
            const exitCode = await Promise.race([
              exited,
              new Promise<"timeout">((done) => {
                timer = setTimeout(() => done("timeout"), 30_000);
              }),
            ]);
            clearTimeout(timer);
            expect(exitCode, stderr).toBe(0);
          } finally {
            login.kill();
            await test.info().attach("cli: dopbase login --browser", {
              body: stderr,
              contentType: "text/plain",
            });
          }
        },
      );
    } finally {
      await memberContext.close();
    }

    await step(
      "The CLI signed in through SSO runs the app with API_KEY",
      async () => {
        const status = await app.cliRaw(["access"], { env: cliEnv }).stdout();
        expect(status).toContain(member.email);
        const out = await app
          .cliRaw(["run", env.ref, "--", ...printVar("API_KEY")], {
            env: cliEnv,
          })
          .stdout();
        expect(out).toBe(apiKey);
      },
    );
  },
);

// Runs after the journey above, while SSO is still required.
test.fixme(
  "the password-refused message names the button on the page",
  {
    tag: "@sso",
    annotation: about(
      "Bug: once SSO is required, a refused password says 'Use \"Sign in with Acme SSO\" above' (ui/src/pages/Login/Login.controller.ts), but the button above reads 'Continue with Acme SSO'.",
    ),
  },
  async ({ page }) => {
    const member = await app.make.user({ role: "Member" });
    await step("A teammate tries their password", async () => {
      await page.goto("/login");
      await page.getByLabel("Email").fill(member.email);
      await page.getByLabel("Password", { exact: true }).fill(member.password);
      await page.getByRole("button", { name: "Sign in" }).click();
    });
    await step("The message names the button they can see", async () => {
      await expect(page.getByTestId("sso-login")).toHaveText(
        "Continue with Acme SSO",
      );
      await expect(page.getByTestId("login-error")).toContainText(
        'Use "Continue with Acme SSO" above.',
      );
    });
  },
);

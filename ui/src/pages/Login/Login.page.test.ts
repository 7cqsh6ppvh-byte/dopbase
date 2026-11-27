/* eslint-disable vue/one-component-per-file */
import { createApp, defineComponent, h, nextTick } from "vue";
import { afterEach, describe, expect, it, vi } from "vitest";

const { controller, route } = await vi.hoisted(async () => {
  const { reactive, ref } = await import("vue");
  return {
    route: reactive({ query: {} as Record<string, string> }),
    controller: {
      email: ref(""),
      password: ref(""),
      fieldErrors: ref<{ email?: string; password?: string }>({}),
      formError: ref<string | null>(null),
      submitting: ref(false),
      submit: vi.fn(),
      ssoName: ref<string | null>(null),
      methodsLoaded: ref(true),
      showPasswordForm: ref(true),
      ssoHref: ref("/api/v1/auth/sso/start"),
      ssoError: ref<string | null>(null),
      loadMethods: vi.fn(),
      host: "vault.acme.com",
      version: ref("9.9.9"),
      capsLock: ref(false),
      trackCapsLock: vi.fn(),
    },
  };
});

vi.mock("./Login.controller", () => ({
  useLoginController: () => controller,
}));
vi.mock("vue-router", () => ({ useRoute: () => route }));

import LoginPage from "./Login.page.vue";

let app: ReturnType<typeof createApp> | null = null;

function mount(): HTMLElement {
  const host = document.createElement("div");
  document.body.append(host);
  app = createApp({ render: () => h(LoginPage) });
  app.component(
    "RouterLink",
    defineComponent({
      props: { to: { type: [String, Object], required: true } },
      setup(props, { slots }) {
        return () =>
          h("a", { "data-to": JSON.stringify(props.to) }, slots.default?.());
      },
    }),
  );
  app.mount(host);
  return host;
}

const byId = (host: HTMLElement, id: string) =>
  host.querySelector<HTMLElement>(`[data-testid="${id}"]`);

afterEach(() => {
  app?.unmount();
  app = null;
  document.body.innerHTML = "";
  route.query = {};
  controller.ssoName.value = null;
  controller.methodsLoaded.value = true;
  controller.showPasswordForm.value = true;
  controller.formError.value = null;
  controller.ssoError.value = null;
  controller.capsLock.value = false;
  controller.loadMethods.mockClear();
  controller.submit.mockClear();
});

describe("Login page", () => {
  it("asks the server for its sign-in options when it opens", () => {
    mount();
    expect(controller.loadMethods).toHaveBeenCalledTimes(1);
  });

  it("puts Trouble signing in? before the server's own version", () => {
    const host = mount();
    const footer = byId(host, "auth-footer")!;

    expect(footer.textContent).toContain("Trouble signing in?");
    expect(byId(host, "auth-version")?.textContent).toContain("Dopbase 9.9.9");
  });

  it("shows the email and password form", async () => {
    const host = mount();
    const form = byId(host, "login-form")!;
    expect(form.querySelector('input[name="email"]')).not.toBeNull();
    expect(form.querySelector('input[name="password"]')).not.toBeNull();

    form.dispatchEvent(new Event("submit", { cancelable: true }));
    await nextTick();
    expect(controller.submit).toHaveBeenCalledTimes(1);
  });

  it("waits for the sign-in options before showing a form", () => {
    controller.methodsLoaded.value = false;
    const host = mount();
    expect(byId(host, "login-loading")).not.toBeNull();
    expect(byId(host, "login-form")).toBeNull();
  });

  it("offers single sign-on above the form when the server has it", () => {
    controller.ssoName.value = "Okta";
    const host = mount();

    expect(byId(host, "sso-login")?.textContent).toContain(
      "Continue with Okta",
    );
    expect(byId(host, "login-form")).not.toBeNull();
  });

  it("offers only single sign-on when passwords are off", () => {
    controller.ssoName.value = "Okta";
    controller.showPasswordForm.value = false;
    const host = mount();

    expect(byId(host, "sso-only")?.textContent).toContain(
      "vault.acme.com uses Okta sign-in",
    );
    expect(byId(host, "login-form")).toBeNull();
  });

  it("shows a form error, a single sign-on error and Caps Lock", () => {
    controller.formError.value = "Email or password is wrong.";
    controller.ssoError.value = "Single sign-on failed.";
    controller.capsLock.value = true;
    const host = mount();

    expect(byId(host, "login-error")?.textContent).toContain(
      "Email or password is wrong.",
    );
    expect(host.textContent).toContain("Single sign-on failed.");
    expect(byId(host, "caps-lock")).not.toBeNull();
  });

  it.each([
    ["password-changed", "Your password was changed."],
    ["backup-restored", "Backup restored."],
    ["backup-upgraded", "Your Dopbase 0.1.x backup was upgraded"],
    ["cli-approve", "Sign in to approve the request from your terminal."],
  ])("explains why it opened after %s", (notice, text) => {
    route.query = { notice };
    const host = mount();
    expect(host.textContent).toContain(text);
  });

  it("says nothing extra for an unknown notice", () => {
    route.query = { notice: "something-else" };
    const host = mount();
    expect(host.querySelector('[role="status"], [role="alert"]')).toBeNull();
  });

  it("keeps what is typed and clears Caps Lock when the field loses focus", async () => {
    controller.capsLock.value = true;
    const host = mount();
    const email = host.querySelector<HTMLInputElement>('input[name="email"]')!;
    const password = host.querySelector<HTMLInputElement>(
      'input[name="password"]',
    )!;

    email.value = "root@dopbase.com";
    email.dispatchEvent(new Event("input"));
    password.value = "secret";
    password.dispatchEvent(new Event("input"));
    password.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    await nextTick();

    expect(controller.email.value).toBe("root@dopbase.com");
    expect(controller.password.value).toBe("secret");
    expect(controller.capsLock.value).toBe(false);
  });
});

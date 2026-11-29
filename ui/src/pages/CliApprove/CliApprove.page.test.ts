/* eslint-disable vue/one-component-per-file */
import { createApp, defineComponent, h, nextTick } from "vue";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CliApproveStep } from "./CliApprove.controller";

const { controller } = await vi.hoisted(async () => {
  const { ref } = await import("vue");
  return {
    controller: {
      step: ref<CliApproveStep>("enter"),
      code: ref(""),
      request: ref<{
        hostname: string | null;
        client: string | null;
        ipAddress: string | null;
        createdAt: string;
      } | null>(null),
      account: ref<{ email: string } | null>(null),
      isConfirmation: ref(false),
      machine: ref<string | null>(null),
      sessionDays: ref(90),
      expiresIn: ref<string | null>(null),
      codeError: ref<string | null>(null),
      formError: ref<string | null>(null),
      looking: ref(false),
      deciding: ref<"approve" | "deny" | null>(null),
      closingIn: ref<number | null>(null),
      closeBlocked: ref(false),
      keepOpen: vi.fn(),
      lookUp: vi.fn(),
      approve: vi.fn(),
      deny: vi.fn(),
      switchAccount: vi.fn(),
      startOver: vi.fn(),
      goBack: vi.fn(),
    },
  };
});

vi.mock("./CliApprove.controller", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./CliApprove.controller")>()),
  useCliApproveController: () => controller,
}));
vi.mock("~/components/app/ReauthModal.vue", () => ({
  default: defineComponent({ render: () => null }),
}));

import CliApprovePage from "./CliApprove.page.vue";

let app: ReturnType<typeof createApp> | null = null;

function mount(): HTMLElement {
  const host = document.createElement("div");
  document.body.append(host);
  app = createApp({ render: () => h(CliApprovePage) });
  app.mount(host);
  return host;
}

const byId = (host: HTMLElement, id: string) =>
  host.querySelector<HTMLElement>(`[data-testid="${id}"]`);

const REQUEST = {
  hostname: "build-box",
  client: "dopbase 0.2.1",
  ipAddress: "10.0.0.7",
  createdAt: new Date().toISOString(),
};

afterEach(() => {
  app?.unmount();
  app = null;
  document.body.innerHTML = "";
  controller.step.value = "enter";
  controller.code.value = "";
  controller.request.value = null;
  controller.account.value = null;
  controller.isConfirmation.value = false;
  controller.machine.value = null;
  controller.expiresIn.value = null;
  controller.formError.value = null;
  controller.closingIn.value = null;
  controller.closeBlocked.value = false;
  vi.clearAllMocks();
});

describe("CLI approval page", () => {
  it("keeps its own note in the footer, before the version", () => {
    const host = mount();
    const footer = byId(host, "auth-footer")!;

    expect(footer.textContent).toContain("Didn't run dopbase login?");
    expect(footer.lastElementChild?.getAttribute("data-testid")).toBe(
      "auth-version",
    );
  });

  it("shows the terminal it should match beside the dial, dimmed", () => {
    const host = mount();

    expect(byId(host, "cli-terminal")?.textContent).toContain("XXXX-XXXX");
    expect(byId(host, "auth-artwork-layer")?.className).toContain("opacity-40");
    expect(byId(host, "auth-headline")).toBeNull();
  });

  it("asks for the code in boxes and looks it up", async () => {
    controller.account.value = { email: "root@dopbase.com" };
    const host = mount();

    expect(byId(host, "cli-code-form")).not.toBeNull();
    expect(host.querySelectorAll('[data-testid^="code-box-"]')).toHaveLength(8);
    expect(host.textContent).toContain("root@dopbase.com");
    byId(host, "cli-go-back")!.click();
    expect(controller.goBack).toHaveBeenCalled();
  });

  it("prints the typed code with its dash in the terminal", async () => {
    controller.code.value = "BCDFGHJK";
    const host = mount();
    await nextTick();
    expect(byId(host, "cli-terminal")?.textContent).toContain("BCDF-GHJK");
  });

  it("shows the request to review and lets the person decide", () => {
    controller.step.value = "review";
    controller.code.value = "BCDFGHJK";
    controller.request.value = REQUEST;
    controller.machine.value = "build-box";
    controller.expiresIn.value = "4:32";
    controller.account.value = { email: "root@dopbase.com" };
    const host = mount();

    expect(byId(host, "cli-review")).not.toBeNull();
    expect(byId(host, "cli-client")?.textContent).toContain("dopbase 0.2.1");
    expect(host.textContent).toContain("Expires in 4:32");
    expect(byId(host, "cli-approve")?.textContent).toContain(
      "Approve build-box",
    );
    byId(host, "cli-approve")!.click();
    byId(host, "cli-deny")!.click();
    expect(controller.approve).toHaveBeenCalled();
    expect(controller.deny).toHaveBeenCalled();
  });

  it("names a confirmation request plainly", () => {
    controller.step.value = "review";
    controller.request.value = { ...REQUEST, hostname: null, client: null };
    controller.isConfirmation.value = true;
    controller.account.value = { email: "root@dopbase.com" };
    const host = mount();

    expect(byId(host, "cli-approve")?.textContent).toContain("Allow");
    expect(host.textContent).toContain("Not reported");
  });

  it("says when the request expired", () => {
    controller.step.value = "expired";
    const host = mount();
    expect(byId(host, "cli-expired")).not.toBeNull();
  });

  it("confirms an approval and offers to keep the tab open", () => {
    controller.step.value = "approved";
    controller.account.value = { email: "root@dopbase.com" };
    controller.closingIn.value = 4;
    const host = mount();

    expect(byId(host, "cli-done")).not.toBeNull();
    expect(byId(host, "cli-closing")).not.toBeNull();
    byId(host, "cli-keep-open")!.click();
    expect(controller.keepOpen).toHaveBeenCalled();
  });

  it("says a denial went through", () => {
    controller.step.value = "denied";
    const host = mount();
    expect(byId(host, "cli-denied-icon")).not.toBeNull();
  });

  it("shows a spinner while it checks the session", () => {
    controller.step.value = "checking";
    const host = mount();
    expect(byId(host, "cli-checking")).not.toBeNull();
  });

  it("looks a typed code up and lets the person switch account", async () => {
    controller.account.value = { email: "root@dopbase.com" };
    const host = mount();
    const boxes = [...host.querySelectorAll<HTMLInputElement>("input")];
    boxes[0]!.value = "BCDFGHJK";
    boxes[0]!.dispatchEvent(new Event("input"));
    await nextTick();
    expect(controller.code.value).toBe("BCDFGHJK");

    byId(host, "cli-code-form")!.dispatchEvent(
      new Event("submit", { cancelable: true }),
    );
    expect(controller.lookUp).toHaveBeenCalled();
    [...host.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent?.includes("Switch account"))
      ?.click();
    expect(controller.switchAccount).toHaveBeenCalled();
  });

  it("says it's checking the code once all of it is typed", () => {
    controller.step.value = "checking";
    controller.code.value = "BCDFGHJK";
    const host = mount();
    expect(byId(host, "cli-checking")?.textContent).toContain(
      "Checking the code",
    );
  });

  it("lets the person deny a code that doesn't match, or switch account", () => {
    controller.step.value = "review";
    controller.request.value = REQUEST;
    controller.account.value = { email: "maya@dopbase.com" };
    controller.formError.value = "The request is gone.";
    const host = mount();

    byId(host, "cli-mismatch")!.click();
    byId(host, "cli-switch-account")!.click();
    expect(controller.deny).toHaveBeenCalled();
    expect(controller.switchAccount).toHaveBeenCalled();
    expect(host.textContent).toContain("The request is gone.");
    expect(byId(host, "cli-approve")?.textContent).toContain("Approve");
  });

  it("counts down one second in the singular", () => {
    controller.step.value = "approved";
    controller.account.value = { email: "root@dopbase.com" };
    controller.closingIn.value = 1;
    const host = mount();
    expect(byId(host, "cli-closing")?.textContent).toContain("1 second.");
  });

  it("says when the tab couldn't close itself", () => {
    controller.step.value = "approved";
    controller.account.value = { email: "root@dopbase.com" };
    controller.closeBlocked.value = true;
    const host = mount();
    expect(byId(host, "cli-close-note")).not.toBeNull();
  });
});

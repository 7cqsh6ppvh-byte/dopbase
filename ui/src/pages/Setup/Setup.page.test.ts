import { createApp, h, nextTick } from "vue";
import { afterEach, describe, expect, it, vi } from "vitest";

const { controller } = await vi.hoisted(async () => {
  const { ref } = await import("vue");
  return {
    controller: {
      mode: ref<"setup" | "restore">("setup"),
      step: ref<"account" | "recovery">("account"),
      setupToken: ref(""),
      tokenFromLink: ref(false),
      email: ref(""),
      password: ref(""),
      confirmPassword: ref(""),
      strength: ref<"empty" | "short" | "weak" | "fair" | "strong">("empty"),
      strengthLabel: ref(""),
      fieldErrors: ref<Record<string, string | undefined>>({}),
      formError: ref<string | null>(null),
      submitting: ref(false),
      submit: vi.fn(),
      selectedFile: ref<File | null>(null),
      masterKeyFile: ref<File | null>(null),
      masterKeyHex: ref(""),
      restoring: ref(false),
      restoreError: ref<string | null>(null),
      onFileSelected: vi.fn(),
      onMasterKeyFileSelected: vi.fn(),
      submitRestore: vi.fn(),
      masterKey: ref<string | null>(null),
      keyLoading: ref(false),
      keyError: ref<string | null>(null),
      keyRevealed: ref(false),
      keyCopied: ref(false),
      kitDownloaded: ref(false),
      kitStored: ref(false),
      shownKey: ref(""),
      canContinue: ref(false),
      loadRecoveryKey: vi.fn(),
      copyKey: vi.fn(),
      downloadKit: vi.fn(),
      finish: vi.fn(),
    },
  };
});

vi.mock("./Setup.controller", () => ({
  useSetupController: () => controller,
}));

import SetupPage from "./Setup.page.vue";

let app: ReturnType<typeof createApp> | null = null;

function mount(): HTMLElement {
  const host = document.createElement("div");
  document.body.append(host);
  app = createApp({ render: () => h(SetupPage) });
  app.mount(host);
  return host;
}

const byId = (host: HTMLElement, id: string) =>
  host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const button = (host: HTMLElement, text: string) =>
  [...host.querySelectorAll<HTMLButtonElement>("button")].find((element) =>
    element.textContent?.trim().startsWith(text),
  );
function typeInto(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event("input"));
}
function pick(input: HTMLInputElement, file: File | null): void {
  Object.defineProperty(input, "files", {
    value: file ? [file] : [],
    configurable: true,
  });
  input.dispatchEvent(new Event("change"));
}

afterEach(() => {
  app?.unmount();
  app = null;
  document.body.innerHTML = "";
  controller.mode.value = "setup";
  controller.step.value = "account";
  controller.tokenFromLink.value = false;
  controller.strength.value = "empty";
  controller.formError.value = null;
  controller.restoreError.value = null;
  controller.selectedFile.value = null;
  controller.masterKeyFile.value = null;
  controller.masterKey.value = null;
  controller.keyLoading.value = false;
  controller.keyError.value = null;
  controller.keyRevealed.value = false;
  controller.canContinue.value = false;
  vi.clearAllMocks();
});

describe("Setup page", () => {
  it("ends with the version footer and shows its steps over a dimmed dial", () => {
    const host = mount();

    expect(byId(host, "auth-version")?.textContent).toContain(
      `Dopbase ${__APP_VERSION__}`,
    );
    expect(host.textContent).toContain("Root account");
    expect(byId(host, "auth-artwork-layer")?.className).toContain("opacity-40");
  });

  it("creates root from the setup form", async () => {
    controller.strength.value = "fair";
    controller.strengthLabel.value = "Fair";
    controller.formError.value = "The setup token is wrong.";
    const host = mount();
    const form = byId(host, "setup-form")!;
    const inputs = [...form.querySelectorAll<HTMLInputElement>("input")];

    typeInto(inputs[0]!, "setup_abc");
    typeInto(inputs[1]!, "root@dopbase.com");
    typeInto(inputs[2]!, "long-password-1");
    typeInto(inputs[3]!, "long-password-1");
    form.dispatchEvent(new Event("submit", { cancelable: true }));
    await nextTick();

    expect(controller.setupToken.value).toBe("setup_abc");
    expect(controller.email.value).toBe("root@dopbase.com");
    expect(controller.password.value).toBe("long-password-1");
    expect(controller.confirmPassword.value).toBe("long-password-1");
    expect(controller.submit).toHaveBeenCalled();
    expect(byId(host, "password-strength")?.textContent).toContain("Fair");
    expect(host.textContent).toContain("The setup token is wrong.");
  });

  it("leaves out the token field when the setup link filled it in", () => {
    controller.tokenFromLink.value = true;
    const host = mount();
    expect(host.textContent).not.toContain("Setup token");
  });

  it("restores a backup with a key file or a typed key", async () => {
    const host = mount();
    button(host, "Restore a backup")!.click();
    await nextTick();
    expect(controller.mode.value).toBe("restore");
    const form = byId(host, "restore-form")!;
    const files = [
      ...form.querySelectorAll<HTMLInputElement>('input[type="file"]'),
    ];

    const backup = new File(["x"], "vault.dop");
    pick(files[0]!, backup);
    pick(files[1]!, null);
    expect(controller.onFileSelected).toHaveBeenCalledWith(backup);
    expect(controller.onMasterKeyFileSelected).toHaveBeenCalledWith(null);

    typeInto(
      [...form.querySelectorAll<HTMLInputElement>("input")].find(
        (input) =>
          input.type !== "file" &&
          input.closest("label")?.textContent?.includes("Master key"),
      ) ??
        form.querySelectorAll<HTMLInputElement>('input:not([type="file"])')[1]!,
      "ab12",
    );
    controller.selectedFile.value = backup;
    controller.restoreError.value = "That backup is damaged.";
    await nextTick();
    form.dispatchEvent(new Event("submit", { cancelable: true }));

    expect(controller.masterKeyHex.value).toBe("ab12");
    expect(controller.submitRestore).toHaveBeenCalled();
    expect(host.textContent).toContain("vault.dop");
    expect(host.textContent).toContain("That backup is damaged.");
  });

  it("removes a chosen key file", async () => {
    controller.mode.value = "restore";
    controller.masterKeyFile.value = new File(["k"], "master.key");
    const host = mount();

    host
      .querySelector<HTMLButtonElement>('button[aria-label="Remove key file"]')!
      .click();
    await nextTick();
    expect(controller.onMasterKeyFileSelected).toHaveBeenCalledWith(null);
  });

  it("hands over the recovery kit before finishing", async () => {
    controller.step.value = "recovery";
    controller.masterKey.value = "ab".repeat(32);
    controller.shownKey.value = "••••";
    controller.canContinue.value = true;
    const host = mount();

    expect(byId(host, "recovery-kit")).not.toBeNull();
    expect(byId(host, "master-key")?.textContent).toContain("••••");
    host
      .querySelector<HTMLButtonElement>('button[aria-label="Show master key"]')!
      .click();
    host
      .querySelector<HTMLButtonElement>('button[aria-label="Copy master key"]')!
      .click();
    byId(host, "download-kit")!.click();
    const stored = host.querySelector<HTMLInputElement>(
      'input[type="checkbox"]',
    )!;
    stored.checked = true;
    stored.dispatchEvent(new Event("change"));
    byId(host, "setup-continue")!.click();
    await nextTick();

    expect(controller.keyRevealed.value).toBe(true);
    expect(controller.copyKey).toHaveBeenCalled();
    expect(controller.downloadKit).toHaveBeenCalled();
    expect(controller.kitStored.value).toBe(true);
    expect(controller.finish).toHaveBeenCalled();
  });

  it("lets root retry or skip when the key can't be read", () => {
    controller.step.value = "recovery";
    controller.keyError.value = "Could not read the master key.";
    const host = mount();

    button(host, "Try again")!.click();
    button(host, "Skip for now")!.click();
    expect(controller.loadRecoveryKey).toHaveBeenCalled();
    expect(controller.finish).toHaveBeenCalled();
  });

  it("shows a placeholder while the key loads", () => {
    controller.step.value = "recovery";
    controller.keyLoading.value = true;
    const host = mount();
    expect(byId(host, "master-key")).toBeNull();
  });
});

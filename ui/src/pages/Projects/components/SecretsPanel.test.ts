/* eslint-disable vue/one-component-per-file */
import { createApp, defineComponent, h, nextTick, ref } from "vue";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Level } from "~/services/access.api";

const { controller } = await vi.hoisted(async () => {
  const { computed, ref } = await import("vue");
  const secrets = ref<{ key: string }[]>([]);
  const filter = ref("");
  const none = <T>() => ref<T | null>(null);
  return {
    controller: {
      secrets,
      filter,
      visibleSecrets: computed(() =>
        secrets.value.filter((secret) => secret.key.includes(filter.value)),
      ),
      copiedKey: none<string>(),
      copyValue: vi.fn(),
      downloadFile: vi.fn(),
      downloadRevealed: vi.fn(),
      loading: ref(false),
      loadError: ref(null),
      actionError: ref(null),
      revealedKey: none<string>(),
      revealedValue: none<string>(),
      revealedFile: none<{ name: string; encoding: string; size: number }>(),
      revealCountdown: ref("28s"),
      editorHiddenFiles: ref<string[]>([]),
      editorContent: ref(""),
      editorLoading: ref(false),
      editorLoadError: ref(null),
      editorAwaitingReauth: ref(false),
      editorSaving: ref(false),
      editorError: ref(null),
      editorDiff: ref(null),
      editorIssues: ref([]),
      editorDirty: ref(false),
      editorCanSave: ref(false),
      hideRevealed: vi.fn(),
      reveal: vi.fn(),
      openEditor: vi.fn(),
      closeEditor: vi.fn(),
      saveDraft: vi.fn(),
      applyDraft: vi.fn(),
      discardDraft: vi.fn(),
      backToEditing: vi.fn(),
      reload: vi.fn(),
      setSecret: vi.fn(async () => undefined),
      deleteSecret: vi.fn(async () => undefined),
    },
  };
});

vi.mock("./SecretsPanel.controller", () => ({
  useSecretsPanelController: () => controller,
}));
const dropImport = await vi.hoisted(async () => {
  const { ref } = await import("vue");
  return {
    parsing: ref(false),
    fileError: ref<string | null>(null),
    parseErrors: ref<string[]>([]),
    processFile: vi.fn(),
  };
});
vi.mock("./ImportSecretsDialog.controller", () => ({
  useImportSecretsDialogController: () => dropImport,
}));
const routerPush = vi.hoisted(() => vi.fn());
vi.mock("vue-router", () => ({
  useRoute: () => ({ name: "environment", query: {}, params: {} }),
  useRouter: () => ({ push: routerPush }),
}));
const empty = await vi.hoisted(async () => {
  const { ref } = await import("vue");
  return {
    view: ref<"loading" | "first-run" | "start">("first-run"),
    sources: ref<unknown[] | null>([]),
  };
});
vi.mock("./EmptyEnvironment.controller", () => ({
  useEmptyEnvironmentController: () => empty,
}));
const copyDialog = vi.hoisted(() => ({
  open: false,
  source: null as { name: string } | null,
  withValues: false,
}));
vi.mock("./CopySecretsDialog.vue", async () => {
  const { defineComponent: define } = await import("vue");
  return {
    default: define({
      props: {
        open: Boolean,
        source: { type: Object, default: null },
        withValues: Boolean,
      },
      setup(props) {
        return () => {
          copyDialog.open = props.open;
          copyDialog.source = props.source as { name: string } | null;
          copyDialog.withValues = props.withValues;
          return null;
        };
      },
    }),
  };
});
vi.mock("./EnvFileEditor.vue", () => ({
  default: defineComponent({ render: () => null }),
}));
vi.mock("./ImportSecretsDialog.vue", () => ({
  default: defineComponent({ render: () => null }),
}));
vi.mock("./ExportSecretsDialog.vue", () => ({
  default: defineComponent({ render: () => null }),
}));
const history = vi.hoisted(() => ({ key: null as string | null }));
vi.mock("./SecretHistoryDialog.vue", async () => {
  const { defineComponent: define } = await import("vue");
  return {
    default: define({
      props: { secretKey: { type: String, default: null } },
      setup(props) {
        return () => {
          history.key = props.secretKey;
          return null;
        };
      },
    }),
  };
});

import SecretsPanel from "./SecretsPanel.vue";

let app: ReturnType<typeof createApp> | null = null;
/** The environment the panel shows; a test changes it to switch. */
const environmentId = ref("env_1");

function render(level?: Level, canOpenAccess = false) {
  const host = document.createElement("div");
  document.body.append(host);
  app = createApp({
    render: () =>
      h(SecretsPanel, {
        environmentId: environmentId.value,
        environmentName: "production",
        environmentNames: ["dev", "production"],
        projectName: "payments",
        level,
        canOpenAccess,
      }),
  });
  app.mount(host);
  return host;
}

function button(text: string): HTMLButtonElement | undefined {
  return Array.from(document.querySelectorAll("button")).find(
    (candidate) => candidate.textContent?.trim() === text,
  );
}

/** Mounts an empty environment and opens Add secret from the checklist. */
function mountPanel() {
  render();
  button("Add secret")?.click();
  return nextTick();
}

const API_KEY = {
  key: "API_KEY",
  version: 3,
  createdAt: "2026-10-01T00:00:00Z",
  updatedAt: "2026-10-23T00:00:00Z",
};
const TLS_CERT = {
  ...API_KEY,
  key: "TLS_CERT",
  version: 2,
  file: { name: "server.pem", encoding: "text", size: 1740 },
};
const ANDROID_KEYSTORE = {
  ...API_KEY,
  key: "ANDROID_KEYSTORE",
  version: 1,
  file: { name: "release.jks", encoding: "base64", size: 2355 },
};

function row(key: string): HTMLElement {
  return document.querySelector<HTMLElement>(
    `[data-testid="secret-row"][data-key="${key}"]`,
  )!;
}

function menuLabels(menu: HTMLElement): (string | undefined)[] {
  return Array.from(menu.querySelectorAll('[role="menuitem"]')).map((item) =>
    item.textContent?.trim(),
  );
}

/** Chooses Text or File in the Value area of the open form. */
async function chooseKind(kind: "text" | "file"): Promise<void> {
  document
    .querySelector<HTMLInputElement>(
      `input[name="secret-value-kind"][value="${kind}"]`,
    )!
    .click();
  await nextTick();
}

/** Chooses File, then picks files in the upload box's hidden file input. */
async function pickFiles(...files: File[]): Promise<void> {
  await chooseKind("file");
  const input = document.querySelector<HTMLInputElement>(
    '[data-testid="secret-file-input"]',
  )!;
  Object.defineProperty(input, "files", { value: files, configurable: true });
  input.dispatchEvent(new Event("change", { bubbles: true }));
  await nextTick();
}

async function openRowMenu(key: string): Promise<HTMLElement> {
  document
    .querySelector<HTMLButtonElement>(
      `button[aria-label="Actions for ${key}"]`,
    )!
    .click();
  await nextTick();
  return document.querySelector<HTMLElement>('[role="menu"]')!;
}

function inputValue(
  element: HTMLInputElement | HTMLTextAreaElement,
  value: string,
) {
  element.value = value;
  element.dispatchEvent(new Event("input", { bubbles: true }));
}

afterEach(() => {
  app?.unmount();
  app = null;
  document.body.innerHTML = "";
  environmentId.value = "env_1";
  controller.setSecret.mockClear();
  controller.copyValue.mockClear();
  controller.downloadFile.mockClear();
  controller.reveal.mockClear();
  controller.hideRevealed.mockClear();
  controller.secrets.value = [];
  controller.filter.value = "";
  controller.copiedKey.value = null;
  controller.revealedKey.value = null;
  controller.revealedValue.value = null;
  controller.revealedFile.value = null;
  controller.editorHiddenFiles.value = [];
  dropImport.fileError.value = null;
  empty.view.value = "first-run";
  empty.sources.value = [];
  routerPush.mockClear();
});

describe("SecretsPanel create dialog", () => {
  it("requires a value unless empty value is selected", async () => {
    await mountPanel();
    inputValue(
      document.querySelector<HTMLInputElement>('input[name="key"]')!,
      "EMPTY_OK",
    );

    document.querySelector<HTMLFormElement>("form")?.requestSubmit();
    await nextTick();

    expect(controller.setSecret).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain(
      "Enter a value or select Use empty value.",
    );

    // File asks for a file the same way, in a box as tall as the text one.
    await chooseKind("file");
    expect(document.querySelector('textarea[name="value"]')).toBeNull();
    expect(
      document.querySelector('[data-testid="secret-file-drop"]')?.textContent,
    ).toContain("Drop a file here");
    document.querySelector<HTMLFormElement>("form")?.requestSubmit();
    await nextTick();

    expect(controller.setSecret).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Choose a file to upload.");
  });

  it("disables the field for an empty value and restores an earlier draft", async () => {
    await mountPanel();
    const key = document.querySelector<HTMLInputElement>('input[name="key"]')!;
    const value = document.querySelector<HTMLTextAreaElement>(
      'textarea[name="value"]',
    )!;
    const checkbox = document.querySelector<HTMLInputElement>(
      'input[type="checkbox"]',
    )!;
    inputValue(key, "OPTIONAL_VALUE");
    inputValue(value, "draft-secret");

    checkbox.click();
    await nextTick();
    expect(value.disabled).toBe(true);
    expect(value.value).toBe("");

    checkbox.click();
    await nextTick();
    expect(value.disabled).toBe(false);
    expect(value.value).toBe("draft-secret");

    checkbox.click();
    await nextTick();
    document.querySelector<HTMLFormElement>("form")?.requestSubmit();
    await nextTick();

    expect(controller.setSecret).toHaveBeenCalledWith("OPTIONAL_VALUE", "");
  });

  it("keeps whitespace secret values unchanged", async () => {
    await mountPanel();
    inputValue(
      document.querySelector<HTMLInputElement>('input[name="key"]')!,
      "SPACES",
    );
    inputValue(
      document.querySelector<HTMLTextAreaElement>('textarea[name="value"]')!,
      "   ",
    );

    document.querySelector<HTMLFormElement>("form")?.requestSubmit();
    await nextTick();

    expect(controller.setSecret).toHaveBeenCalledWith("SPACES", "   ");
  });

  it("takes a text file as the value and suggests its key", async () => {
    await mountPanel();
    const pem =
      "-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n";

    await pickFiles(new File([pem], "server.pem"));
    await vi.waitFor(() =>
      expect(
        document.querySelector('[data-testid="secret-file-chip"]')?.textContent,
      ).toContain("server.pem"),
    );

    expect(
      document.querySelector<HTMLInputElement>('input[name="key"]')!.value,
    ).toBe("SERVER_PEM");
    expect(document.body.textContent).toContain(
      "Text file. Stored exactly as it is.",
    );
    expect(document.querySelector('textarea[name="value"]')).toBeNull();

    document.querySelector<HTMLFormElement>("form")?.requestSubmit();
    await nextTick();
    expect(controller.setSecret).toHaveBeenCalledWith("SERVER_PEM", pem, {
      name: "server.pem",
      encoding: "text",
    });
  });

  it("stores a binary file as base64, keeps a typed key, and says what happens", async () => {
    await mountPanel();
    inputValue(
      document.querySelector<HTMLInputElement>('input[name="key"]')!,
      "ANDROID_KEYSTORE",
    );
    const bytes = new Uint8Array([0xfe, 0xed, 0xfe, 0xed, 0x00, 0x02]);

    await pickFiles(new File([bytes], "release.jks"));
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain(
        "Binary file. Stored as base64 text; your app or script decodes it.",
      ),
    );
    expect(
      document.querySelector('[data-testid="secret-file-chip"]')?.textContent,
    ).toContain("base64");

    document.querySelector<HTMLFormElement>("form")?.requestSubmit();
    await nextTick();
    expect(controller.setSecret).toHaveBeenCalledWith(
      "ANDROID_KEYSTORE",
      btoa(String.fromCharCode(...bytes)),
      { name: "release.jks", encoding: "base64" },
    );
  });

  it("refuses a file it can't store and keeps what was typed", async () => {
    await mountPanel();
    const value = document.querySelector<HTMLTextAreaElement>(
      'textarea[name="value"]',
    )!;
    inputValue(value, "typed-before");

    await pickFiles(new File([""], "server.pem"));
    await vi.waitFor(() =>
      expect(
        document.querySelector('[data-testid="secret-file-error"]')
          ?.textContent,
      ).toContain("server.pem is empty."),
    );
    await chooseKind("text");
    expect(
      document.querySelector<HTMLTextAreaElement>('textarea[name="value"]')!
        .value,
    ).toBe("typed-before");

    await pickFiles(new File(["a"], "one.pem"), new File(["b"], "two.pem"));
    expect(
      document.querySelector('[data-testid="secret-file-error"]')?.textContent,
    ).toContain("Add one file at a time.");
    expect(
      document.querySelector('[data-testid="secret-file-chip"]'),
    ).toBeNull();
  });

  it("lets a file take the place of an empty value, and back", async () => {
    await mountPanel();
    const checkbox = () =>
      document.querySelector<HTMLInputElement>('input[type="checkbox"]');
    const value = () =>
      document.querySelector<HTMLTextAreaElement>('textarea[name="value"]');
    inputValue(value()!, "draft-secret");
    checkbox()!.click();
    await nextTick();

    // "Use empty value" belongs to Text, so File hides it.
    await pickFiles(new File(["token"], "token.txt"));
    await vi.waitFor(() =>
      expect(
        document.querySelector('[data-testid="secret-file-chip"]'),
      ).not.toBeNull(),
    );
    expect(checkbox()).toBeNull();

    Array.from(
      document.querySelectorAll<HTMLButtonElement>(
        '[data-testid="secret-file-drop"] button',
      ),
    )
      .find((item) => item.textContent?.trim() === "Remove")!
      .click();
    await nextTick();
    expect(
      document.querySelector('[data-testid="secret-file-chip"]'),
    ).toBeNull();

    await chooseKind("text");
    expect(checkbox()!.checked).toBe(false);
    expect(value()!.disabled).toBe(false);
    expect(value()!.value).toBe("draft-secret");
  });

  it("says when the key already exists before it saves a new version", async () => {
    controller.secrets.value = [API_KEY] as never;
    render();
    await nextTick();
    button("Add secret")?.click();
    await nextTick();

    inputValue(
      document.querySelector<HTMLInputElement>('input[name="key"]')!,
      "API_KEY",
    );
    await nextTick();

    expect(
      document.querySelector('[data-testid="secret-key-exists"]')?.textContent,
    ).toContain("API_KEY already exists. Saving adds v4.");
  });
});

describe("SecretsPanel edit dialog", () => {
  it("warns that a typed value removes the file tag", async () => {
    controller.secrets.value = [TLS_CERT] as never;
    render();
    await nextTick();
    const menu = await openRowMenu("TLS_CERT");
    Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'))
      .find((item) => item.textContent?.trim() === "Edit value")!
      .click();
    await nextTick();
    const warning = () =>
      document.querySelector('[data-testid="secret-file-tag-warning"]');
    // A file secret opens on File, ready for its replacement.
    expect(
      document.querySelector('[data-testid="secret-file-drop"]'),
    ).not.toBeNull();
    expect(warning()).toBeNull();

    await chooseKind("text");
    inputValue(
      document.querySelector<HTMLTextAreaElement>('textarea[name="value"]')!,
      "pasted",
    );
    await nextTick();
    expect(warning()?.textContent).toContain(
      "Saving a typed value removes the file tag from TLS_CERT.",
    );

    // Uploading a file keeps it a file secret, so the warning goes.
    await pickFiles(new File(["new"], "new.pem"));
    await vi.waitFor(() => expect(warning()).toBeNull());
    document.querySelector<HTMLFormElement>("form")?.requestSubmit();
    await nextTick();
    expect(controller.setSecret).toHaveBeenCalledWith("TLS_CERT", "new", {
      name: "new.pem",
      encoding: "text",
    });
  });
});

describe("SecretsPanel history", () => {
  it("opens the history of a row from its menu", async () => {
    controller.secrets.value = [API_KEY] as never;
    render();
    await nextTick();
    expect(history.key).toBeNull();

    const menu = await openRowMenu("API_KEY");
    Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'))
      .find((item) => item.textContent?.trim() === "History")!
      .click();
    await nextTick();

    expect(history.key).toBe("API_KEY");
  });
});

describe("SecretsPanel table", () => {
  it("lists the row actions, delete last", async () => {
    controller.secrets.value = [API_KEY] as never;
    render();
    await nextTick();

    const menu = await openRowMenu("API_KEY");

    expect(
      Array.from(menu.querySelectorAll('[role="menuitem"]')).map((item) =>
        item.textContent?.trim(),
      ),
    ).toEqual(["Reveal", "Copy value", "History", "Edit value", "Delete"]);
  });

  it("copies a value from the row menu", async () => {
    controller.secrets.value = [API_KEY] as never;
    render();
    await nextTick();

    const menu = await openRowMenu("API_KEY");
    Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'))
      .find((item) => item.textContent?.trim() === "Copy value")!
      .click();

    expect(controller.copyValue).toHaveBeenCalledWith("API_KEY");
  });

  it("reveals a value by clicking its mask, inside its own cell", async () => {
    controller.secrets.value = [API_KEY] as never;
    render();
    await nextTick();

    document
      .querySelector<HTMLButtonElement>('button[aria-label="Reveal API_KEY"]')!
      .click();
    expect(controller.reveal).toHaveBeenCalledWith("API_KEY");

    controller.revealedKey.value = "API_KEY";
    controller.revealedValue.value = "sk_live_example";
    await nextTick();

    // The value replaces the dots in the same row. No second row opens.
    expect(document.querySelectorAll("tbody tr")).toHaveLength(1);
    const revealed = row("API_KEY").querySelector(
      '[data-testid="secret-revealed-value"]',
    )!;
    expect(revealed.textContent).toContain("sk_live_example");

    // The countdown and Copy sit on a line above the value, not inside it.
    const value = revealed.querySelector(
      '[data-testid="secret-revealed-text"]',
    )!;
    expect(value.textContent).toBe("sk_live_example");
    expect(value.parentElement!.textContent).not.toContain("28s");
    const top = revealed.firstElementChild!;
    expect(top.textContent).toContain("15 characters");
    expect(top.textContent).toContain("28s");
    expect(
      top.querySelector('[data-testid="secret-revealed-copy"]')?.textContent,
    ).toContain("Copy");
    expect(
      top.querySelector('[data-testid="secret-revealed-download"]'),
    ).toBeNull();
    expect(
      row("API_KEY").querySelector('button[aria-label="Reveal API_KEY"]'),
    ).toBeNull();
    expect((await openRowMenu("API_KEY")).textContent).toContain("Hide");

    // The countdown hides the value early.
    document
      .querySelector<HTMLButtonElement>('button[aria-label="Hide API_KEY"]')!
      .click();
    expect(controller.hideRevealed).toHaveBeenCalled();

    // A typed value with many lines, such as JSON, goes in a box that
    // scrolls after eight of them, the same as a text file.
    const json = JSON.stringify(
      Object.fromEntries(
        Array.from({ length: 30 }, (_, index) => [`key${index}`, index]),
      ),
      null,
      2,
    );
    controller.revealedValue.value = json;
    await nextTick();
    const box = row("API_KEY").querySelector<HTMLElement>(
      'pre[data-testid="secret-revealed-text"]',
    )!;
    expect(box.textContent).toBe(json);
    expect(box.className).toContain("max-h-[182px]");
    expect(box.className).toContain("overflow-auto");
    expect(
      row("API_KEY").querySelector('[data-testid="secret-revealed-lines"]')
        ?.textContent,
    ).toContain("Showing 8 of 32 lines. Scroll for the rest.");
  });

  it("shows a file chip in the Value column and a menu for each kind of secret", async () => {
    controller.secrets.value = [API_KEY, TLS_CERT, ANDROID_KEYSTORE] as never;
    render();
    await nextTick();

    const text = row("TLS_CERT").querySelector(
      '[data-testid="secret-file-chip"]',
    )!;
    expect(text.textContent).toContain("server.pem");
    expect(text.textContent).toContain("1.7 KB");
    expect(text.textContent).not.toContain("base64");
    const binary = row("ANDROID_KEYSTORE").querySelector(
      '[data-testid="secret-file-chip"]',
    )!;
    expect(binary.textContent).toContain("release.jks");
    expect(binary.textContent).toContain("2.3 KB");
    expect(binary.textContent).toContain("base64");
    expect(
      row("API_KEY").querySelector('[data-testid="secret-file-chip"]'),
    ).toBeNull();

    // No action icons on the row: one menu button each.
    expect(
      row("TLS_CERT").querySelectorAll("td:last-child button"),
    ).toHaveLength(1);

    expect(menuLabels(await openRowMenu("TLS_CERT"))).toEqual([
      "Reveal",
      "Copy value",
      "Download file",
      "History",
      "Edit value",
      "Delete",
    ]);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    await nextTick();
    const binaryMenu = await openRowMenu("ANDROID_KEYSTORE");
    expect(menuLabels(binaryMenu)).toEqual([
      "Download file",
      "Copy as base64",
      "History",
      "Edit value",
      "Delete",
    ]);

    Array.from(
      binaryMenu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
    )
      .find((item) => item.textContent?.trim() === "Download file")!
      .click();
    expect(controller.downloadFile).toHaveBeenCalledWith("ANDROID_KEYSTORE");
  });

  it("reveals a text file from its chip and shows its lines in the cell", async () => {
    controller.secrets.value = [TLS_CERT, ANDROID_KEYSTORE] as never;
    render();
    await nextTick();

    // A binary file has nothing readable. Its chip reveals nothing, and a
    // click says why.
    expect(
      document.querySelector('button[aria-label="Reveal ANDROID_KEYSTORE"]'),
    ).toBeNull();
    const tip = () =>
      row("ANDROID_KEYSTORE").querySelector(
        '[data-testid="secret-binary-tooltip"]',
      );
    const binaryChip = row("ANDROID_KEYSTORE").querySelector<HTMLButtonElement>(
      '[data-testid="secret-binary-chip"]',
    )!;
    expect(tip()).toBeNull();
    binaryChip.click();
    await nextTick();
    expect(controller.reveal).not.toHaveBeenCalled();
    expect(tip()?.textContent?.trim()).toBe(
      "Binary (base64) files can't be revealed. Download the file instead.",
    );
    expect(binaryChip.title).toBe(tip()!.textContent!.trim());
    binaryChip.dispatchEvent(new Event("blur"));
    await nextTick();
    expect(tip()).toBeNull();
    document
      .querySelector<HTMLButtonElement>('button[aria-label="Reveal TLS_CERT"]')!
      .click();
    expect(controller.reveal).toHaveBeenCalledWith("TLS_CERT");

    const lines = Array.from({ length: 28 }, (_, index) => `line ${index + 1}`);
    controller.revealedKey.value = "TLS_CERT";
    controller.revealedValue.value = `${lines.join("\n")}\n`;
    controller.revealedFile.value = TLS_CERT.file;
    await nextTick();

    expect(document.querySelectorAll("tbody tr")).toHaveLength(2);
    const revealed = row("TLS_CERT").querySelector(
      '[data-testid="secret-revealed-value"]',
    )!;
    expect(revealed.querySelector("pre")?.textContent).toBe(
      `${lines.join("\n")}\n`,
    );
    expect(revealed.textContent).toContain("server.pem");
    expect(revealed.textContent).toContain(
      "Showing 8 of 28 lines. Scroll for the rest.",
    );

    // A revealed file can be copied or saved from the same line.
    expect(
      revealed.querySelector('[data-testid="secret-revealed-copy"]'),
    ).not.toBeNull();
    revealed
      .querySelector<HTMLButtonElement>(
        '[data-testid="secret-revealed-download"]',
      )!
      .click();
    expect(controller.downloadRevealed).toHaveBeenCalledOnce();
  });

  it("puts the version in a badge and a short time with the full date behind it", async () => {
    controller.secrets.value = [API_KEY] as never;
    render();
    await nextTick();

    const cells = row("API_KEY").querySelectorAll("td");
    // Updated is the last column before the menu.
    const updated = cells[cells.length - 2]!;
    expect(updated.textContent).toContain("v3");
    const time = updated.querySelector<HTMLElement>(
      '[data-testid="secret-updated"]',
    )!;
    expect(time.textContent?.trim()).toMatch(/^(now|\d+[mhdy])$/);
    expect(time.getAttribute("datetime")).toBe(API_KEY.updatedAt);
    expect(time.getAttribute("title")).toMatch(/2026/);
    expect(
      document.querySelector('[data-testid="secret-updated-tooltip"]'),
    ).toBeNull();

    time.closest("button")!.click();
    await nextTick();
    expect(
      document.querySelector('[data-testid="secret-updated-tooltip"]')
        ?.textContent,
    ).toContain(time.getAttribute("title"));
  });

  it("offers only what a reader can do", async () => {
    controller.secrets.value = [API_KEY] as never;
    render("read");
    await nextTick();

    expect(button("Add secret")).toBeUndefined();
    expect(button("Import")).toBeUndefined();
    const menu = await openRowMenu("API_KEY");
    expect(
      Array.from(menu.querySelectorAll('[role="menuitem"]')).map((item) =>
        item.textContent?.trim(),
      ),
    ).toEqual(["Reveal", "Copy value", "History"]);
  });

  it("shows a file's name to someone with names only, and nothing to open it", async () => {
    controller.secrets.value = [API_KEY, TLS_CERT, ANDROID_KEYSTORE] as never;
    render("metadata");
    await nextTick();

    expect(row("API_KEY").textContent).toContain("Hidden");
    expect(
      row("TLS_CERT").querySelector('[data-testid="secret-file-chip"]')
        ?.textContent,
    ).toContain("server.pem");
    expect(
      document.querySelector('button[aria-label="Reveal TLS_CERT"]'),
    ).toBeNull();
    expect(menuLabels(await openRowMenu("ANDROID_KEYSTORE"))).toEqual([
      "History",
    ]);
  });

  it("says when no key matches the filter", async () => {
    controller.secrets.value = [API_KEY] as never;
    controller.filter.value = "NOPE";
    render();
    await nextTick();

    expect(
      document.querySelector('[data-testid="secrets-no-match"]')?.textContent,
    ).toContain("No keys match “NOPE”.");
  });
});

describe("SecretsPanel Editor view", () => {
  it("names the file secrets it leaves out and leads back to the table", async () => {
    controller.secrets.value = [API_KEY, TLS_CERT, ANDROID_KEYSTORE] as never;
    controller.editorHiddenFiles.value = ["ANDROID_KEYSTORE", "TLS_CERT"];
    render();
    await nextTick();

    button("Editor")?.click();
    await nextTick();

    const note = document.querySelector(
      '[data-testid="env-editor-hidden-files"]',
    )!;
    const text = () => note.textContent?.replace(/\s+/g, " ").trim();
    expect(text()).toBe(
      "File secrets can't be edited hereANDROID_KEYSTORE and TLS_CERT are left out and stay as they are when you save. Change them in Table.",
    );

    controller.editorHiddenFiles.value = ["A", "B", "C", "D", "E"];
    await nextTick();
    expect(text()).toContain("A, B, C and 2 more are left out");

    controller.editorHiddenFiles.value = ["TLS_CERT"];
    await nextTick();
    expect(text()).toBe(
      "File secrets can't be edited hereTLS_CERT is left out and stays as it is when you save. Change it in Table.",
    );

    note.querySelector("button")!.click();
    await nextTick();
    expect(
      document.querySelector('[data-testid="secrets-table"]'),
    ).not.toBeNull();
  });

  it("goes back to the table when the environment changes", async () => {
    controller.secrets.value = [API_KEY] as never;
    render();
    await nextTick();

    button("Editor")?.click();
    await nextTick();
    expect(
      document.querySelector('[data-testid="env-editor-save"]'),
    ).not.toBeNull();

    environmentId.value = "env_2";
    await nextTick();
    expect(
      document.querySelector('[data-testid="env-editor-save"]'),
    ).toBeNull();
    expect(
      document.querySelector('[data-testid="secrets-table"]'),
    ).not.toBeNull();
  });
});

describe("SecretsPanel empty environment", () => {
  it("says so when a dropped file isn't a .env file", async () => {
    render();
    await nextTick();
    expect(
      document.querySelector('[data-testid="drop-file-error"]'),
    ).toBeNull();

    dropImport.fileError.value =
      "release.jks isn't a .env file. To store it as a secret, use Add secret.";
    await nextTick();

    expect(
      document.querySelector('[data-testid="drop-file-error"]')?.textContent,
    ).toContain("release.jks isn't a .env file.");
  });

  it("walks a writer through the first secrets", async () => {
    render();
    await nextTick();

    const checklist = document.querySelector('[data-testid="first-run"]');
    expect(checklist?.textContent).toContain("Get payments running");
    expect(checklist?.textContent).toContain(
      "payments, with dev and production.",
    );
    expect(
      checklist?.querySelector('[aria-current="step"]')?.textContent,
    ).toContain("Add secrets to");
    expect(checklist?.textContent).toContain(
      "dopbase import payments/production .env",
    );
    expect(checklist?.textContent).toContain(
      "dopbase run payments/production -- npm run dev",
    );
    const dropZone = checklist?.querySelector('[data-testid="env-drop-zone"]');
    expect(dropZone?.textContent).toContain("Choose a file");
    expect(dropZone?.textContent).toContain("Paste .env");
    expect(dropZone?.textContent).toContain("Add secret");
    expect(
      document.querySelector('[data-testid="secrets-toolbar"]'),
    ).toBeNull();
  });

  it("waits for the project's environments before picking a start", async () => {
    empty.view.value = "loading";
    render();
    await nextTick();

    expect(
      document.querySelector('[data-testid="empty-skeleton"]'),
    ).not.toBeNull();
    expect(document.querySelector('[data-testid="first-run"]')).toBeNull();
  });

  it("starts from another environment's keys, values left empty by default", async () => {
    empty.view.value = "start";
    empty.sources.value = [
      { id: "env_dev", name: "dev", secretCount: 14, canCopyValues: true },
      { id: "env_qa", name: "qa", secretCount: 2, canCopyValues: true },
    ];
    render();
    await nextTick();

    const start = document.querySelector('[data-testid="empty-start"]');
    expect(start?.textContent).toContain("production has no secrets yet");
    expect(start?.textContent).toContain("dev already has 14.");
    expect(start?.textContent).toContain("Values start empty");
    expect(
      start?.querySelector('[data-testid="env-drop-zone"]'),
    ).not.toBeNull();
    expect(start?.textContent).toContain(
      "dopbase import payments/production .env",
    );
    expect(document.querySelector('[data-testid="first-run"]')).toBeNull();

    button("Review 14 keys")?.click();
    await nextTick();
    expect(copyDialog).toMatchObject({
      open: true,
      source: { name: "dev" },
      withValues: false,
    });
  });

  it("asks for values only when chosen and readable", async () => {
    empty.view.value = "start";
    empty.sources.value = [
      { id: "env_dev", name: "dev", secretCount: 14, canCopyValues: true },
    ];
    render();
    await nextTick();

    button("Keys and values")?.click();
    await nextTick();
    button("Review 14 keys")?.click();
    await nextTick();

    expect(copyDialog.withValues).toBe(true);
  });

  it("copies only keys from an environment you can't read", async () => {
    empty.view.value = "start";
    empty.sources.value = [
      { id: "env_prod", name: "prod", secretCount: 1, canCopyValues: false },
    ];
    render();
    await nextTick();

    expect(button("Keys and values")).toBeUndefined();
    expect(document.body.textContent).toContain("but not its values");
    expect(button("Review 1 key")).toBeDefined();
  });

  it("tells a reader why they can't add secrets and where to ask", async () => {
    render("read", true);
    await nextTick();

    expect(document.querySelector('[data-testid="first-run"]')).toBeNull();
    const state = document.querySelector(
      '[data-testid="secrets-read-only-empty"]',
    );
    expect(state?.textContent).toContain("production has no secrets yet");
    expect(state?.textContent).toContain("adding secrets needs write access");
    expect(state?.textContent).toContain("dopbase run payments/production");

    button("See who has access")?.click();
    expect(routerPush).toHaveBeenCalledWith({
      name: "project-access",
      params: { projectRef: "payments" },
    });
  });

  it("offers no Access link to a reader who can't open the Access tab", async () => {
    render("read");
    await nextTick();

    const state = document.querySelector(
      '[data-testid="secrets-read-only-empty"]',
    );
    expect(state?.textContent).toContain(
      "A project manager of payments can add them",
    );
    expect(button("See who has access")).toBeUndefined();
  });
});

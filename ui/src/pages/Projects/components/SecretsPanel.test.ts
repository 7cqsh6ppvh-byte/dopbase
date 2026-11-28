import { createApp, h, nextTick, ref } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Level } from "~/services/access.api";
import { useAuthStore } from "~/stores/auth.store";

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
      actionError: ref<string | null>(null),
      revealedKey: none<string>(),
      revealedValue: none<string>(),
      revealedFile: none<{ name: string; encoding: string; size: number }>(),
      revealCountdown: ref("28s"),
      showReferences: ref(false),
      revealedResolved: none<string>(),
      setShowReferences: vi.fn(),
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
const routeState = await vi.hoisted(async () => {
  const { reactive } = await import("vue");
  return reactive({
    name: "environment",
    query: {} as Record<string, string>,
    params: {},
  });
});
vi.mock("vue-router", () => ({
  useRoute: () => routeState,
  useRouter: () => ({ push: routerPush }),
}));
/** Each mocked child's `emit`, so a test can play its events. */
type Emit = (event: string, ...args: unknown[]) => void;
const emitters = vi.hoisted(
  () =>
    ({}) as {
      copy?: Emit;
      history?: Emit;
      importDialog?: Emit;
      exportDialog?: Emit;
      editor?: Emit;
    },
);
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
      setup(props, { emit }) {
        emitters.copy = emit as Emit;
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
vi.mock("./EnvFileEditor.vue", async () => {
  const { defineComponent: define } = await import("vue");
  return {
    default: define({
      setup(_props, { emit }) {
        emitters.editor = emit as Emit;
        return () => null;
      },
    }),
  };
});
const toolbarDialogs = vi.hoisted(() => ({
  importOpen: false,
  exportOpen: false,
}));
vi.mock("./ImportSecretsDialog.vue", async () => {
  const { defineComponent: define } = await import("vue");
  return {
    default: define({
      props: { open: Boolean },
      setup(props, { emit }) {
        emitters.importDialog = emit as Emit;
        return () => {
          toolbarDialogs.importOpen = props.open;
          return null;
        };
      },
    }),
  };
});
vi.mock("./ExportSecretsDialog.vue", async () => {
  const { defineComponent: define } = await import("vue");
  return {
    default: define({
      props: { open: Boolean },
      setup(props, { emit }) {
        emitters.exportDialog = emit as Emit;
        return () => {
          toolbarDialogs.exportOpen = props.open;
          return null;
        };
      },
    }),
  };
});
const history = vi.hoisted(() => ({ key: null as string | null }));
vi.mock("./SecretHistoryDialog.vue", async () => {
  const { defineComponent: define } = await import("vue");
  return {
    default: define({
      props: { secretKey: { type: String, default: null } },
      setup(props, { emit }) {
        emitters.history = emit as Emit;
        return () => {
          history.key = props.secretKey;
          return null;
        };
      },
    }),
  };
});

const clipboard = vi.hoisted(() => ({
  copyText: vi.fn<(value: string) => Promise<boolean>>(async () => true),
}));
vi.mock("~/utils/clipboard", () => clipboard);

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

// Most tests use the Editor view, which the server turns on with
// DOPBASE_SECRET_EDITOR. The tests for the flag turn it off.
beforeEach(() => {
  useAuthStore().session = { features: ["secret_editor"] } as never;
});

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
  controller.actionError.value = null;
  clipboard.copyText.mockClear();
  clipboard.copyText.mockResolvedValue(true);
  controller.copiedKey.value = null;
  controller.revealedKey.value = null;
  controller.revealedValue.value = null;
  controller.revealedFile.value = null;
  controller.showReferences.value = false;
  controller.revealedResolved.value = null;
  controller.setShowReferences.mockClear();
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
    const checkbox = Array.from(
      document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
    ).find(
      (box) => box.closest("label")?.textContent?.trim() === "Use empty value",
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

  it("trims spaces and line breaks around a value by default", async () => {
    await mountPanel();
    const trim = document.querySelector<HTMLInputElement>(
      '[data-testid="secret-trim-spaces"] input',
    )!;
    expect(trim.checked).toBe(true);
    expect(trim.closest("label")?.textContent?.trim()).toBe("Trim whitespace");
    inputValue(
      document.querySelector<HTMLInputElement>('input[name="key"]')!,
      "API_TOKEN",
    );
    inputValue(
      document.querySelector<HTMLTextAreaElement>('textarea[name="value"]')!,
      "  tok en-123 \n",
    );

    document.querySelector<HTMLFormElement>("form")?.requestSubmit();
    await nextTick();

    expect(controller.setSecret).toHaveBeenCalledWith(
      "API_TOKEN",
      "tok en-123",
    );
  });

  it("asks for a value when trimming leaves nothing", async () => {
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

    expect(controller.setSecret).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain(
      "Enter a value or select Use empty value.",
    );
  });

  it("keeps whitespace when trimming is off", async () => {
    await mountPanel();
    inputValue(
      document.querySelector<HTMLInputElement>('input[name="key"]')!,
      "SPACES",
    );
    inputValue(
      document.querySelector<HTMLTextAreaElement>('textarea[name="value"]')!,
      "   ",
    );
    document
      .querySelector<HTMLInputElement>(
        '[data-testid="secret-trim-spaces"] input',
      )!
      .click();
    await nextTick();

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
  it("trims a new value by default", async () => {
    controller.secrets.value = [API_KEY] as never;
    render();
    await nextTick();
    const menu = await openRowMenu("API_KEY");
    Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'))
      .find((item) => item.textContent?.trim() === "Edit value")!
      .click();
    await nextTick();
    inputValue(
      document.querySelector<HTMLTextAreaElement>('textarea[name="value"]')!,
      " rotated-key\n",
    );

    document.querySelector<HTMLFormElement>("form")?.requestSubmit();
    await nextTick();

    expect(controller.setSecret).toHaveBeenCalledWith("API_KEY", "rotated-key");
  });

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

    // Hovering the dots says what a click does, never the value.
    const mask = document.querySelector<HTMLButtonElement>(
      'button[aria-label="Reveal API_KEY"]',
    )!;
    const tip = document.getElementById(
      mask.getAttribute("aria-describedby")!,
    )!;
    expect(tip.getAttribute("role")).toBe("tooltip");
    expect(tip.textContent).toContain("Click to reveal");
    expect(tip.textContent).toContain("Shows for 30 seconds and is logged.");
    mask.click();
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
    // The countdown says what it counts, and is the button that hides it.
    expect(
      top.querySelector('[data-testid="secret-revealed-hide"]')?.textContent,
    ).toContain("Hide in 28s");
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

describe("SecretsPanel key names", () => {
  const LONG_KEY = "THIS_IS_PAYMENT_SECRETS_LONG_ITS_NOT_FIT_ON_TABLE_WIDTH";
  const keys = ["DATABASE_URL", "REDIS_URL", "STRIPE_KEY"];

  function withSecrets(names: string[]): void {
    controller.secrets.value = names.map((key) => ({
      ...API_KEY,
      key,
    })) as never;
  }

  function check(element: HTMLElement | null): Promise<void> {
    const input = element!.querySelector<HTMLInputElement>("input")!;
    input.checked = !input.checked;
    input.dispatchEvent(new Event("change"));
    return nextTick();
  }

  const rowBox = (key: string) =>
    row(key).querySelector<HTMLElement>('[data-testid="secret-select"]');
  const headerBox = () =>
    document.querySelector<HTMLElement>('[data-testid="secrets-select-all"]');
  const selectionBar = () =>
    document.querySelector<HTMLElement>('[data-testid="secrets-selection"]');

  const keyName = (key: string) =>
    row(key).querySelector<HTMLElement>('[data-testid="secret-key"]')!;

  describe("long names", () => {
    const LONG_TWO = "ANOTHER_VERY_LONG_PAYMENT_PROVIDER_KEY";

    // Happy DOM lays nothing out, so say a name wider than 20 characters
    // overflows its cell.
    beforeEach(() => {
      Object.defineProperty(HTMLElement.prototype, "scrollWidth", {
        configurable: true,
        get(this: HTMLElement) {
          return (this.textContent ?? "").length * 8;
        },
      });
      Object.defineProperty(HTMLElement.prototype, "clientWidth", {
        configurable: true,
        get: () => 160,
      });
    });
    afterEach(() => {
      Reflect.deleteProperty(HTMLElement.prototype, "scrollWidth");
      Reflect.deleteProperty(HTMLElement.prototype, "clientWidth");
    });

    async function show(names: string[]): Promise<void> {
      withSecrets(names);
      render();
      await nextTick();
      await nextTick();
    }

    it("cuts a long key with an ellipsis until it's clicked", async () => {
      await show([LONG_KEY]);
      const name = keyName(LONG_KEY);

      expect(name.tagName).toBe("BUTTON");
      expect(name.textContent?.trim()).toBe(LONG_KEY);
      expect(name.className).toContain("truncate");
      expect(name.getAttribute("aria-expanded")).toBe("false");
      expect(name.title).toBe("Click to show the full name");
    });

    it("leaves a name that fits as plain text a click does nothing to", async () => {
      controller.revealedKey.value = "DATABASE_URL";
      controller.revealedValue.value = "postgres://...";
      await show(keys);
      const name = keyName("REDIS_URL");

      expect(name.tagName).toBe("SPAN");
      expect(name.hasAttribute("aria-expanded")).toBe(false);
      expect(name.hasAttribute("title")).toBe(false);
      name.click();
      await nextTick();
      expect(controller.hideRevealed).not.toHaveBeenCalled();
    });

    it("shows the full name on click, breaking after underscores, and folds it again", async () => {
      await show([LONG_KEY]);

      keyName(LONG_KEY).click();
      await nextTick();
      let name = keyName(LONG_KEY);
      expect(name.className).not.toContain("truncate");
      expect(name.getAttribute("aria-expanded")).toBe("true");
      expect(name.title).toBe("Click to shorten");
      expect(name.textContent).toBe(LONG_KEY);
      expect(name.querySelectorAll("wbr")).toHaveLength(
        LONG_KEY.split("_").length,
      );

      name.click();
      await nextTick();
      name = keyName(LONG_KEY);
      expect(name.className).toContain("truncate");
      expect(name.getAttribute("aria-expanded")).toBe("false");
    });

    it("opens one key name at a time", async () => {
      await show([LONG_KEY, LONG_TWO]);

      keyName(LONG_KEY).click();
      await nextTick();
      keyName(LONG_TWO).click();
      await nextTick();

      expect(keyName(LONG_KEY).getAttribute("aria-expanded")).toBe("false");
      expect(keyName(LONG_TWO).getAttribute("aria-expanded")).toBe("true");
    });

    it("hides a revealed value when a key name is opened", async () => {
      controller.revealedKey.value = "DATABASE_URL";
      controller.revealedValue.value = "postgres://...";
      await show(["DATABASE_URL", LONG_KEY]);

      keyName(LONG_KEY).click();
      await nextTick();

      expect(controller.hideRevealed).toHaveBeenCalledTimes(1);
      expect(keyName(LONG_KEY).getAttribute("aria-expanded")).toBe("true");
    });

    it("folds an open key name when a value is revealed", async () => {
      await show(["DATABASE_URL", LONG_KEY]);
      keyName(LONG_KEY).click();
      await nextTick();

      // What the controller does once Reveal succeeds.
      controller.revealedKey.value = "DATABASE_URL";
      controller.revealedValue.value = "postgres://...";
      await nextTick();

      expect(keyName(LONG_KEY).getAttribute("aria-expanded")).toBe("false");
    });

    it("folds an open key name in another environment", async () => {
      await show([LONG_KEY]);
      keyName(LONG_KEY).click();
      await nextTick();

      environmentId.value = "env_2";
      await nextTick();
      await nextTick();
      expect(keyName(LONG_KEY).getAttribute("aria-expanded")).toBe("false");
    });

    it("forgets an open name once the filter hides it", async () => {
      await show([LONG_KEY, LONG_TWO]);
      keyName(LONG_KEY).click();
      await nextTick();

      controller.filter.value = "ANOTHER";
      await nextTick();
      controller.filter.value = "";
      await vi.waitFor(() =>
        expect(keyName(LONG_KEY).getAttribute("aria-expanded")).toBe("false"),
      );
    });
  });

  it("copies a key's name from its row and confirms it", async () => {
    withSecrets([LONG_KEY]);
    render();
    await nextTick();
    const copy = row(LONG_KEY).querySelector<HTMLButtonElement>(
      '[data-testid="secret-copy-key"]',
    )!;
    expect(copy.getAttribute("aria-label")).toBe(`Copy key ${LONG_KEY}`);

    copy.click();
    await vi.waitFor(() =>
      expect(copy.getAttribute("aria-label")).toBe(`Copied ${LONG_KEY}`),
    );
    expect(clipboard.copyText).toHaveBeenCalledWith(LONG_KEY);
    // Copying a name never reads the value.
    expect(controller.copyValue).not.toHaveBeenCalled();
  });

  it("says so when the browser blocks the copy", async () => {
    clipboard.copyText.mockResolvedValue(false);
    withSecrets(keys);
    render();
    await nextTick();
    row("REDIS_URL")
      .querySelector<HTMLButtonElement>('[data-testid="secret-copy-key"]')!
      .click();

    await vi.waitFor(() =>
      expect(document.body.textContent).toContain(
        "The browser blocked the copy",
      ),
    );
  });

  it("shows the selection bar once a row is picked", async () => {
    withSecrets(keys);
    render();
    await nextTick();
    expect(selectionBar()).toBeNull();

    await check(rowBox("REDIS_URL"));
    expect(selectionBar()?.textContent).toContain("1 selected");
    expect(row("REDIS_URL").dataset.selected).toBe("true");

    await check(rowBox("STRIPE_KEY"));
    expect(selectionBar()?.textContent).toContain("2 selected");
  });

  it("copies the picked names one per line, in table order", async () => {
    withSecrets(keys);
    render();
    await nextTick();
    await check(rowBox("STRIPE_KEY"));
    await check(rowBox("DATABASE_URL"));

    button("Copy names")?.click();
    await vi.waitFor(() =>
      expect(selectionBar()?.textContent).toContain("Copied 2 key names"),
    );
    expect(clipboard.copyText).toHaveBeenCalledWith("DATABASE_URL\nSTRIPE_KEY");
  });

  it("selects only the filtered rows from the header box", async () => {
    withSecrets(keys);
    controller.filter.value = "_URL";
    render();
    await nextTick();
    await check(headerBox());

    expect(selectionBar()?.textContent).toContain("2 selected");
    button("Copy names")?.click();
    await vi.waitFor(() =>
      expect(clipboard.copyText).toHaveBeenCalledWith(
        "DATABASE_URL\nREDIS_URL",
      ),
    );
  });

  it("marks the header box partly checked while only some rows are picked", async () => {
    withSecrets(keys);
    render();
    await nextTick();
    await check(rowBox("REDIS_URL"));

    const input = headerBox()!.querySelector<HTMLInputElement>("input")!;
    expect(input.indeterminate).toBe(true);
    expect(input.checked).toBe(false);
  });

  it("clears the selection from the bar", async () => {
    withSecrets(keys);
    render();
    await nextTick();
    await check(headerBox());
    button("Clear")?.click();
    await nextTick();

    expect(selectionBar()).toBeNull();
  });

  it("clears the selection in another environment", async () => {
    withSecrets(keys);
    render();
    await nextTick();
    await check(rowBox("REDIS_URL"));

    environmentId.value = "env_2";
    await nextTick();
    await nextTick();
    expect(selectionBar()).toBeNull();
  });

  it("lets someone who can only read copy names too", async () => {
    withSecrets(keys);
    render("read");
    await nextTick();
    await check(rowBox("REDIS_URL"));

    expect(button("Copy names")).toBeDefined();
  });

  it("spans the no-match row across the selection column", async () => {
    withSecrets(keys);
    controller.filter.value = "NOPE";
    render();
    await nextTick();

    expect(
      document
        .querySelector('[data-testid="secrets-no-match"]')
        ?.getAttribute("colspan"),
    ).toBe("5");
  });
});

describe("SecretsPanel copy feedback", () => {
  function withKeys(names: string[]): void {
    controller.secrets.value = names.map((key) => ({
      ...API_KEY,
      key,
    })) as never;
  }
  const tick = (key: string) => {
    const input = row(key).querySelector<HTMLInputElement>(
      '[data-testid="secret-select"] input',
    )!;
    input.checked = true;
    input.dispatchEvent(new Event("change"));
  };

  it("turns Copied back into Copy names after a moment", async () => {
    vi.useFakeTimers();
    try {
      withKeys(["DATABASE_URL", "REDIS_URL"]);
      render();
      await nextTick();
      tick("REDIS_URL");
      await nextTick();

      button("Copy names")?.click();
      await vi.advanceTimersByTimeAsync(0);
      expect(button("Copied 1 key name")).toBeDefined();

      await vi.advanceTimersByTimeAsync(1500);
      expect(button("Copy names")).toBeDefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it("clears the blocked-copy note once a copy works", async () => {
    withKeys(["DATABASE_URL"]);
    render();
    await nextTick();
    clipboard.copyText.mockResolvedValueOnce(false);
    const copy = () =>
      row("DATABASE_URL")
        .querySelector<HTMLButtonElement>('[data-testid="secret-copy-key"]')!
        .click();

    copy();
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain(
        "The browser blocked the copy",
      ),
    );
    copy();
    await vi.waitFor(() =>
      expect(document.body.textContent).not.toContain(
        "The browser blocked the copy",
      ),
    );
  });

  it("keeps another error when a copy works", async () => {
    withKeys(["DATABASE_URL"]);
    controller.actionError.value = "Could not reveal the secret.";
    render();
    await nextTick();
    row("DATABASE_URL")
      .querySelector<HTMLButtonElement>('[data-testid="secret-copy-key"]')!
      .click();
    await vi.waitFor(() => expect(clipboard.copyText).toHaveBeenCalled());
    await nextTick();

    expect(document.body.textContent).toContain("Could not reveal the secret.");
  });

  it("can't select all while the filter shows no rows", async () => {
    withKeys(["DATABASE_URL"]);
    controller.filter.value = "NOPE";
    render();
    await nextTick();

    const all = document.querySelector<HTMLInputElement>(
      '[data-testid="secrets-select-all"] input',
    )!;
    expect(all.disabled).toBe(true);
  });
});

describe("SecretsPanel everyday actions", () => {
  afterEach(() => {
    controller.loading.value = false;
    controller.loadError.value = null as never;
    controller.editorDirty.value = false;
    controller.editorLoadError.value = null as never;
    controller.editorAwaitingReauth.value = false;
    controller.editorDiff.value = null as never;
    controller.editorContent.value = "";
    controller.deleteSecret.mockReset();
    controller.deleteSecret.mockResolvedValue(undefined);
    toolbarDialogs.importOpen = false;
    toolbarDialogs.exportOpen = false;
    vi.clearAllMocks();
  });

  async function withRow(): Promise<void> {
    controller.secrets.value = [API_KEY, TLS_CERT] as never;
    render();
    await nextTick();
  }

  const menuItem = (menu: HTMLElement, label: string) =>
    Array.from(
      menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
    ).find((item) => item.textContent?.trim() === label);

  it("narrows the table as the filter is typed", async () => {
    await withRow();
    inputValue(
      document.querySelector<HTMLInputElement>(
        'input[placeholder="Filter keys"]',
      )!,
      "TLS",
    );
    expect(controller.filter.value).toBe("TLS");
  });

  it("opens Export and Import from the toolbar", async () => {
    await withRow();
    document
      .querySelector<HTMLButtonElement>('[data-testid="secrets-export"]')!
      .click();
    document
      .querySelector<HTMLButtonElement>('[data-testid="secrets-import"]')!
      .click();
    await nextTick();
    expect(toolbarDialogs.exportOpen).toBe(true);
    expect(toolbarDialogs.importOpen).toBe(true);
  });

  it("shows a skeleton on the first load and an error when it fails", async () => {
    controller.loading.value = true;
    render();
    await nextTick();
    expect(
      document.querySelector('[data-testid="secrets-skeleton"]'),
    ).not.toBeNull();

    controller.loading.value = false;
    controller.loadError.value = "Could not load secrets." as never;
    await nextTick();
    expect(document.body.textContent).toContain("Could not load secrets.");
    expect(document.querySelector('[data-testid="secrets-table"]')).toBeNull();
  });

  it("reveals from the row menu, then hides from it", async () => {
    await withRow();
    let menu = await openRowMenu("API_KEY");
    menuItem(menu, "Reveal")!.click();
    expect(controller.reveal).toHaveBeenCalledWith("API_KEY");

    controller.revealedKey.value = "API_KEY";
    controller.revealedValue.value = "sk_live_1";
    await nextTick();
    menu = await openRowMenu("API_KEY");
    menuItem(menu, "Hide")!.click();
    expect(controller.hideRevealed).toHaveBeenCalled();
  });

  it("downloads a file secret from its menu", async () => {
    await withRow();
    const menu = await openRowMenu("TLS_CERT");
    menuItem(menu, "Download file")!.click();
    expect(controller.downloadFile).toHaveBeenCalledWith("TLS_CERT");
  });

  it("deletes a secret once its key is typed, and says when that fails", async () => {
    await withRow();
    const confirm = () =>
      document.querySelector<HTMLElement>(
        '[role="dialog"][aria-label="Delete secret"]',
      );

    menuItem(await openRowMenu("API_KEY"), "Delete")!.click();
    await nextTick();
    inputValue(confirm()!.querySelector<HTMLInputElement>("input")!, "API_KEY");
    await nextTick();
    controller.deleteSecret.mockRejectedValueOnce(new Error("offline"));
    button("Delete secret")!.click();
    await vi.waitFor(() =>
      expect(confirm()?.textContent).toContain(
        "The secret could not be deleted.",
      ),
    );

    button("Delete secret")!.click();
    await vi.waitFor(() => expect(confirm()).toBeNull());
    expect(controller.deleteSecret).toHaveBeenCalledWith("API_KEY");
  });

  it("closes the full date when its time loses focus", async () => {
    await withRow();
    const time = row("API_KEY").querySelector<HTMLButtonElement>(
      'button[aria-label^="Updated"]',
    )!;
    time.click();
    await nextTick();
    expect(
      document.querySelector('[data-testid="secret-updated-tooltip"]'),
    ).not.toBeNull();

    time.dispatchEvent(new FocusEvent("blur"));
    await nextTick();
    expect(
      document.querySelector('[data-testid="secret-updated-tooltip"]'),
    ).toBeNull();
  });

  it("closes the Add secret form with Cancel", async () => {
    await withRow();
    button("Add secret")!.click();
    await nextTick();
    expect(
      document.querySelector('[role="dialog"][aria-label="Add secret"]'),
    ).not.toBeNull();

    button("Cancel")!.click();
    await nextTick();
    expect(
      document.querySelector('[role="dialog"][aria-label="Add secret"]'),
    ).toBeNull();
  });

  it("refuses a key the server wouldn't take", async () => {
    await withRow();
    button("Add secret")!.click();
    await nextTick();
    inputValue(
      document.querySelector<HTMLInputElement>('input[name="key"]')!,
      "1BAD KEY",
    );
    inputValue(
      document.querySelector<HTMLTextAreaElement>("textarea")!,
      "value",
    );
    button("Save secret")!.click();
    await nextTick();

    expect(document.body.textContent).toContain("Use 1 to 128 characters.");
    expect(controller.setSecret).not.toHaveBeenCalled();
  });

  describe("Editor", () => {
    async function openEditorView(): Promise<void> {
      await withRow();
      button("Editor")!.click();
      await nextTick();
    }

    it("asks before throwing away unsaved edits when going back to Table", async () => {
      await openEditorView();
      controller.editorDirty.value = true;
      await nextTick();
      expect(document.body.textContent).toContain("unsaved changes");

      button("Table")!.click();
      await nextTick();
      expect(
        document.querySelector(
          '[role="dialog"][aria-label="Discard unsaved changes?"]',
        ),
      ).not.toBeNull();
      button("Discard changes")!.click();
      await nextTick();

      expect(controller.closeEditor).toHaveBeenCalled();
      expect(
        document.querySelector('[data-testid="secrets-table"]'),
      ).not.toBeNull();
    });

    it("offers Try again when the editor couldn't load", async () => {
      await openEditorView();
      controller.editorContent.value = null as never;
      controller.editorLoadError.value = "Could not load the secrets." as never;
      await nextTick();
      expect(document.body.textContent).toContain(
        "Could not load the secrets.",
      );

      controller.openEditor.mockClear();
      button("Try again")!.click();
      expect(controller.openEditor).toHaveBeenCalledTimes(1);
    });

    it("waits for the password before loading values", async () => {
      await openEditorView();
      controller.editorContent.value = null as never;
      controller.editorAwaitingReauth.value = true;
      await nextTick();
      expect(
        document.querySelector('[data-testid="env-editor-awaiting-reauth"]'),
      ).not.toBeNull();
    });

    it("lists what a save will change before it applies", async () => {
      await openEditorView();
      controller.editorDiff.value = {
        addedKeys: ["NEW_KEY"],
        updatedKeys: ["API_KEY"],
        unchangedKeys: [],
        deletedKeys: ["OLD_KEY"],
      } as never;
      await nextTick();
      const diff = document.querySelector('[data-testid="env-editor-diff"]')!;

      expect(diff.textContent).toContain("Added (1)");
      expect(diff.textContent).toContain("Updated (1)");
      expect(diff.textContent).toContain("Deleted (1)");
      expect(diff.textContent).not.toContain("Unchanged");
      button("Back to editing")!.click();
      expect(controller.backToEditing).toHaveBeenCalled();
    });
  });
});

describe("SecretsPanel dialogs and events", () => {
  afterEach(() => {
    routeState.query = {};
    controller.editorError.value = null as never;
    controller.editorContent.value = "";
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  const menuItem = (menu: HTMLElement, label: string) =>
    Array.from(
      menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
    ).find((item) => item.textContent?.trim() === label);

  async function withRows(): Promise<void> {
    controller.secrets.value = [API_KEY, TLS_CERT] as never;
    render();
    await nextTick();
  }

  it("reloads after coming back from the full-page import", async () => {
    await withRows();
    routeState.query = { imported: "1700000000" };
    await nextTick();
    expect(controller.reload).toHaveBeenCalled();
  });

  it("closes the toolbar dialogs when they ask to", async () => {
    await withRows();
    document
      .querySelector<HTMLButtonElement>('[data-testid="secrets-export"]')!
      .click();
    document
      .querySelector<HTMLButtonElement>('[data-testid="secrets-import"]')!
      .click();
    await nextTick();

    emitters.exportDialog?.("close");
    emitters.importDialog?.("close");
    await nextTick();
    expect(toolbarDialogs.exportOpen).toBe(false);
    expect(toolbarDialogs.importOpen).toBe(false);
  });

  it("hides the value and reloads after a rollback, and closes the history", async () => {
    await withRows();
    menuItem(await openRowMenu("API_KEY"), "History")!.click();
    await nextTick();
    expect(history.key).toBe("API_KEY");

    emitters.history?.("rolled-back", { key: "API_KEY", version: 4 });
    expect(controller.hideRevealed).toHaveBeenCalled();
    expect(controller.reload).toHaveBeenCalled();
    emitters.history?.("close");
    await nextTick();
    expect(history.key).toBeNull();
  });

  it("opens the history from the edit form", async () => {
    await withRows();
    menuItem(await openRowMenu("API_KEY"), "Edit value")!.click();
    await nextTick();
    [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')]
      .find((element) => element.textContent?.includes("See history"))!
      .click();
    await nextTick();
    expect(history.key).toBe("API_KEY");
  });

  it("copies a text file's content from its menu", async () => {
    await withRows();
    menuItem(await openRowMenu("TLS_CERT"), "Copy value")!.click();
    expect(controller.copyValue).toHaveBeenCalledWith("TLS_CERT");
  });

  it("keeps the delete and discard dialogs closable", async () => {
    await withRows();
    menuItem(await openRowMenu("API_KEY"), "Delete")!.click();
    await nextTick();
    button("Cancel")!.click();
    await nextTick();
    expect(
      document.querySelector('[role="dialog"][aria-label="Delete secret"]'),
    ).toBeNull();

    button("Editor")!.click();
    await nextTick();
    controller.editorDirty.value = true;
    await nextTick();
    button("Table")!.click();
    await nextTick();
    button("Cancel")!.click();
    await nextTick();
    controller.editorDirty.value = false;
    expect(
      document.querySelector(
        '[role="dialog"][aria-label="Discard unsaved changes?"]',
      ),
    ).toBeNull();
    expect(document.querySelector('[data-testid="secrets-table"]')).toBeNull();
  });

  it("takes the editor's text and shows a save error", async () => {
    await withRows();
    button("Editor")!.click();
    await nextTick();

    emitters.editor?.("update:modelValue", "API_KEY=new");
    controller.editorError.value = "Line 2 has no '='." as never;
    await nextTick();
    expect(controller.editorContent.value).toBe("API_KEY=new");
    expect(document.body.textContent).toContain("Line 2 has no '='.");
  });

  it("starts the first secrets from a file or a paste", async () => {
    controller.secrets.value = [];
    empty.view.value = "first-run";
    render();
    await nextTick();

    button("Paste .env")!.click();
    await nextTick();
    expect(controller.openEditor).toHaveBeenCalled();
    controller.secrets.value = [];
    button("Table")?.click();
    await nextTick();
    button("Choose a file")?.click();
    await nextTick();
    expect(toolbarDialogs.importOpen).toBe(true);
  });

  it("starts from a file or a paste when another environment has secrets", async () => {
    controller.secrets.value = [];
    empty.view.value = "start";
    empty.sources.value = [
      { id: "env_dev", name: "dev", secretCount: 3, canCopyValues: true },
    ];
    render();
    await nextTick();

    button("Choose a file")!.click();
    await nextTick();
    expect(toolbarDialogs.importOpen).toBe(true);
    button("Paste .env")!.click();
    await nextTick();
    expect(controller.openEditor).toHaveBeenCalled();
  });

  it("reloads once secrets are copied in, and closes the copy dialog", async () => {
    controller.secrets.value = [];
    empty.view.value = "start";
    empty.sources.value = [
      { id: "env_dev", name: "dev", secretCount: 3, canCopyValues: true },
    ];
    render();
    await nextTick();

    emitters.copy?.("copied", { copied: 3 });
    expect(controller.reload).toHaveBeenCalled();
    emitters.copy?.("close");
    await nextTick();
    expect(copyDialog.open).toBe(false);
  });

  it("puts a file's value under its key on a narrow screen", async () => {
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query: string) =>
        ({
          matches: true,
          media: query,
          addEventListener: () => {},
          removeEventListener: () => {},
        }) as unknown as MediaQueryList,
    );
    controller.secrets.value = [TLS_CERT] as never;
    render();
    await nextTick();

    row("TLS_CERT")
      .querySelector<HTMLButtonElement>('button[aria-label="Reveal TLS_CERT"]')!
      .click();
    expect(controller.reveal).toHaveBeenCalledWith("TLS_CERT");

    controller.revealedKey.value = "TLS_CERT";
    controller.revealedValue.value = "-----BEGIN CERTIFICATE-----";
    controller.revealedFile.value = TLS_CERT.file;
    await nextTick();
    const cell = row("TLS_CERT");
    expect(
      cell.querySelector('[data-testid="secret-revealed-value"]'),
    ).not.toBeNull();
    cell
      .querySelector<HTMLButtonElement>(
        '[data-testid="secret-revealed-download"]',
      )!
      .click();
    expect(controller.downloadRevealed).toHaveBeenCalled();
    cell
      .querySelector<HTMLButtonElement>(
        '[data-testid="secret-revealed-value"] button[aria-label]',
      )!
      .click();
    expect(controller.hideRevealed).toHaveBeenCalled();
  });
});

describe("SecretsPanel without the editor", () => {
  function editorOff(): void {
    useAuthStore().session = { features: [] } as never;
  }

  it("shows the table with no Table and Editor switch", async () => {
    editorOff();
    controller.secrets.value = [API_KEY] as never;
    render();
    await nextTick();

    expect(row("API_KEY")).not.toBeNull();
    expect(
      document.querySelector(
        '[role="radiogroup"][aria-label="Show secrets as"]',
      ),
    ).toBeNull();
  });

  it("leaves Paste .env out of an empty environment", async () => {
    editorOff();
    render();
    await nextTick();

    expect(button("Choose a file")).toBeDefined();
    expect(button("Paste .env")).toBeUndefined();
  });
});

describe("SecretsPanel with secret references", () => {
  const DB_USER = { ...API_KEY, key: "DB_USER", version: 1 };

  function referencesOn(): void {
    useAuthStore().session = { features: ["secret_references"] } as never;
  }

  it("suggests the text secrets in the Value field, not files or itself", async () => {
    referencesOn();
    controller.secrets.value = [API_KEY, DB_USER, TLS_CERT] as never;
    render();
    await nextTick();
    button("Add secret")?.click();
    await nextTick();
    inputValue(
      document.querySelector<HTMLInputElement>('input[name="key"]')!,
      "DB_USER",
    );
    await nextTick();
    const field = document.querySelector<HTMLTextAreaElement>(
      'textarea[name="value"]',
    )!;
    expect(
      document.querySelector('[data-testid="secret-value-field"]'),
    ).not.toBeNull();
    field.focus();
    field.value = "${";
    field.setSelectionRange(2, 2);
    field.dispatchEvent(new Event("input", { bubbles: true }));
    await nextTick();
    const options = Array.from(
      document.querySelectorAll('[role="option"]'),
    ).map((option) => option.textContent?.trim());
    expect(options).toEqual(["API_KEY"]);
  });

  it("keeps the plain Value box while references are off", async () => {
    controller.secrets.value = [API_KEY] as never;
    render();
    await nextTick();
    button("Add secret")?.click();
    await nextTick();
    expect(document.querySelector('textarea[name="value"]')).not.toBeNull();
    expect(
      document.querySelector('[data-testid="secret-value-field"]'),
    ).toBeNull();
  });

  it("colours references in a revealed value, but not one to itself", async () => {
    referencesOn();
    controller.secrets.value = [API_KEY, DB_USER] as never;
    render();
    await nextTick();
    controller.revealedKey.value = "API_KEY";
    controller.revealedValue.value = "user=${DB_USER} self=${API_KEY} ${HOME}";
    await nextTick();
    const value = row("API_KEY").querySelector(
      '[data-testid="secret-revealed-text"]',
    )!;
    expect(value.textContent).toBe("user=${DB_USER} self=${API_KEY} ${HOME}");
    expect(
      Array.from(value.querySelectorAll("[data-reference]")).map(
        (node) => node.textContent,
      ),
    ).toEqual(["${DB_USER}"]);
  });

  it("flips a revealed value between as stored and what apps get", async () => {
    referencesOn();
    controller.secrets.value = [API_KEY, DB_USER] as never;
    render();
    await nextTick();
    controller.revealedKey.value = "API_KEY";
    controller.revealedValue.value = "u=${DB_USER} p=${DB_PASS}";
    await nextTick();
    const cell = row("API_KEY");
    const toggle = cell.querySelector<HTMLInputElement>(
      '[data-testid="secret-show-references"] input[role="switch"]',
    )!;
    // As stored by default, with the switch off.
    expect(toggle.checked).toBe(false);
    expect(
      cell.querySelector('[data-testid="secret-revealed-text"]')!.textContent,
    ).toBe("u=${DB_USER} p=${DB_PASS}");
    toggle.click();
    expect(controller.setShowReferences).toHaveBeenCalledWith(true);

    // On, filled in: what is left is what nothing fills in, and Copy copies it.
    controller.showReferences.value = true;
    controller.revealedResolved.value = "u=app p=${DB_PASS}";
    await nextTick();
    const text = cell.querySelector('[data-testid="secret-revealed-text"]')!;
    expect(text.textContent).toBe("u=app p=${DB_PASS}");
    expect(
      Array.from(text.querySelectorAll("[data-unfilled]")).map(
        (node) => node.textContent,
      ),
    ).toEqual(["${DB_PASS}"]);
    expect(
      cell.querySelector('[data-testid="secret-unfilled-note"]')!.textContent,
    ).toContain("Nothing fills in ${DB_PASS}, so apps get it as written.");
    cell
      .querySelector<HTMLButtonElement>('[data-testid="secret-revealed-copy"]')!
      .click();
    await nextTick();
    expect(clipboard.copyText).toHaveBeenCalledWith("u=app p=${DB_PASS}");
  });

  it("has no switch for a value without references, or while references are off", async () => {
    referencesOn();
    controller.secrets.value = [API_KEY, DB_USER] as never;
    render();
    await nextTick();
    controller.revealedKey.value = "API_KEY";
    controller.revealedValue.value = "plain";
    await nextTick();
    expect(
      document.querySelector('[data-testid="secret-show-references"]'),
    ).toBeNull();
    useAuthStore().session = { features: [] } as never;
    controller.revealedValue.value = "u=${DB_USER}";
    await nextTick();
    expect(
      document.querySelector('[data-testid="secret-show-references"]'),
    ).toBeNull();
  });
});

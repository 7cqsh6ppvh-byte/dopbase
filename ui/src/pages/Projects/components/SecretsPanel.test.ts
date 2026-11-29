import { createApp, h, nextTick, ref } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Level } from "~/services/access.api";
import { useAuthStore } from "~/stores/auth.store";
import { ApiError } from "~/services/http.client";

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

function useEmptyValueBox(): HTMLInputElement | undefined {
  return Array.from(
    document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
  ).find(
    (box) => box.closest("label")?.textContent?.trim() === "Use empty value",
  );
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
  it("asks for a value before it saves a text secret", async () => {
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
  });

  it("asks for a file before it saves a file secret", async () => {
    await mountPanel();
    inputValue(
      document.querySelector<HTMLInputElement>('input[name="key"]')!,
      "EMPTY_OK",
    );
    await chooseKind("file");

    document.querySelector<HTMLFormElement>("form")?.requestSubmit();
    await nextTick();

    expect(controller.setSecret).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Choose a file to upload.");
  });

  it("disables the field for an empty value and restores an earlier draft", async () => {
    await mountPanel();
    const value = document.querySelector<HTMLTextAreaElement>(
      'textarea[name="value"]',
    )!;
    const checkbox = useEmptyValueBox()!;
    inputValue(value, "draft-secret");

    checkbox.click();
    await nextTick();
    expect(value.disabled).toBe(true);
    expect(value.value).toBe("");

    checkbox.click();
    await nextTick();
    expect(value.disabled).toBe(false);
    expect(value.value).toBe("draft-secret");
  });

  it("saves an empty value once Use empty value is ticked", async () => {
    await mountPanel();
    inputValue(
      document.querySelector<HTMLInputElement>('input[name="key"]')!,
      "OPTIONAL_VALUE",
    );
    inputValue(
      document.querySelector<HTMLTextAreaElement>('textarea[name="value"]')!,
      "draft-secret",
    );
    useEmptyValueBox()!.click();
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

  /** Waits until the picked file has been read and shows as a chip. */
  const fileRead = () =>
    vi.waitFor(() =>
      expect(
        document.querySelector('[data-testid="secret-file-chip"]'),
      ).not.toBeNull(),
    );

  it("suggests a key from a picked file's name", async () => {
    await mountPanel();

    await pickFiles(new File(["pem"], "server.pem"));

    await vi.waitFor(() =>
      expect(
        document.querySelector<HTMLInputElement>('input[name="key"]')!.value,
      ).toBe("SERVER_PEM"),
    );
  });

  it("saves a picked text file with its file tag", async () => {
    await mountPanel();
    const pem =
      "-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n";
    await pickFiles(new File([pem], "server.pem"));
    await fileRead();

    document.querySelector<HTMLFormElement>("form")?.requestSubmit();
    await nextTick();

    expect(controller.setSecret).toHaveBeenCalledWith("SERVER_PEM", pem, {
      name: "server.pem",
      encoding: "text",
    });
  });

  it("saves a binary file as base64 with its file tag", async () => {
    await mountPanel();
    inputValue(
      document.querySelector<HTMLInputElement>('input[name="key"]')!,
      "ANDROID_KEYSTORE",
    );
    const bytes = new Uint8Array([0xfe, 0xed, 0xfe, 0xed, 0x00, 0x02]);
    await pickFiles(new File([bytes], "release.jks"));
    await fileRead();

    document.querySelector<HTMLFormElement>("form")?.requestSubmit();
    await nextTick();

    expect(controller.setSecret).toHaveBeenCalledWith(
      "ANDROID_KEYSTORE",
      btoa(String.fromCharCode(...bytes)),
      { name: "release.jks", encoding: "base64" },
    );
  });

  it("keeps a typed key when a file is picked", async () => {
    await mountPanel();
    inputValue(
      document.querySelector<HTMLInputElement>('input[name="key"]')!,
      "ANDROID_KEYSTORE",
    );

    await pickFiles(new File(["bytes"], "release.jks"));
    await fileRead();

    expect(
      document.querySelector<HTMLInputElement>('input[name="key"]')!.value,
    ).toBe("ANDROID_KEYSTORE");
  });

  it("keeps what was typed when a file is refused", async () => {
    await mountPanel();
    inputValue(
      document.querySelector<HTMLTextAreaElement>('textarea[name="value"]')!,
      "typed-before",
    );

    await pickFiles(new File([""], "server.pem"));
    await vi.waitFor(() =>
      expect(
        document.querySelector('[data-testid="secret-file-error"]'),
      ).not.toBeNull(),
    );
    await chooseKind("text");

    expect(
      document.querySelector<HTMLTextAreaElement>('textarea[name="value"]')!
        .value,
    ).toBe("typed-before");
  });

  it("lets a file take the place of an empty value, and back", async () => {
    await mountPanel();
    const checkbox = useEmptyValueBox;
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
    expect(checkbox()).toBeUndefined();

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

  async function openEditFor(secret: { key: string }): Promise<void> {
    controller.secrets.value = [secret] as never;
    render();
    await nextTick();
    const menu = await openRowMenu(secret.key);
    Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'))
      .find((item) => item.textContent?.trim() === "Edit value")!
      .click();
    await nextTick();
  }

  const fileTagWarning = () =>
    document.querySelector('[data-testid="secret-file-tag-warning"]');

  /** Opens the edit form of a file secret and types a value over it. */
  async function typeOverFile(): Promise<void> {
    await openEditFor(TLS_CERT);
    await chooseKind("text");
    inputValue(
      document.querySelector<HTMLTextAreaElement>('textarea[name="value"]')!,
      "pasted",
    );
    await nextTick();
  }

  it("opens a file secret's form on File, ready for its replacement", async () => {
    await openEditFor(TLS_CERT);

    expect(
      document.querySelector('[data-testid="secret-file-drop"]'),
    ).not.toBeNull();
  });

  it("warns that a typed value removes the file tag", async () => {
    await openEditFor(TLS_CERT);
    await chooseKind("text");
    expect(fileTagWarning()).toBeNull();

    inputValue(
      document.querySelector<HTMLTextAreaElement>('textarea[name="value"]')!,
      "pasted",
    );
    await nextTick();

    expect(fileTagWarning()).not.toBeNull();
  });

  it("drops the file tag warning once a file is picked again", async () => {
    await typeOverFile();

    await pickFiles(new File(["new"], "new.pem"));

    await vi.waitFor(() => expect(fileTagWarning()).toBeNull());
  });

  it("saves a new file over a file secret with its tag", async () => {
    await openEditFor(TLS_CERT);
    await pickFiles(new File(["new"], "new.pem"));
    await vi.waitFor(() =>
      expect(
        document.querySelector('[data-testid="secret-file-chip"]'),
      ).not.toBeNull(),
    );

    document.querySelector<HTMLFormElement>("form")?.requestSubmit();
    await nextTick();

    expect(controller.setSecret).toHaveBeenCalledWith("TLS_CERT", "new", {
      name: "new.pem",
      encoding: "text",
    });
  });

  it.each([
    ["left empty", ""],
    ["only spaces, trimmed away", "   \n"],
  ])("refuses a new value %s, like Add secret", async (_case, typed) => {
    await openEditFor(API_KEY);
    inputValue(
      document.querySelector<HTMLTextAreaElement>('textarea[name="value"]')!,
      typed,
    );

    document.querySelector<HTMLFormElement>("form")?.requestSubmit();
    await nextTick();

    expect(controller.setSecret).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain(
      "Enter a value or select Use empty value.",
    );
  });

  it("saves an empty new version once Use empty value is ticked", async () => {
    await openEditFor(API_KEY);
    const box = useEmptyValueBox();
    expect(box).toBeInstanceOf(HTMLInputElement);
    box!.click();
    await nextTick();

    document.querySelector<HTMLFormElement>("form")?.requestSubmit();
    await nextTick();

    expect(controller.setSecret).toHaveBeenCalledWith("API_KEY", "");
  });

  it("warns that an empty value removes the file tag", async () => {
    await openEditFor(TLS_CERT);
    await chooseKind("text");
    const box = useEmptyValueBox();
    expect(box).toBeInstanceOf(HTMLInputElement);
    box!.click();
    await nextTick();

    expect(
      document.querySelector('[data-testid="secret-file-tag-warning"]'),
    ).not.toBeNull();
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

  /** Shows API_KEY's value as the controller holds it once revealed. */
  async function revealApiKey(value = "sk_live_example"): Promise<void> {
    controller.secrets.value = [API_KEY] as never;
    render();
    await nextTick();
    controller.revealedKey.value = "API_KEY";
    controller.revealedValue.value = value;
    await nextTick();
  }

  it("asks to reveal a value when its mask is clicked", async () => {
    controller.secrets.value = [API_KEY] as never;
    render();
    await nextTick();

    document
      .querySelector<HTMLButtonElement>('button[aria-label="Reveal API_KEY"]')!
      .click();

    expect(controller.reveal).toHaveBeenCalledWith("API_KEY");
  });

  it("shows a revealed value in its own row, in place of the mask", async () => {
    await revealApiKey();

    expect(document.querySelectorAll("tbody tr")).toHaveLength(1);
    expect(
      row("API_KEY").querySelector('[data-testid="secret-revealed-text"]')
        ?.textContent,
    ).toBe("sk_live_example");
    expect(
      row("API_KEY").querySelector('button[aria-label="Reveal API_KEY"]'),
    ).toBeNull();
  });

  it("counts the characters of a revealed value", async () => {
    await revealApiKey();

    expect(
      row("API_KEY").querySelector('[data-testid="secret-revealed-length"]')
        ?.textContent,
    ).toContain("15 characters");
  });

  it("shows the time left on a revealed value", async () => {
    await revealApiKey();

    expect(
      row("API_KEY").querySelector('[data-testid="secret-revealed-hide"]')
        ?.textContent,
    ).toContain("28s");
  });

  it("hides a revealed value from its countdown", async () => {
    await revealApiKey();

    document
      .querySelector<HTMLButtonElement>('button[aria-label="Hide API_KEY"]')!
      .click();

    expect(controller.hideRevealed).toHaveBeenCalledTimes(1);
  });

  it("offers no download for a revealed typed value", async () => {
    await revealApiKey();

    expect(
      row("API_KEY").querySelector('[data-testid="secret-revealed-download"]'),
    ).toBeNull();
  });

  it("says how many lines of a long value it shows", async () => {
    const json = JSON.stringify(
      Object.fromEntries(
        Array.from({ length: 30 }, (_, index) => [`key${index}`, index]),
      ),
      null,
      2,
    );

    await revealApiKey(json);

    expect(
      row("API_KEY").querySelector('[data-testid="secret-revealed-lines"]')
        ?.textContent,
    ).toContain("Showing 8 of 32 lines.");
  });

  async function withFileRows(): Promise<void> {
    controller.secrets.value = [API_KEY, TLS_CERT, ANDROID_KEYSTORE] as never;
    render();
    await nextTick();
  }

  const fileChip = (key: string) =>
    row(key).querySelector('[data-testid="secret-file-chip"]')?.textContent;

  it("shows a file's name and size on its chip", async () => {
    await withFileRows();

    expect(fileChip("TLS_CERT")).toContain("server.pem");
    expect(fileChip("TLS_CERT")).toContain("1.7 KB");
  });

  it("marks only a binary file's chip as base64", async () => {
    await withFileRows();

    expect(fileChip("ANDROID_KEYSTORE")).toContain("base64");
    expect(fileChip("TLS_CERT")).not.toContain("base64");
  });

  it.each([
    [
      "TLS_CERT",
      [
        "Reveal",
        "Copy value",
        "Download file",
        "History",
        "Edit value",
        "Delete",
      ],
    ],
    [
      "ANDROID_KEYSTORE",
      ["Download file", "Copy as base64", "History", "Edit value", "Delete"],
    ],
  ])("lists the actions for %s", async (key, labels) => {
    await withFileRows();

    expect(menuLabels(await openRowMenu(key))).toEqual(labels);
  });

  it("downloads a binary file from its menu", async () => {
    await withFileRows();
    const menu = await openRowMenu("ANDROID_KEYSTORE");

    Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'))
      .find((item) => item.textContent?.trim() === "Download file")!
      .click();

    expect(controller.downloadFile).toHaveBeenCalledWith("ANDROID_KEYSTORE");
  });

  const binaryTip = () =>
    row("ANDROID_KEYSTORE").querySelector(
      '[data-testid="secret-binary-tooltip"]',
    );
  const binaryChip = () =>
    row("ANDROID_KEYSTORE").querySelector<HTMLButtonElement>(
      '[data-testid="secret-binary-chip"]',
    )!;

  it("offers no reveal for a binary file", async () => {
    await withFileRows();

    expect(
      document.querySelector('button[aria-label="Reveal ANDROID_KEYSTORE"]'),
    ).toBeNull();
  });

  it("says why a binary file can't be revealed when its chip is clicked", async () => {
    await withFileRows();
    expect(binaryTip()).toBeNull();

    binaryChip().click();
    await nextTick();

    expect(binaryTip()).not.toBeNull();
    expect(controller.reveal).not.toHaveBeenCalled();
  });

  it("closes the binary file note when its chip loses focus", async () => {
    await withFileRows();
    binaryChip().click();
    await nextTick();

    binaryChip().dispatchEvent(new Event("blur"));
    await nextTick();

    expect(binaryTip()).toBeNull();
  });

  it("asks to reveal a text file from its chip", async () => {
    await withFileRows();

    document
      .querySelector<HTMLButtonElement>('button[aria-label="Reveal TLS_CERT"]')!
      .click();

    expect(controller.reveal).toHaveBeenCalledWith("TLS_CERT");
  });

  /** Shows TLS_CERT's content as the controller holds it once revealed. */
  async function revealCertificate(): Promise<void> {
    await withFileRows();
    controller.revealedKey.value = "TLS_CERT";
    controller.revealedValue.value = "line 1\nline 2\n";
    controller.revealedFile.value = TLS_CERT.file;
    await nextTick();
  }

  it("shows a revealed file's content under its name", async () => {
    await revealCertificate();
    const revealed = row("TLS_CERT").querySelector(
      '[data-testid="secret-revealed-value"]',
    )!;

    expect(revealed.querySelector("pre")?.textContent).toBe("line 1\nline 2\n");
    expect(
      revealed.querySelector('[data-testid="secret-file-chip"]')?.textContent,
    ).toContain("server.pem");
  });

  it("downloads a revealed file from its row", async () => {
    await revealCertificate();

    row("TLS_CERT")
      .querySelector<HTMLButtonElement>(
        '[data-testid="secret-revealed-download"]',
      )!
      .click();

    expect(controller.downloadRevealed).toHaveBeenCalledTimes(1);
  });

  /** The Updated column, the last one before the menu. */
  function updatedCell(): HTMLElement {
    const cells = row("API_KEY").querySelectorAll("td");
    return cells[cells.length - 2]!;
  }

  it("puts the version in a badge", async () => {
    controller.secrets.value = [API_KEY] as never;
    render();
    await nextTick();

    expect(updatedCell().textContent).toContain("v3");
  });

  it("shows how long ago a secret was updated", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-25T00:00:00Z"));
    try {
      controller.secrets.value = [API_KEY] as never;
      render();
      await nextTick();

      expect(
        updatedCell()
          .querySelector('[data-testid="secret-updated"]')
          ?.textContent?.trim(),
      ).toBe("2d");
    } finally {
      vi.useRealTimers();
    }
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
  /** Opens the Editor view with these file secrets left out of it. */
  async function editorWithout(hidden: string[]): Promise<HTMLElement> {
    controller.secrets.value = [API_KEY, TLS_CERT, ANDROID_KEYSTORE] as never;
    controller.editorHiddenFiles.value = hidden;
    render();
    await nextTick();
    button("Editor")!.click();
    await nextTick();
    return document.querySelector<HTMLElement>(
      '[data-testid="env-editor-hidden-files"]',
    )!;
  }

  it.each([
    [
      ["TLS_CERT"],
      "TLS_CERT is left out and stays as it is when you save. Change it in Table.",
    ],
    [
      ["ANDROID_KEYSTORE", "TLS_CERT"],
      "ANDROID_KEYSTORE and TLS_CERT are left out and stay as they are when you save. Change them in Table.",
    ],
    [
      ["A", "B", "C", "D", "E"],
      "A, B, C and 2 more are left out and stay as they are when you save. Change them in Table.",
    ],
  ])("names the file secrets it leaves out: %j", async (hidden, note) => {
    const alert = await editorWithout(hidden);

    expect(alert.textContent?.replace(/\s+/g, " ")).toContain(note);
  });

  it("leads back to the table from the file secrets it leaves out", async () => {
    const alert = await editorWithout(["TLS_CERT"]);

    alert.querySelector("button")!.click();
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

  it("walks a writer through the first secrets instead of the toolbar", async () => {
    render();
    await nextTick();

    expect(document.querySelector('[data-testid="first-run"]')).not.toBeNull();
    expect(
      document.querySelector('[data-testid="secrets-toolbar"]'),
    ).toBeNull();
  });

  it("names this project and environment in the first-run commands", async () => {
    render();
    await nextTick();

    expect(
      document.querySelector('[data-testid="first-run"]')?.textContent,
    ).toContain("dopbase import payments/production .env");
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

    button("Review 14 keys")!.click();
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

  it("tells a reader they can read the values here", async () => {
    render("read", true);
    await nextTick();

    expect(
      document.querySelector('[data-testid="secrets-read-only-empty"]')
        ?.textContent,
    ).toContain("You can read");
  });

  it("sends a reader to the Access tab to ask for write access", async () => {
    render("read", true);
    await nextTick();

    button("See who has access")!.click();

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

  it("binds the filter field", async () => {
    await withRow();
    inputValue(
      document.querySelector<HTMLInputElement>(
        'input[placeholder="Filter keys"]',
      )!,
      "TLS",
    );
    expect(controller.filter.value).toBe("TLS");
  });

  const toolbarDialogCases = [
    ["Export", "secrets-export", "exportOpen", "exportDialog"],
    ["Import", "secrets-import", "importOpen", "importDialog"],
  ] as const;

  it.each(toolbarDialogCases)(
    "opens %s from the toolbar",
    async (_name, testId, open) => {
      await withRow();

      document
        .querySelector<HTMLButtonElement>(`[data-testid="${testId}"]`)!
        .click();
      await nextTick();

      expect(toolbarDialogs[open]).toBe(true);
    },
  );

  it.each(toolbarDialogCases)(
    "closes %s when it asks to",
    async (_name, testId, open, emitter) => {
      await withRow();
      document
        .querySelector<HTMLButtonElement>(`[data-testid="${testId}"]`)!
        .click();
      await nextTick();

      emitters[emitter]!("close");
      await nextTick();

      expect(toolbarDialogs[open]).toBe(false);
    },
  );

  it("shows a skeleton on the first load", async () => {
    controller.loading.value = true;
    render();
    await nextTick();

    expect(
      document.querySelector('[data-testid="secrets-skeleton"]'),
    ).not.toBeNull();
  });

  it("shows the load error instead of the table", async () => {
    controller.secrets.value = [API_KEY] as never;
    controller.loadError.value = "Could not load secrets." as never;
    render();
    await nextTick();

    expect(document.body.textContent).toContain("Could not load secrets.");
    expect(document.querySelector('[data-testid="secrets-table"]')).toBeNull();
  });

  it("reveals from the row menu", async () => {
    await withRow();

    menuItem(await openRowMenu("API_KEY"), "Reveal")!.click();

    expect(controller.reveal).toHaveBeenCalledWith("API_KEY");
  });

  it("hides a revealed value from the row menu", async () => {
    await withRow();
    controller.revealedKey.value = "API_KEY";
    controller.revealedValue.value = "sk_live_1";
    await nextTick();

    menuItem(await openRowMenu("API_KEY"), "Hide")!.click();

    expect(controller.hideRevealed).toHaveBeenCalledTimes(1);
  });

  it("downloads a file secret from its menu", async () => {
    await withRow();
    const menu = await openRowMenu("TLS_CERT");
    menuItem(menu, "Download file")!.click();
    expect(controller.downloadFile).toHaveBeenCalledWith("TLS_CERT");
  });

  const deleteDialog = () =>
    document.querySelector<HTMLElement>(
      '[role="dialog"][aria-label="Delete secret"]',
    );

  /** Opens Delete for API_KEY and types its key to confirm. */
  async function confirmDeleteOfApiKey(): Promise<void> {
    await withRow();
    menuItem(await openRowMenu("API_KEY"), "Delete")!.click();
    await nextTick();
    inputValue(
      deleteDialog()!.querySelector<HTMLInputElement>("input")!,
      "API_KEY",
    );
    await nextTick();
  }

  it("deletes a secret once its key is typed", async () => {
    await confirmDeleteOfApiKey();

    button("Delete secret")!.click();

    await vi.waitFor(() => expect(deleteDialog()).toBeNull());
    expect(controller.deleteSecret).toHaveBeenCalledWith("API_KEY");
  });

  it("says when a delete fails", async () => {
    await confirmDeleteOfApiKey();
    controller.deleteSecret.mockRejectedValueOnce(new Error("offline"));

    button("Delete secret")!.click();

    await vi.waitFor(() =>
      expect(deleteDialog()?.textContent).toContain(
        "The secret could not be deleted.",
      ),
    );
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

  it("takes a key with each character the Key hint allows", async () => {
    await withRow();
    button("Add secret")!.click();
    await nextTick();
    const key = document.querySelector<HTMLInputElement>('input[name="key"]')!;
    // DbInput puts its hint under its root, three levels above the input.
    const hint =
      key.parentElement!.parentElement!.parentElement!.querySelector(
        "p",
      )!.textContent!;
    const allowed = [...hint.matchAll(/'(.)'/g)].map((match) => match[1]);
    expect(allowed.length).toBeGreaterThan(0);

    for (const character of allowed) {
      controller.setSecret.mockClear();
      button("Add secret")!.click();
      await nextTick();
      inputValue(
        document.querySelector<HTMLInputElement>('input[name="key"]')!,
        `MY${character}KEY`,
      );
      inputValue(
        document.querySelector<HTMLTextAreaElement>("textarea")!,
        "value",
      );
      button("Save secret")!.click();
      await nextTick();
      expect(controller.setSecret).toHaveBeenCalledWith(
        `MY${character}KEY`,
        "value",
      );
    }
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

    async function withSummary(): Promise<HTMLElement> {
      await openEditorView();
      controller.editorDiff.value = {
        addedKeys: ["NEW_KEY"],
        updatedKeys: ["API_KEY", "DB_USER"],
        unchangedKeys: [],
        deletedKeys: ["OLD_KEY"],
      } as never;
      await nextTick();
      return document.querySelector<HTMLElement>(
        '[data-testid="env-editor-diff"]',
      )!;
    }

    it("counts what a save will change, leaving out empty groups", async () => {
      const diff = await withSummary();

      expect(diff.textContent).toContain("Added (1)");
      expect(diff.textContent).toContain("Updated (2)");
      expect(diff.textContent).toContain("Deleted (1)");
      expect(diff.textContent).not.toContain("Unchanged");
    });

    it("goes back to editing from the summary", async () => {
      await withSummary();

      button("Back to editing")!.click();

      expect(controller.backToEditing).toHaveBeenCalledTimes(1);
    });
  });
});

describe("SecretsPanel dialogs and events", () => {
  afterEach(() => {
    routeState.query = {};
    controller.editorError.value = null as never;
    controller.editorContent.value = "";
    controller.editorDirty.value = false;
    toolbarDialogs.importOpen = false;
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

  it("hides the revealed value after a rollback", async () => {
    await withRows();

    emitters.history!("rolled-back", { key: "API_KEY", version: 4 });

    expect(controller.hideRevealed).toHaveBeenCalledTimes(1);
  });

  it("reloads after a rollback", async () => {
    await withRows();

    emitters.history!("rolled-back", { key: "API_KEY", version: 4 });

    expect(controller.reload).toHaveBeenCalledTimes(1);
  });

  it("closes the history when it asks to", async () => {
    await withRows();
    menuItem(await openRowMenu("API_KEY"), "History")!.click();
    await nextTick();

    emitters.history!("close");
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

  it("closes the delete dialog with Cancel", async () => {
    await withRows();
    menuItem(await openRowMenu("API_KEY"), "Delete")!.click();
    await nextTick();

    button("Cancel")!.click();
    await nextTick();

    expect(
      document.querySelector('[role="dialog"][aria-label="Delete secret"]'),
    ).toBeNull();
  });

  it("stays in the editor when the discard is cancelled", async () => {
    await withRows();
    button("Editor")!.click();
    await nextTick();
    controller.editorDirty.value = true;
    await nextTick();
    button("Table")!.click();
    await nextTick();

    button("Cancel")!.click();
    await nextTick();

    expect(
      document.querySelector(
        '[role="dialog"][aria-label="Discard unsaved changes?"]',
      ),
    ).toBeNull();
    expect(document.querySelector('[data-testid="secrets-table"]')).toBeNull();
  });

  it("passes the editor's text to the controller", async () => {
    await withRows();
    button("Editor")!.click();
    await nextTick();

    emitters.editor!("update:modelValue", "API_KEY=new");

    expect(controller.editorContent.value).toBe("API_KEY=new");
  });

  it("shows a save error under the editor", async () => {
    await withRows();
    button("Editor")!.click();
    await nextTick();

    controller.editorError.value = "Line 2 has no '='." as never;
    await nextTick();

    expect(document.body.textContent).toContain("Line 2 has no '='.");
  });

  /** An empty environment, with other environments to copy from or not. */
  async function emptyEnvironment(view: "first-run" | "start"): Promise<void> {
    empty.view.value = view;
    empty.sources.value =
      view === "start"
        ? [{ id: "env_dev", name: "dev", secretCount: 3, canCopyValues: true }]
        : [];
    render();
    await nextTick();
  }

  it.each(["first-run", "start"] as const)(
    "opens the editor from Paste .env in the %s view",
    async (view) => {
      await emptyEnvironment(view);

      button("Paste .env")!.click();
      await nextTick();

      expect(controller.openEditor).toHaveBeenCalledTimes(1);
    },
  );

  it.each(["first-run", "start"] as const)(
    "opens Import from Choose a file in the %s view",
    async (view) => {
      await emptyEnvironment(view);

      button("Choose a file")!.click();
      await nextTick();

      expect(toolbarDialogs.importOpen).toBe(true);
    },
  );

  it("reloads once secrets are copied in", async () => {
    await emptyEnvironment("start");

    emitters.copy!("copied", { copied: 3 });

    expect(controller.reload).toHaveBeenCalledTimes(1);
  });

  it("closes the copy dialog when it asks to", async () => {
    await emptyEnvironment("start");
    button("Review 3 keys")!.click();
    await nextTick();
    expect(copyDialog.open).toBe(true);

    emitters.copy!("close");
    await nextTick();

    expect(copyDialog.open).toBe(false);
  });

  describe("on a narrow screen", () => {
    /** Shows TLS_CERT as a phone-sized screen lays it out. */
    async function onNarrowScreen(): Promise<void> {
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
    }

    const keyCell = () => row("TLS_CERT").querySelectorAll("td")[1]!;

    /** Reveals TLS_CERT on a narrow screen and returns its key cell. */
    async function revealedOnNarrowScreen(): Promise<HTMLElement> {
      await onNarrowScreen();
      controller.revealedKey.value = "TLS_CERT";
      controller.revealedValue.value = "-----BEGIN CERTIFICATE-----";
      controller.revealedFile.value = TLS_CERT.file;
      await nextTick();
      return keyCell();
    }

    it("asks to reveal a file from its chip under the key", async () => {
      await onNarrowScreen();

      keyCell()
        .querySelector<HTMLButtonElement>(
          'button[aria-label="Reveal TLS_CERT"]',
        )!
        .click();

      expect(controller.reveal).toHaveBeenCalledWith("TLS_CERT");
    });

    it("puts a revealed file under its key", async () => {
      const cell = await revealedOnNarrowScreen();

      expect(
        cell.querySelector('[data-testid="secret-revealed-value"] pre')
          ?.textContent,
      ).toBe("-----BEGIN CERTIFICATE-----");
    });

    it("downloads a revealed file from under its key", async () => {
      const revealed = await revealedOnNarrowScreen();

      revealed
        .querySelector<HTMLButtonElement>(
          '[data-testid="secret-revealed-download"]',
        )!
        .click();

      expect(controller.downloadRevealed).toHaveBeenCalledTimes(1);
    });

    it("hides a revealed file from under its key", async () => {
      const revealed = await revealedOnNarrowScreen();

      revealed
        .querySelector<HTMLButtonElement>('button[aria-label="Hide TLS_CERT"]')!
        .click();

      expect(controller.hideRevealed).toHaveBeenCalledTimes(1);
    });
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

  /** Reveals API_KEY with references on, stored with two of them. */
  async function revealWithReferences(): Promise<HTMLElement> {
    referencesOn();
    controller.secrets.value = [API_KEY, DB_USER] as never;
    render();
    await nextTick();
    controller.revealedKey.value = "API_KEY";
    controller.revealedValue.value = "u=${DB_USER} p=${DB_PASS}";
    await nextTick();
    return row("API_KEY");
  }

  /** Reveals it filled in, where nothing fills in `${DB_PASS}`. */
  async function revealFilledIn(): Promise<HTMLElement> {
    const cell = await revealWithReferences();
    controller.showReferences.value = true;
    controller.revealedResolved.value = "u=app p=${DB_PASS}";
    await nextTick();
    return cell;
  }

  const revealedText = (cell: HTMLElement) =>
    cell.querySelector('[data-testid="secret-revealed-text"]')!;

  it("shows a revealed value as stored by default, with the switch off", async () => {
    const cell = await revealWithReferences();

    expect(
      cell.querySelector<HTMLInputElement>(
        '[data-testid="secret-show-references"] input[role="switch"]',
      )!.checked,
    ).toBe(false);
    expect(revealedText(cell).textContent).toBe("u=${DB_USER} p=${DB_PASS}");
  });

  it("asks to fill in references when the switch is turned on", async () => {
    const cell = await revealWithReferences();

    cell
      .querySelector<HTMLInputElement>(
        '[data-testid="secret-show-references"] input[role="switch"]',
      )!
      .click();

    expect(controller.setShowReferences).toHaveBeenCalledWith(true);
  });

  it("shows the filled-in value while the switch is on", async () => {
    const cell = await revealFilledIn();

    expect(revealedText(cell).textContent).toBe("u=app p=${DB_PASS}");
  });

  it("marks the references nothing fills in", async () => {
    const cell = await revealFilledIn();

    expect(
      Array.from(revealedText(cell).querySelectorAll("[data-unfilled]")).map(
        (node) => node.textContent,
      ),
    ).toEqual(["${DB_PASS}"]);
  });

  it("names each reference nothing fills in", async () => {
    const cell = await revealFilledIn();

    expect(
      Array.from(
        cell.querySelectorAll('[data-testid="secret-unfilled-note"] span'),
      ).map((node) => node.textContent),
    ).toEqual(["${DB_PASS}"]);
  });

  it("copies the filled-in value", async () => {
    const cell = await revealFilledIn();

    cell
      .querySelector<HTMLButtonElement>('[data-testid="secret-revealed-copy"]')!
      .click();
    await nextTick();

    expect(clipboard.copyText).toHaveBeenCalledWith("u=app p=${DB_PASS}");
  });

  it.each([
    ["a value without references", ["secret_references"], "plain"],
    ["references turned off", [], "u=${DB_USER}"],
  ])("has no switch for %s", async (_case, features, value) => {
    useAuthStore().session = { features } as never;
    controller.secrets.value = [API_KEY, DB_USER] as never;
    render();
    await nextTick();
    controller.revealedKey.value = "API_KEY";
    controller.revealedValue.value = value;
    await nextTick();

    expect(
      document.querySelector('[data-testid="secret-show-references"]'),
    ).toBeNull();
  });
});

describe("SecretsPanel save errors and edge cases", () => {
  afterEach(() => {
    routeState.name = "environment";
    routeState.query = {};
    controller.editorLoading.value = false;
    controller.reload.mockClear();
    vi.restoreAllMocks();
  });

  async function openEdit(
    key = "API_KEY",
    rows: { key: string }[] = [API_KEY],
  ): Promise<void> {
    controller.secrets.value = rows as never;
    render();
    await nextTick();
    const menu = await openRowMenu(key);
    Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'))
      .find((item) => item.textContent?.trim() === "Edit value")!
      .click();
    await nextTick();
    inputValue(
      document.querySelector<HTMLTextAreaElement>('textarea[name="value"]')!,
      "rotated",
    );
  }

  it.each([
    [
      new ApiError(400, { REQUEST_INVALID: "bad" }),
      "Keys may use letters, numbers, and '_', and cannot start with a number.",
    ],
    [
      new ApiError(400, { SECRET_FILE_INVALID: "bad" }),
      "The server couldn't store that file.",
    ],
    [
      new ApiError(413, { SECRET_VALUE_TOO_LARGE: "big" }),
      "That is too large. A secret can hold up to 64 KB.",
    ],
    [new Error("offline"), "The secret could not be saved."],
  ])("explains a failed save (%s)", async (cause, message) => {
    await openEdit();
    controller.setSecret.mockRejectedValueOnce(cause);
    document.querySelector<HTMLFormElement>("form")?.requestSubmit();
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain(message),
    );
  });

  /** Submits the open edit form and returns how to fail that save. */
  async function saveThatHangs(): Promise<(cause: unknown) => void> {
    await openEdit();
    let fail!: (cause: unknown) => void;
    controller.setSecret.mockReturnValueOnce(
      new Promise((_resolve, reject) => (fail = reject)),
    );
    document.querySelector<HTMLFormElement>("form")?.requestSubmit();
    await nextTick();
    return fail;
  }

  it("keeps the form open while it saves", async () => {
    await saveThatHangs();

    document
      .querySelector('[role="dialog"][aria-label="Update secret"]')!
      .parentElement!.dispatchEvent(new MouseEvent("mousedown"));
    await nextTick();

    expect(document.querySelector('textarea[name="value"]')).not.toBeNull();
  });

  it("drops a save error that lands after the form closed", async () => {
    const fail = await saveThatHangs();
    const errors = vi.fn();
    app!.config.errorHandler = errors;
    [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')]
      .find((element) => element.textContent?.includes("See history"))!
      .click();
    await nextTick();

    fail(new Error("offline"));
    await nextTick();
    await nextTick();

    expect(errors).not.toHaveBeenCalled();
  });

  it("offers other text secrets as references in the edit form", async () => {
    useAuthStore().session = { features: ["secret_references"] } as never;
    await openEdit("API_KEY", [API_KEY, { ...API_KEY, key: "DB_USER" }]);
    const field = document.querySelector<HTMLTextAreaElement>(
      'textarea[name="value"]',
    )!;
    field.focus();
    field.value = "${";
    field.setSelectionRange(2, 2);
    field.dispatchEvent(new Event("input", { bubbles: true }));
    await nextTick();

    const options = Array.from(
      document.querySelectorAll('[role="option"]'),
    ).map((option) => option.textContent?.trim());
    expect(options).toEqual(["DB_USER"]);
  });

  it("ignores a click on the view that is already open", async () => {
    controller.secrets.value = [API_KEY] as never;
    render();
    await nextTick();

    button("Table")!.click();
    await nextTick();

    expect(controller.closeEditor).not.toHaveBeenCalled();
  });

  it("shows a skeleton while the editor loads", async () => {
    controller.secrets.value = [API_KEY] as never;
    render();
    await nextTick();
    controller.editorLoading.value = true;

    button("Editor")!.click();
    await nextTick();

    expect(
      document.querySelector('[data-testid="env-editor-skeleton"]'),
    ).not.toBeNull();
  });

  it("tells someone with names only that they can see the keys", async () => {
    render("metadata");
    await nextTick();
    expect(
      document.querySelector('[data-testid="secrets-read-only-empty"]')
        ?.textContent,
    ).toContain("You can see the keys in");
  });

  it("doesn't reload for an import outside the environment page", async () => {
    controller.secrets.value = [API_KEY] as never;
    render();
    await nextTick();
    routeState.name = "project";
    routeState.query = { imported: "1700000000" };
    await nextTick();
    expect(controller.reload).not.toHaveBeenCalled();
  });

  it("toggles the full date by clicking its time twice", async () => {
    controller.secrets.value = [API_KEY] as never;
    render();
    await nextTick();
    const time = row("API_KEY").querySelector<HTMLButtonElement>(
      'button[aria-label^="Updated"]',
    )!;
    const tooltip = () =>
      document.querySelector('[data-testid="secret-updated-tooltip"]');

    time.click();
    await nextTick();
    expect(tooltip()?.textContent?.trim()).toBe(
      time.querySelector("time")!.title,
    );

    time.click();
    await nextTick();
    expect(tooltip()).toBeNull();
  });

  it("puts nothing under a plain key on a narrow screen", async () => {
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query: string) =>
        ({
          matches: true,
          media: query,
          addEventListener: () => {},
          removeEventListener: () => {},
        }) as unknown as MediaQueryList,
    );
    controller.secrets.value = [API_KEY] as never;
    render();
    await nextTick();
    expect(
      row("API_KEY").querySelector('button[aria-label="Reveal API_KEY"]'),
    ).toBeNull();
  });
});

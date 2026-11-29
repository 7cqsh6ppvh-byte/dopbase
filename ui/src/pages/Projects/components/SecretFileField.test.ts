import { createApp, h, nextTick, ref } from "vue";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SecretFileDraft, SecretValueKind } from "~/utils/file-secret";
import SecretFileField from "./SecretFileField.vue";

let app: ReturnType<typeof createApp> | null = null;
const kind = ref<SecretValueKind>("text");
const onUpdateFile = vi.fn();
const onUpdateValue = vi.fn();

function mountField(hint: string | null = null): void {
  const host = document.createElement("div");
  document.body.append(host);
  app = createApp(() =>
    h(SecretFileField, {
      kind: kind.value,
      modelValue: "",
      file: null as SecretFileDraft | null,
      hint,
      "onUpdate:kind": (next: SecretValueKind) => (kind.value = next),
      "onUpdate:modelValue": onUpdateValue,
      "onUpdate:file": onUpdateFile,
    }),
  );
  app.mount(host);
}

function drop(target: Element, files: File[]): void {
  const event = new Event("drop", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "dataTransfer", { value: { files } });
  target.dispatchEvent(event);
}

afterEach(() => {
  app?.unmount();
  app = null;
  kind.value = "text";
  document.body.innerHTML = "";
  vi.clearAllMocks();
});

describe("SecretFileField", () => {
  it("reports a typed value", () => {
    mountField();
    const textarea = document.querySelector("textarea")!;

    textarea.value = "typed";
    textarea.dispatchEvent(new Event("input"));

    expect(onUpdateValue).toHaveBeenCalledWith("typed");
  });

  it("ignores a drop with no files on the text box", async () => {
    mountField();

    drop(document.querySelector("textarea")!, []);
    await nextTick();

    expect(kind.value).toBe("text");
    expect(onUpdateFile).not.toHaveBeenCalled();
  });

  it("switches to File and takes a file dropped on the text box", async () => {
    mountField();

    drop(document.querySelector("textarea")!, [
      new File(["pem"], "server.pem"),
    ]);

    await vi.waitFor(() =>
      expect(onUpdateFile).toHaveBeenCalledWith(
        expect.objectContaining({ name: "server.pem" }),
      ),
    );
    expect(kind.value).toBe("file");
  });

  it("shows the hint under the upload box", () => {
    kind.value = "file";
    mountField("Shown under the box.");

    expect(
      document.querySelector('[data-testid="secret-file-field"]')?.textContent,
    ).toContain("Shown under the box.");
  });

  it("reports the radio choices", async () => {
    mountField();
    document
      .querySelector<HTMLInputElement>('input[value="file"]')!
      .dispatchEvent(new Event("change"));
    await nextTick();
    expect(kind.value).toBe("file");
    document
      .querySelector<HTMLInputElement>('input[value="text"]')!
      .dispatchEvent(new Event("change"));
    expect(kind.value).toBe("text");
  });
});

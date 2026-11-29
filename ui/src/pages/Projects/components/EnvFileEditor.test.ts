import { createApp, h, nextTick, ref } from "vue";
import { afterEach, describe, expect, it } from "vitest";
import EnvFileEditor from "./EnvFileEditor.vue";

let app: ReturnType<typeof createApp> | null = null;
const content = ref("");

afterEach(() => {
  app?.unmount();
  app = null;
  document.body.replaceChildren();
});

function mount(initial: string, references = true) {
  content.value = initial;
  const host = document.createElement("div");
  document.body.append(host);
  app = createApp({
    render: () =>
      h(EnvFileEditor, {
        modelValue: content.value,
        references,
        environmentName: "prod",
        "onUpdate:modelValue": (next: string) => {
          content.value = next;
        },
      }),
  });
  app.mount(host);
  return nextTick();
}

function input(): HTMLTextAreaElement {
  return document.querySelector('[data-testid="env-editor-input"]')!;
}

async function type(text: string, caret = text.length): Promise<void> {
  const el = input();
  el.focus();
  el.value = text;
  el.setSelectionRange(caret, caret);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  await nextTick();
}

function coloured(): string[] {
  return Array.from(document.querySelectorAll(".text-accent-strong"))
    .map((node) => node.textContent ?? "")
    .filter((text) => text.startsWith("${"));
}

function hints(): string[] {
  return Array.from(
    document.querySelectorAll('[data-testid="env-editor-reference-hints"] p'),
  ).map((node) => node.textContent?.replace(/\s+/g, " ").trim() ?? "");
}

describe("EnvFileEditor with secret references", () => {
  it("colours references to keys in the draft and notes the rest by line", async () => {
    await mount(
      "DB_USER=app\nDB_URL='pgsql://${DB_USER}:${DB_PASSWORD}@db'\nBACKUP=tar ${HOME}\n",
    );
    expect(coloured()).toEqual(["${DB_USER}"]);
    expect(hints()).toEqual([
      "Line 2: no secret named DB_PASSWORD in prod. It is delivered as text until one exists.",
      "Line 3: no secret named HOME in prod. It is delivered as text until one exists.",
    ]);
  });

  it("follows the draft: a key added now is known, one deleted is not", async () => {
    await mount("DB_URL=${DB_PASS}\n");
    expect(hints()).toHaveLength(1);
    await type("DB_PASS=s3cret\nDB_URL=${DB_PASS}\n");
    expect(hints()).toEqual([]);
    expect(coloured()).toEqual(["${DB_PASS}"]);
    await type("DB_URL=${DB_PASS}\n");
    expect(coloured()).toEqual([]);
    expect(hints()).toHaveLength(1);
  });

  it("offers the closest key and rewrites the name", async () => {
    await mount("DB_PASS=x\nDB_URL=${DB_PASSWORD}\n");
    Array.from(document.querySelectorAll("button"))
      .find((button) => button.textContent?.trim() === "Use DB_PASS")!
      .click();
    await nextTick();
    expect(content.value).toBe("DB_PASS=x\nDB_URL=${DB_PASS}\n");
  });

  it("suggests the draft's keys after ${ and inserts the picked one", async () => {
    await mount("");
    await type("DB_USER=app\nDB_PASS=x\nDB_URL=${DB_");
    const options = Array.from(
      document.querySelectorAll('[role="option"]'),
    ).map((option) => option.textContent?.trim());
    // The line's own key isn't offered.
    expect(options).toEqual(["DB_PASS", "DB_USER"]);
    input().dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    await nextTick();
    expect(content.value).toBe("DB_USER=app\nDB_PASS=x\nDB_URL=${DB_PASS}");
  });

  it("does none of this while references are off", async () => {
    await mount("DB_URL=${DB_PASSWORD}\n", false);
    expect(hints()).toEqual([]);
    expect(coloured()).toEqual([]);
    await type("DB_URL=${");
    expect(document.querySelector('[role="option"]')).toBeNull();
  });
});

import { createApp, h, nextTick, ref } from "vue";
import { afterEach, describe, expect, it, vi } from "vitest";
import SecretValueField from "./SecretValueField.vue";

let app: ReturnType<typeof createApp> | null = null;
const value = ref("");

afterEach(() => {
  app?.unmount();
  app = null;
  document.body.innerHTML = "";
  value.value = "";
});

function mount(initial = "", keys = ["DB_USER", "DB_PASS", "DB_URL"]) {
  value.value = initial;
  const host = document.createElement("div");
  document.body.append(host);
  app = createApp({
    render: () =>
      h(SecretValueField, {
        modelValue: value.value,
        keys,
        environmentName: "prod",
        hint: "Sent over HTTPS and stored encrypted.",
        "onUpdate:modelValue": (next: string) => {
          value.value = next;
        },
      }),
  });
  app.mount(host);
  return host;
}

function textarea(): HTMLTextAreaElement {
  return document.querySelector("textarea")!;
}

/** Types `text` as the whole value with the caret at the end. */
async function type(text: string): Promise<void> {
  const el = textarea();
  el.focus();
  el.value = text;
  el.setSelectionRange(text.length, text.length);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true }));
  await nextTick();
}

function key(name: string): KeyboardEvent {
  const event = new KeyboardEvent("keydown", {
    key: name,
    bubbles: true,
    cancelable: true,
  });
  textarea().dispatchEvent(event);
  return event;
}

function options(): string[] {
  return Array.from(document.querySelectorAll('[role="option"]')).map(
    (option) => option.textContent?.trim() ?? "",
  );
}

function references(): string[] {
  return Array.from(
    document.querySelectorAll(
      '[data-testid="secret-value-overlay"] [data-reference]',
    ),
  ).map((span) => span.textContent ?? "");
}

describe("SecretValueField", () => {
  it("is labelled Value and colours the references that resolve", async () => {
    const host = mount(
      "pgsql://${DB_USER}:${DB_PASSWORD}@db ${PORT:-5432} ${HOME}",
    );
    await nextTick();
    expect(host.querySelector("label")?.textContent).toContain("Value");
    expect(textarea().id).toBe(host.querySelector("label")?.htmlFor);
    // A missing key with a fallback still resolves, to the fallback.
    expect(references()).toEqual(["${DB_USER}", "${PORT:-5432}"]);
  });

  it("suggests this environment's keys after ${ and inserts the picked one", async () => {
    mount();
    await type("pgsql://${DB_");
    expect(options()).toEqual(["DB_PASS", "DB_URL", "DB_USER"]);
    // The list floats at the caret, outside the field and the dialog body.
    const list = document.querySelector(
      '[data-testid="reference-suggestions"]',
    )!;
    expect(list.parentElement?.className).toContain("fixed");
    expect(
      document
        .querySelector('[data-testid="secret-value-field"]')
        ?.contains(list),
    ).toBe(false);
    expect(
      document.querySelector('[data-testid="caret-marker"]'),
    ).not.toBeNull();
    expect(textarea().getAttribute("aria-controls")).toBeTruthy();
    expect(document.body.textContent).toContain("Secrets in prod");

    key("ArrowDown");
    await nextTick();
    expect(
      document.querySelector('[role="option"][aria-selected="true"]')
        ?.textContent,
    ).toContain("DB_URL");
    const enter = key("Enter");
    await nextTick();
    expect(enter.defaultPrevented).toBe(true);
    expect(value.value).toBe("pgsql://${DB_URL}");
    await nextTick();
    expect(options()).toEqual([]);
  });

  it("closes the list on Escape without letting the dialog see it", async () => {
    mount();
    const outside = vi.fn();
    document.addEventListener("keydown", outside);
    await type("${");
    expect(options()).toHaveLength(3);
    key("Escape");
    await nextTick();
    expect(options()).toEqual([]);
    expect(outside).not.toHaveBeenCalled();
    // With the list closed, Escape reaches the dialog again.
    key("Escape");
    expect(outside).toHaveBeenCalledTimes(1);
    document.removeEventListener("keydown", outside);
  });

  it("picks a key with a click and keeps a brace that was already there", async () => {
    mount();
    const el = textarea();
    el.focus();
    el.value = "${D}";
    el.setSelectionRange(3, 3);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    await nextTick();
    document
      .querySelector<HTMLElement>('[role="option"]:nth-child(2)')!
      .click();
    await nextTick();
    expect(value.value).toBe("${DB_URL}");
  });

  it("notes a name that matches no secret and offers the closest key", async () => {
    mount();
    await type("pgsql://${DB_USER}:${DB_PASSWORD}@db");
    const hint = document.querySelector('[data-testid="reference-hint"]');
    expect(hint?.textContent?.replace(/\s+/g, " ")).toContain(
      "No secret named DB_PASSWORD in prod. It is delivered as text until one exists.",
    );
    // The usual hint gives way to the note.
    expect(document.body.textContent).not.toContain("stored encrypted");
    Array.from(document.querySelectorAll("button"))
      .find((button) => button.textContent?.trim() === "Use DB_PASS")!
      .click();
    await nextTick();
    expect(value.value).toBe("pgsql://${DB_USER}:${DB_PASS}@db");
    await nextTick();
    expect(document.querySelector('[data-testid="reference-hint"]')).toBeNull();
  });

  it("gives a fallback reference no note, and the hint shows how to write one", async () => {
    mount();
    await type("${PORT:-5432}");
    expect(document.querySelector('[data-testid="reference-hint"]')).toBeNull();
    const text = document.body.textContent?.replace(/\s+/g, " ");
    expect(text).toContain("stored encrypted");
    expect(text).toContain("to use another secret");
    expect(text).toContain(
      "${PORT:-5432} gives 5432 when PORT is missing or empty.",
    );
  });
});

import { createApp, h, nextTick } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ExportSecretsDialog from "./ExportSecretsDialog.vue";

let app: ReturnType<typeof createApp> | null = null;

beforeEach(() => {
  // The dialog hands the file to the browser through an object URL.
  URL.createObjectURL = vi.fn(() => "blob:export");
  URL.revokeObjectURL = vi.fn();
});

afterEach(() => {
  app?.unmount();
  app = null;
  document.body.replaceChildren();
});

function mount(references: boolean) {
  const action = vi.fn(async () => "KEY=value\n");
  const host = document.createElement("div");
  document.body.append(host);
  app = createApp({
    render: () =>
      h(ExportSecretsDialog, {
        open: true,
        environmentName: "prod",
        projectName: "payments",
        action,
        references,
      }),
  });
  app.mount(host);
  return action;
}

async function download(): Promise<void> {
  Array.from(document.querySelectorAll("button"))
    .find((button) => button.textContent?.trim() === "Download .env")!
    .click();
  await nextTick();
  await nextTick();
}

describe("ExportSecretsDialog and secret references", () => {
  it("asks for final values unless Keep references is ticked", async () => {
    const action = mount(true);
    await nextTick();
    expect(document.body.textContent).toContain("Keep references");
    await download();
    expect(action).toHaveBeenLastCalledWith(expect.any(AbortSignal), {
      resolve: true,
    });

    document
      .querySelector<HTMLInputElement>(
        '[data-testid="export-keep-references"] input, input[data-testid="export-keep-references"]',
      )!
      .click();
    await nextTick();
    await download();
    expect(action).toHaveBeenLastCalledWith(expect.any(AbortSignal), {
      resolve: false,
    });
  });

  it("has no choice while references are off", async () => {
    const action = mount(false);
    await nextTick();
    expect(document.body.textContent).not.toContain("Keep references");
    await download();
    expect(action).toHaveBeenLastCalledWith(expect.any(AbortSignal), {
      resolve: false,
    });
  });
});

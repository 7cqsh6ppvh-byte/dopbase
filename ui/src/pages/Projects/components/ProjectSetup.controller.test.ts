import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { useProjectSetupController } from "./ProjectSetup.controller";
import * as environmentsApi from "~/services/environments.api";
import type { Environment } from "~/services";
import { mountController } from "~/tests/mount-controller";

vi.mock("~/services/environments.api");

function environment(name: string): Environment {
  return {
    id: `env_${name}`,
    projectId: "prj_pay",
    projectName: "payment-service",
    name,
    createdAt: "",
    updatedAt: "",
  };
}

const onDone = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(environmentsApi.createEnvironment).mockImplementation(
    async (_project, name) => environment(name),
  );
});

function mount() {
  return mountController(() =>
    useProjectSetupController(ref("payment-service"), onDone),
  ).controller;
}

function row(c: ReturnType<typeof mount>, name: string) {
  return c.rows.value.find((candidate) => candidate.name === name)!;
}

describe("useProjectSetupController", () => {
  it("starts from development, staging and a protected production", () => {
    const c = mount();

    expect(c.rows.value.map((r) => [r.name, r.selected, r.protected])).toEqual([
      ["development", true, false],
      ["staging", true, false],
      ["production", true, true],
    ]);
    expect(c.submitLabel.value).toBe("Create 3 environments");
    expect(c.firstName.value).toBe("development");
  });

  it("counts only the ticked ones, one or many", () => {
    const c = mount();
    row(c, "staging").selected = false;
    expect(c.submitLabel.value).toBe("Create 2 environments");

    row(c, "development").selected = false;
    expect(c.submitLabel.value).toBe("Create 1 environment");
  });

  it("points the run commands at the first ticked row", () => {
    const c = mount();
    row(c, "development").selected = false;
    row(c, "staging").selected = false;

    expect(c.firstName.value).toBe("production");
  });

  it("can't create with nothing ticked", () => {
    const c = mount();
    for (const r of c.rows.value) r.selected = false;

    expect(c.canCreate.value).toBe(false);
  });

  it.each([
    ["a name with capitals and a space", "QA env", /lowercase letters/],
    [
      "a name already on the list",
      "staging",
      /^staging is already on the list\.$/,
    ],
    ["a 64-character name", "a".repeat(64), /63 characters/],
  ])("won't add %s", (_label, name, message) => {
    const c = mount();

    c.editNewName(name);

    expect(c.addRow()).toBe(false);
    expect(c.newNameError.value).toMatch(message);
    expect(c.rows.value).toHaveLength(3);
  });

  it("adds a trimmed name as a ticked row of its own and empties the box", () => {
    const c = mount();

    c.editNewName(" qa ");

    expect(c.addRow()).toBe(true);
    expect(row(c, "qa")).toMatchObject({ selected: true, custom: true });
    expect(c.newName.value).toBe("");
  });

  it("clears the name error once the name changes", () => {
    const c = mount();
    c.editNewName("QA env");
    c.addRow();

    c.editNewName("qa");

    expect(c.newNameError.value).toBeNull();
  });

  it("takes off only the names added with Add another", () => {
    const c = mount();
    c.editNewName("qa");
    c.addRow();

    c.removeRow("qa");
    c.removeRow("staging");

    expect(c.rows.value.map((r) => r.name)).toEqual([
      "development",
      "staging",
      "production",
    ]);
  });

  it("creates the ticked ones in order, protected in the same request, then opens the first", async () => {
    const c = mount();
    row(c, "staging").selected = false;

    await c.create();

    expect(vi.mocked(environmentsApi.createEnvironment).mock.calls).toEqual([
      ["payment-service", "development", false],
      ["payment-service", "production", true],
    ]);
    // No second request that could fail and leave production open.
    expect(environmentsApi.setEnvironmentProtected).not.toHaveBeenCalled();
    expect(onDone).toHaveBeenCalledWith("development");
  });

  it("keeps what worked when one fails, and retries only the rest", async () => {
    vi.mocked(environmentsApi.createEnvironment).mockImplementation(
      async (_project, name) => {
        if (name === "staging") throw new Error("Too many environments.");
        return environment(name);
      },
    );
    const c = mount();

    await c.create();

    expect(row(c, "development").status).toBe("created");
    expect(row(c, "staging")).toMatchObject({
      status: "failed",
      error: "Too many environments.",
    });
    // It stops at the failure, so production is still to do.
    expect(row(c, "production").status).toBe("idle");
    expect(onDone).not.toHaveBeenCalled();
    expect(c.submitLabel.value).toBe("Create 2 environments");

    vi.mocked(environmentsApi.createEnvironment).mockClear();
    row(c, "staging").selected = false;
    await c.create();

    expect(vi.mocked(environmentsApi.createEnvironment).mock.calls).toEqual([
      ["payment-service", "production", true],
    ]);
    expect(onDone).toHaveBeenCalledWith("development");
  });

  it("opens what was created without retrying", async () => {
    vi.mocked(environmentsApi.createEnvironment).mockImplementation(
      async (_project, name) => {
        if (name === "staging") throw new Error("Nope.");
        return environment(name);
      },
    );
    const c = mount();
    await c.create();

    await c.openCreated();

    expect(onDone).toHaveBeenCalledWith("development");
  });

  it("asks for a name before adding a row", () => {
    const c = mount();

    c.editNewName("   ");

    expect(c.addRow()).toBe(false);
    expect(c.newNameError.value).toBe("Type a name first.");
    expect(c.rows.value).toHaveLength(3);
  });

  it("names no count when nothing is ticked", () => {
    const c = mount();

    for (const r of c.rows.value) r.selected = false;

    expect(c.submitLabel.value).toBe("Create environments");
  });

  it("creates nothing past a first failure and opens nothing", async () => {
    vi.mocked(environmentsApi.createEnvironment).mockRejectedValue(
      new Error("Down."),
    );
    const c = mount();

    await c.create();
    await c.openCreated();

    expect(environmentsApi.createEnvironment).toHaveBeenCalledTimes(1);
    expect(row(c, "development").status).toBe("failed");
    expect(c.created.value).toEqual([]);
    expect(c.stopped.value).toBe(false);
    expect(onDone).not.toHaveBeenCalled();
  });
});

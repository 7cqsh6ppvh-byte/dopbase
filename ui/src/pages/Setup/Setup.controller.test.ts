import { beforeEach, describe, expect, it, vi } from "vitest";
import { freshPinia } from "~/tests/pinia";
import { MIN_PASSWORD_LENGTH, useSetupController } from "./Setup.controller";
import { MAX_PASSWORD_LENGTH } from "~/utils/validation";
import * as bootstrapApi from "~/services/bootstrap.api";
import * as backupsApi from "~/services/backups.api";
import { ApiError } from "~/services/http.client";

const routerPush = vi.hoisted(() => vi.fn());
const routerReplace = vi.hoisted(() => vi.fn());
const routeQuery = vi.hoisted(() => ({}) as Record<string, unknown>);

vi.mock("vue-router", () => ({
  useRouter: () => ({ push: routerPush, replace: routerReplace }),
  useRoute: () => ({ query: routeQuery }),
}));

vi.mock("~/services/bootstrap.api");
vi.mock("~/services/auth.api");
vi.mock("~/services/backups.api", () => ({
  downloadMasterKeyBlob: vi.fn(),
}));
vi.mock("~/utils/clipboard", () => ({
  copyText: vi.fn().mockResolvedValue(true),
}));

const VALID = {
  setupToken: "dbs_setup",
  email: "a@b.c",
  password: "longenoughpw1",
  confirmPassword: "longenoughpw1",
};

function fill(c: ReturnType<typeof useSetupController>): void {
  c.setupToken.value = VALID.setupToken;
  c.email.value = VALID.email;
  c.password.value = VALID.password;
  c.confirmPassword.value = VALID.confirmPassword;
}

beforeEach(() => {
  freshPinia();
  routerPush.mockReset();
  routerReplace.mockReset();
  vi.mocked(bootstrapApi.bootstrapAdmin).mockReset();
  for (const key of Object.keys(routeQuery)) delete routeQuery[key];
});

describe("useSetupController", () => {
  it("pre-fills the setup token from the ?token= query and strips it from the URL", () => {
    routeQuery.token = "setup_first-run-token";
    routeQuery.other = "kept";
    const c = useSetupController();
    expect(c.setupToken.value).toBe("setup_first-run-token");
    expect(c.tokenFromLink).toBe(true);
    expect(routerReplace).toHaveBeenCalledTimes(1);
    expect(routerReplace).toHaveBeenCalledWith({ query: { other: "kept" } });
  });

  it("ignores a missing or non-string token query param", () => {
    routeQuery.token = ["setup_array"];
    const c = useSetupController();
    expect(c.setupToken.value).toBe("");
    expect(c.tokenFromLink).toBe(false);
    expect(routerReplace).not.toHaveBeenCalled();
  });
  it("prefills email and token, removing both in one replacement", () => {
    routeQuery.token = "setup_first-run-token";
    routeQuery.email = "  ops+cloud@dopbase.com  ";
    routeQuery.other = "kept";
    const c = useSetupController();
    expect(c.setupToken.value).toBe("setup_first-run-token");
    expect(c.email.value).toBe("ops+cloud@dopbase.com");
    expect(routerReplace).toHaveBeenCalledTimes(1);
    expect(routerReplace).toHaveBeenCalledWith({ query: { other: "kept" } });
    expect(bootstrapApi.bootstrapAdmin).not.toHaveBeenCalled();
  });

  it.each([undefined, null, "", "  ", ["one@dopbase.com", "two@dopbase.com"]])(
    "ignores an absent, blank or repeated email: %s",
    (value) => {
      routeQuery.email = value;
      const c = useSetupController();
      expect(c.email.value).toBe("");
      expect(routerReplace).not.toHaveBeenCalled();
    },
  );

  it("validates a prefilled email and lets the operator edit it", async () => {
    routeQuery.email = "invalid";
    const c = useSetupController();
    c.setupToken.value = VALID.setupToken;
    c.password.value = VALID.password;
    c.confirmPassword.value = VALID.confirmPassword;
    await c.submit();
    expect(c.fieldErrors.value.email).toBe("Enter a valid email address.");
    expect(bootstrapApi.bootstrapAdmin).not.toHaveBeenCalled();
    vi.mocked(bootstrapApi.bootstrapAdmin).mockResolvedValueOnce({
      adminId: "usr_1",
      email: "edited@dopbase.com",
      csrfToken: "csrf_1",
    });
    c.email.value = "edited@dopbase.com";
    await c.submit();
    expect(bootstrapApi.bootstrapAdmin).toHaveBeenCalledWith({
      setupToken: VALID.setupToken,
      email: "edited@dopbase.com",
      password: VALID.password,
    });
  });

  it("blocks empty submissions with field errors", async () => {
    const c = useSetupController();
    await c.submit();
    expect(c.fieldErrors.value.setupToken).toBeTruthy();
    expect(c.fieldErrors.value.email).toBeTruthy();
    expect(c.fieldErrors.value.password).toBeTruthy();
    expect(bootstrapApi.bootstrapAdmin).not.toHaveBeenCalled();
  });

  it(`requires at least ${MIN_PASSWORD_LENGTH} characters`, async () => {
    const c = useSetupController();
    fill(c);
    c.password.value = "short";
    c.confirmPassword.value = "short";
    await c.submit();
    expect(c.fieldErrors.value.password).toContain("at least");
  });

  it("requires matching password confirmation", async () => {
    const c = useSetupController();
    fill(c);
    c.confirmPassword.value = "different-password";
    await c.submit();
    expect(c.fieldErrors.value.confirmPassword).toBe("Passwords do not match.");
    expect(c.passwordsMatch.value).toBe(false);
  });

  it("claims the server, then asks for the recovery kit before the console", async () => {
    vi.mocked(bootstrapApi.bootstrapAdmin).mockResolvedValueOnce({
      adminId: "usr_1",
      email: "a@b.c",
      csrfToken: "csrf_1",
    });
    vi.mocked(backupsApi.downloadMasterKeyBlob).mockResolvedValueOnce(
      new Blob([new Uint8Array(32).fill(0xab)]),
    );
    const c = useSetupController();
    fill(c);
    c.email.value = "  A@B.C  ";
    await c.submit();
    expect(bootstrapApi.bootstrapAdmin).toHaveBeenCalledWith({
      setupToken: "dbs_setup",
      email: "a@b.c",
      password: VALID.password,
    });
    expect(routerPush).not.toHaveBeenCalled();
    expect(c.step.value).toBe("recovery");
    await new Promise((resolve) => setTimeout(resolve));
    expect(c.masterKey.value).toBe("ab".repeat(32));
    expect(c.shownKey.value).toMatch(/^[•-]+$/);
    c.keyRevealed.value = true;
    expect(c.shownKey.value.startsWith("abababab-")).toBe(true);
  });

  it("keeps Continue off until the kit is stored", async () => {
    vi.mocked(bootstrapApi.bootstrapAdmin).mockResolvedValueOnce({
      adminId: "usr_1",
      email: "a@b.c",
      csrfToken: "csrf_1",
    });
    vi.mocked(backupsApi.downloadMasterKeyBlob).mockResolvedValueOnce(
      new Blob([new Uint8Array(32)]),
    );
    const c = useSetupController();
    fill(c);
    await c.submit();
    await new Promise((resolve) => setTimeout(resolve));
    expect(c.canContinue.value).toBe(false);
    c.kitStored.value = true;
    expect(c.canContinue.value).toBe(true);
    await c.finish();
    expect(routerPush).toHaveBeenCalledWith({ name: "projects" });
  });

  it("downloads the kit as a text file and copies the key", async () => {
    vi.mocked(bootstrapApi.bootstrapAdmin).mockResolvedValueOnce({
      adminId: "usr_1",
      email: "a@b.c",
      csrfToken: "csrf_1",
    });
    vi.mocked(backupsApi.downloadMasterKeyBlob).mockResolvedValueOnce(
      new Blob([new Uint8Array(32).fill(1)]),
    );
    const createUrl = vi.fn(() => "blob:kit");
    const revokeUrl = vi.fn();
    Object.assign(URL, {
      createObjectURL: createUrl,
      revokeObjectURL: revokeUrl,
    });
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => undefined);
    const c = useSetupController();
    fill(c);
    await c.submit();
    await new Promise((resolve) => setTimeout(resolve));
    c.downloadKit();
    expect(click).toHaveBeenCalledOnce();
    expect(createUrl).toHaveBeenCalledOnce();
    expect(revokeUrl).toHaveBeenCalledWith("blob:kit");
    expect(c.kitDownloaded.value).toBe(true);
    await c.copyKey();
    expect(c.keyCopied.value).toBe(true);
    click.mockRestore();
  });

  it("offers a retry, and a way past, when the key can't be read", async () => {
    vi.mocked(bootstrapApi.bootstrapAdmin).mockResolvedValueOnce({
      adminId: "usr_1",
      email: "a@b.c",
      csrfToken: "csrf_1",
    });
    vi.mocked(backupsApi.downloadMasterKeyBlob)
      .mockRejectedValueOnce(new Error(""))
      .mockResolvedValueOnce(new Blob([new Uint8Array(32)]));
    const c = useSetupController();
    fill(c);
    await c.submit();
    await new Promise((resolve) => setTimeout(resolve));
    expect(c.keyError.value).toBe(
      "Could not read the master key from the server.",
    );
    expect(c.canContinue.value).toBe(false);
    await c.loadRecoveryKey();
    expect(c.keyError.value).toBeNull();
    expect(c.masterKey.value).toHaveLength(64);
  });

  it("maps SETUP_TOKEN_INVALID to the token field", async () => {
    vi.mocked(bootstrapApi.bootstrapAdmin).mockRejectedValueOnce(
      new ApiError(401, { SETUP_TOKEN_INVALID: "bad token" }),
    );
    const c = useSetupController();
    fill(c);
    await c.submit();
    expect(c.fieldErrors.value.setupToken).toBeTruthy();
    expect(c.formError.value).toBeNull();
  });

  it("maps conflicts to an already-set-up message", async () => {
    vi.mocked(bootstrapApi.bootstrapAdmin).mockRejectedValueOnce(
      new ApiError(409, { BOOTSTRAP_ALREADY_CLOSED: "done" }),
    );
    const c = useSetupController();
    fill(c);
    await c.submit();
    expect(c.formError.value).toContain("already been set up");
  });

  it.each([
    [
      new ApiError(422, { EMAIL_INVALID: "bad" }),
      "email",
      "Enter a valid email",
    ],
    [new ApiError(429, { RATE_LIMITED: "slow" }), "form", "Too many attempts"],
    [new Error("offline"), "form", "Setup failed. Check the token"],
  ])("explains a failed setup: %s", async (error, where, text) => {
    vi.mocked(bootstrapApi.bootstrapAdmin).mockRejectedValueOnce(error);
    const c = useSetupController();
    fill(c);
    await c.submit();
    const shown =
      where === "email" ? c.fieldErrors.value.email : c.formError.value;
    expect(shown).toContain(text);
  });

  it("refuses a password longer than the server allows", async () => {
    const c = useSetupController();
    fill(c);
    c.password.value = "x".repeat(MAX_PASSWORD_LENGTH + 1);
    c.confirmPassword.value = c.password.value;
    await c.submit();
    expect(c.fieldErrors.value.password).toContain(
      `at most ${MAX_PASSWORD_LENGTH}`,
    );
  });

  it("names how strong the password is", () => {
    const c = useSetupController();
    expect(c.strength.value).toBe("empty");
    c.password.value = "correct-horse-battery-staple-42";
    expect(c.strengthLabel.value).not.toBe("");
  });

  it("does nothing on copy or download before the key is read", async () => {
    const c = useSetupController();
    await c.copyKey();
    c.downloadKit();
    expect(c.keyCopied.value).toBe(false);
    expect(c.kitDownloaded.value).toBe(false);
  });

  describe("restore mode", () => {
    beforeEach(() => {
      vi.mocked(bootstrapApi.bootstrapRestore).mockReset();
    });

    function chooseBackup(c: ReturnType<typeof useSetupController>): File {
      const file = new File(["dummy"], "backup.dop");
      c.onFileSelected(file);
      c.setupToken.value = "dbs_test-token";
      return file;
    }

    it("clears the chosen backup when the picker is emptied", () => {
      const c = useSetupController();
      chooseBackup(c);
      c.onFileSelected(null);
      expect(c.selectedFile.value).toBeNull();
    });

    it("asks for the setup token before restoring", async () => {
      const c = useSetupController();
      chooseBackup(c);
      c.setupToken.value = " ";
      await c.submitRestore();
      expect(c.restoreError.value).toContain("setup token");
      expect(bootstrapApi.bootstrapRestore).not.toHaveBeenCalled();
    });

    it("drops a typed key once a key file is chosen", () => {
      const c = useSetupController();
      c.masterKeyHex.value = "ab".repeat(32);
      c.onMasterKeyFileSelected(new File(["k"], "master.key"));
      expect(c.masterKeyHex.value).toBe("");
      c.onMasterKeyFileSelected(null);
      expect(c.masterKeyFile.value).toBeNull();
    });

    it("restores with a typed hex key and says when the backup was upgraded", async () => {
      vi.mocked(bootstrapApi.bootstrapRestore).mockResolvedValueOnce({
        message: "Backup restored successfully.",
        restored: true,
        key: "backup.dop",
        size: 1024,
        upgrade: {} as never,
      });
      vi.mocked(bootstrapApi.fetchBootstrapStatus).mockResolvedValueOnce({
        state: "ready",
      });
      const c = useSetupController();
      const file = chooseBackup(c);
      c.masterKeyHex.value = ` ${"ab".repeat(32)} `;
      await c.submitRestore();

      expect(bootstrapApi.bootstrapRestore).toHaveBeenCalledWith(
        file,
        "dbs_test-token",
        "ab".repeat(32),
      );
      expect(routerPush).toHaveBeenCalledWith({
        name: "login",
        query: { notice: "backup-upgraded" },
      });
    });

    it.each([
      [
        new ApiError(400, { INVALID_MASTER_KEY: "bad" }),
        "master key is invalid",
      ],
      [new ApiError(409, { BOOTSTRAP_CLOSED: "done" }), "already been set up"],
      [new ApiError(429, { RATE_LIMITED: "slow" }), "Too many attempts"],
      [new ApiError(500, { INTERNAL: "Disk full." }), "Disk full."],
      [new Error("offline"), "unexpected error"],
    ])("explains a failed restore: %s", async (error, text) => {
      vi.mocked(bootstrapApi.bootstrapRestore).mockRejectedValueOnce(error);
      const c = useSetupController();
      chooseBackup(c);
      await c.submitRestore();
      expect(c.restoreError.value).toContain(text);
      expect(c.restoring.value).toBe(false);
    });

    it("validates file extension on selection", () => {
      const c = useSetupController();
      const invalidFile = new File(["dummy"], "backup.zip", {
        type: "application/zip",
      });
      c.onFileSelected(invalidFile);
      expect(c.selectedFile.value).toBeNull();
      expect(c.restoreError.value).toContain(".dop");

      const validFile = new File(["dummy"], "backup.dop", {
        type: "application/octet-stream",
      });
      c.onFileSelected(validFile);
      expect(c.selectedFile.value?.name).toBe("backup.dop");
      expect(c.restoreError.value).toBeNull();
    });

    it("requires a file before submitting restore", async () => {
      const c = useSetupController();
      await c.submitRestore();
      expect(c.restoreError.value).toContain("select a .dop");
      expect(bootstrapApi.bootstrapRestore).not.toHaveBeenCalled();
    });

    it.each([
      { label: "without a master key file", withKey: false },
      { label: "with a master key file", withKey: true },
    ])(
      "restores a backup $label and routes to login with a notice",
      async ({ withKey }) => {
        vi.mocked(bootstrapApi.bootstrapRestore).mockResolvedValueOnce({
          message: "Backup restored successfully.",
          restored: true,
          key: "backup.dop",
          size: 1024,
        });
        vi.mocked(bootstrapApi.fetchBootstrapStatus).mockResolvedValueOnce({
          state: "ready",
        });

        const c = useSetupController();
        const file = new File(["dummy"], "backup.dop", {
          type: "application/octet-stream",
        });
        const keyFile = new File(["keydata"], "master.key", {
          type: "application/octet-stream",
        });
        c.onFileSelected(file);
        c.setupToken.value = "dbs_test-token";
        if (withKey) c.onMasterKeyFileSelected(keyFile);

        await c.submitRestore();

        expect(bootstrapApi.bootstrapRestore).toHaveBeenCalledWith(
          file,
          "dbs_test-token",
          ...(withKey ? [keyFile] : []),
        );
        expect(routerPush).toHaveBeenCalledWith({
          name: "login",
          query: { notice: "backup-restored" },
        });
      },
    );

    it("handles decryption failure with clear message", async () => {
      vi.mocked(bootstrapApi.bootstrapRestore).mockRejectedValueOnce(
        new ApiError(400, { BACKUP_DECRYPT_FAILED: "decryption failed" }),
      );

      const c = useSetupController();
      const file = new File(["dummy"], "backup.dop", {
        type: "application/octet-stream",
      });
      c.onFileSelected(file);
      c.setupToken.value = "dbs_test-token";
      await c.submitRestore();

      expect(c.restoreError.value).toContain("master key");
    });
  });
});

<script setup lang="ts">
import { computed, nextTick, ref, toRef, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useSecretsPanelController } from "./SecretsPanel.controller";
import {
  COPY_BLOCKED,
  useSecretKeySelection,
} from "./SecretKeySelection.controller";
import { useImportSecretsDialogController } from "./ImportSecretsDialog.controller";
import EnvFileEditor from "./EnvFileEditor.vue";
import FirstRunChecklist from "./FirstRunChecklist.vue";
import EmptyEnvironmentStart from "./EmptyEnvironmentStart.vue";
import CopySecretsDialog from "./CopySecretsDialog.vue";
import {
  useEmptyEnvironmentController,
  type CopySource,
} from "./EmptyEnvironment.controller";
import ImportSecretsDialog from "./ImportSecretsDialog.vue";
import ExportSecretsDialog from "./ExportSecretsDialog.vue";
import SecretHistoryDialog from "./SecretHistoryDialog.vue";
import SecretFileField from "./SecretFileField.vue";
import SecretValueCell from "./SecretValueCell.vue";
import {
  DbAlert,
  DbBadge,
  DbButton,
  DbCheckbox,
  DbConfirmDialog,
  DbExpand,
  DbInput,
  DbMenu,
  DbMenuItem,
  DbModal,
  DbSearchField,
  DbSegment,
  DbSkeleton,
} from "~/components/ui";
import {
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  EyeIcon,
  EyeOffIcon,
  HistoryIcon,
  KeyIcon,
  LockIcon,
  PencilIcon,
  PlusIcon,
  ShieldIcon,
  TrashIcon,
  UploadIcon,
} from "~/assets/icons";
import { formatAge, formatDateTime, formatList } from "~/utils/format";
import {
  suggestKey,
  type SecretFileDraft,
  type SecretValueKind,
} from "~/utils/file-secret";
import { NARROW_SCREEN, useMediaQuery } from "~/composable";
import { reaches } from "~/services/access.api";
import { useAuthStore } from "~/stores/auth.store";
import type { Level } from "~/services/access.api";
import { ApiError } from "~/services/http.client";
import { isValidSecretKey } from "~/utils/validation";
import type { SecretMetadata } from "~/services";

/**
 * SecretsPanel — the secrets table for one environment.
 *
 * Metadata only: values are fetched exclusively via the reveal flow with
 * its 30-second auto-hide, or submitted through the create/edit dialog and
 * immediately discarded. Values are never rendered in listings. A revealed
 * value shows inside its own Value cell, where its dots were.
 *
 * A secret stored from a file shows a chip with its filename. Each row has
 * one menu, and its items depend on what the secret holds: a binary file
 * can be downloaded and copied as base64, never revealed.
 *
 * The Editor view is the exception: it is a reauth-gated, in-memory
 * editing buffer (see the controller) wiped on close, environment change,
 * and unmount.
 */
const props = defineProps<{
  environmentId: string;
  environmentName: string;
  projectName: string;
  /** Every environment in the project, for the first-run checklist. */
  environmentNames: string[];
  /** Your level here. Without one, every action shows. */
  level?: Level;
  /** Whether you can open the project's Access tab. */
  canOpenAccess?: boolean;
}>();

// The server checks every action; this only hides what would be refused.
const canRead = computed(() => !props.level || reaches(props.level, "read"));
const canWrite = computed(() => !props.level || reaches(props.level, "write"));

const environmentIdRef = computed(() => props.environmentId);
const controller = useSecretsPanelController(environmentIdRef);
// Files dropped on the first-run checklist go through the same parsing and
// review page as the Import dialog.
const dropImport = useImportSecretsDialogController(
  environmentIdRef,
  toRef(props, "environmentName"),
  ref(false),
);
const route = useRoute();
const router = useRouter();
// Returning from the full-page import sets an `imported` timestamp in the
// query. Refetch so the table reflects what was just applied.
watch(
  () => route.query.imported,
  () => {
    if (route.name === "environment") void controller.reload();
  },
);
// Destructure so refs auto-unwrap in the template.
const {
  secrets,
  filter,
  visibleSecrets,
  copiedKey,
  loading,
  loadError,
  actionError,
  revealedKey,
  revealedValue,
  revealedFile,
  revealCountdown,
  showReferences,
  revealedResolved,
  hideRevealed,
  reveal,
  editorHiddenFiles,
  editorContent,
  editorLoading,
  editorLoadError,
  editorAwaitingReauth,
  editorSaving,
  editorError,
  editorDiff,
  editorIssues,
  editorDirty,
  editorCanSave,
  openEditor,
  closeEditor,
  saveDraft,
  applyDraft,
  discardDraft,
  backToEditing,
} = controller;

// Picking rows and copying key names. Names are on screen already, so
// copying them reads no value.
const {
  selectedKeys,
  allVisibleSelected,
  someVisibleSelected,
  isSelected,
  setSelected,
  toggleAllVisible,
  clearSelection,
  copiedCount,
  copiedName,
  copySelectedNames,
  copyKeyName,
} = useSecretKeySelection({
  visible: visibleSecrets,
  scope: environmentIdRef,
  onCopyError: (message) => {
    actionError.value = message;
  },
});

/**
 * A key split after each underscore, so a long name wraps at a word
 * boundary instead of mid-word. `<wbr>` adds no characters, so selecting
 * the text still copies the key as it is.
 */
function keyParts(key: string): string[] {
  return key.split(/(?<=_)/);
}

/**
 * The key whose full name is showing. A name too long for its cell is cut
 * with "…" until it's clicked, like a value behind its dots. One thing
 * opens at a time: showing a name hides a revealed value, and revealing a
 * value folds the name back.
 */
const expandedKey = ref<string | null>(null);
/** The table, to measure which names don't fit. */
const tableRef = ref<HTMLElement | null>(null);
/** Keys whose name is cut off. Only these can be clicked open. */
const cutKeys = ref<ReadonlySet<string>>(new Set());

function measureKeys(): void {
  const table = tableRef.value;
  if (!table) return;
  const next = new Set<string>();
  for (const name of table.querySelectorAll<HTMLElement>("[data-key-name]")) {
    const key = name.dataset.keyName ?? "";
    // An open name wraps to fit, so it stays a toggle to fold it back.
    if (key === expandedKey.value || name.scrollWidth > name.clientWidth) {
      next.add(key);
    }
  }
  cutKeys.value = next;
}

/** Whether a key's name is cut off or open, so a click can toggle it. */
function canExpand(key: string): boolean {
  return expandedKey.value === key || cutKeys.value.has(key);
}

function toggleKey(key: string): void {
  if (expandedKey.value === key) {
    expandedKey.value = null;
    return;
  }
  if (!canExpand(key)) return;
  if (revealedKey.value !== null) hideRevealed();
  expandedKey.value = key;
}

watch(revealedKey, (key) => {
  if (key !== null) expandedKey.value = null;
});
watch(environmentIdRef, () => {
  expandedKey.value = null;
});
// Measure again whenever the rows or the open name change.
watch(
  [visibleSecrets, expandedKey],
  ([rows]) => {
    const open = expandedKey.value;
    if (open !== null && !rows?.some((secret) => secret.key === open)) {
      expandedKey.value = null;
    }
    void nextTick(measureKeys);
  },
  { flush: "post" },
);
// The cell width changes with the window, so a name may start or stop fitting.
watch(tableRef, (table, _old, onCleanup) => {
  if (!table) return;
  measureKeys();
  if (typeof ResizeObserver === "undefined") return;
  const observer = new ResizeObserver(() => measureKeys());
  observer.observe(table);
  onCleanup(() => observer.disconnect());
});

// A copy that works clears the note about an earlier one the browser blocked.
watch([copiedCount, copiedName], ([count, name]) => {
  if ((count !== null || name !== null) && actionError.value === COPY_BLOCKED) {
    actionError.value = null;
  }
});

type FormState =
  | {
      mode: "create";
      key: string;
      /** Whether the typed value or the file is saved. */
      kind: SecretValueKind;
      value: string;
      useEmptyValue: boolean;
      valueDraft: string;
      /** Remove spaces and line breaks around a typed value on save. */
      trimSpaces: boolean;
      file: SecretFileDraft | null;
      error: string | null;
    }
  | {
      mode: "edit";
      secret: SecretMetadata;
      kind: SecretValueKind;
      value: string;
      useEmptyValue: boolean;
      valueDraft: string;
      trimSpaces: boolean;
      file: SecretFileDraft | null;
      error: string | null;
    }
  | null;

type PanelView = "table" | "editor";

/** The key whose version history is open, if any. */
const historyKey = ref<string | null>(null);

function openHistory(key: string): void {
  form.value = null;
  historyKey.value = key;
}

function onRolledBack(): void {
  hideRevealed();
  void controller.reload();
}

const view = ref<PanelView>("table");

// Below 640px the Value column is hidden, so a file chip or a revealed
// value sits under its key.
const narrow = useMediaQuery(NARROW_SCREEN);

/** The row whose full Updated date is showing after a click or tap. */
const dateTipKey = ref<string | null>(null);

function toggleDateTip(key: string): void {
  dateTipKey.value = dateTipKey.value === key ? null : key;
}

/** Whether a row has something to show under its key on a narrow screen. */
function showsUnderKey(secret: SecretMetadata): boolean {
  return (
    secret.file !== undefined ||
    revealedKey.value === secret.key ||
    copiedKey.value === secret.key
  );
}

const auth = useAuthStore();

/** Editor needs write access and the server's `secret_editor` feature. */
const editorAvailable = computed(() => canWrite.value && auth.secretEditor);

const viewOptions = computed(() =>
  editorAvailable.value
    ? [
        { value: "table", label: "Table" },
        { value: "editor", label: "Editor" },
      ]
    : [{ value: "table", label: "Table" }],
);

/**
 * An empty environment walks writers through their first secrets: the
 * first-run checklist in a new project, or the start panel when another
 * environment already has secrets to copy.
 */
const showChecklist = computed(
  () =>
    view.value === "table" &&
    canWrite.value &&
    secrets.value !== null &&
    secrets.value.length === 0 &&
    !loading.value,
);
const { sources: copySources, view: emptyView } = useEmptyEnvironmentController(
  environmentIdRef,
  toRef(props, "projectName"),
  showChecklist,
);

/** The source and choice the Copy dialog opened with. */
const copyRequest = ref<{ source: CopySource; values: boolean } | null>(null);

function onCopied(): void {
  copyRequest.value = null;
  void controller.reload();
}

function openProjectAccess(): void {
  void router.push({
    name: "project-access",
    params: { projectRef: props.projectName },
  });
}

/** Pending view switch while an unsaved-editor discard is confirmed. */
const discardTarget = ref<PanelView | null>(null);

// The controller wipes the editor buffer when the environment changes, so
// the Editor view would have nothing to show. Every environment opens in
// Table.
watch(environmentIdRef, () => {
  view.value = "table";
  discardTarget.value = null;
});

function switchView(next: PanelView): void {
  if (next === view.value) return;
  if (next === "editor" && !editorAvailable.value) return;
  if (view.value === "editor" && editorDirty.value) {
    discardTarget.value = next;
    return;
  }
  commitSwitch(next);
}

function commitSwitch(next: PanelView): void {
  view.value = next;
  if (next === "editor") void openEditor();
  else closeEditor();
}

function confirmDiscardSwitch(): void {
  const next = discardTarget.value;
  discardTarget.value = null;
  if (next !== null) commitSwitch(next);
}

const diffGroups = computed(() => {
  const diff = editorDiff.value;
  if (!diff) return [];
  return [
    { label: "Added", keys: diff.addedKeys },
    { label: "Updated", keys: diff.updatedKeys },
    { label: "Unchanged", keys: diff.unchangedKeys },
    { label: "Deleted", keys: diff.deletedKeys },
  ].filter((group) => group.keys.length > 0);
});

/* Editor-diff styling: each group reads like a diff hunk. */
const diffGroupClasses: Record<string, string> = {
  Added: "border-ok/30 bg-ok/10",
  Updated: "border-warn/30 bg-warn/10",
  Deleted: "border-crit/30 bg-crit/10",
  Unchanged: "border-line-soft bg-canvas",
};
const diffGroupLabelClasses: Record<string, string> = {
  Added: "text-ok",
  Updated: "text-warn",
  Deleted: "text-crit",
  Unchanged: "text-ink-faint",
};

const form = ref<FormState>(null);
const saving = ref(false);
const deleteTarget = ref<SecretMetadata | null>(null);
const deleteLoading = ref(false);
const deleteError = ref<string | null>(null);
const showImport = ref(false);
const showExport = ref(false);

function openCreate(): void {
  form.value = {
    mode: "create",
    key: "",
    kind: "text",
    value: "",
    useEmptyValue: false,
    valueDraft: "",
    trimSpaces: true,
    file: null,
    error: null,
  };
}

function openEdit(secret: SecretMetadata): void {
  hideRevealed();
  form.value = {
    mode: "edit",
    secret,
    // A file secret most likely gets a new file.
    kind: secret.file ? "file" : "text",
    value: "",
    useEmptyValue: false,
    valueDraft: "",
    trimSpaces: true,
    file: null,
    error: null,
  };
}

/** How many file secret names the Editor view spells out before counting. */
const NAMED_HIDDEN_FILES = 3;

/** Which file secrets the Editor view leaves out, or null when there are none. */
const hiddenFilesNote = computed(() => {
  const keys = editorHiddenFiles.value;
  if (keys.length === 0) return null;
  if (keys.length === 1)
    return `${keys[0]} is left out and stays as it is when you save.`;
  const named =
    keys.length > NAMED_HIDDEN_FILES
      ? [
          ...keys.slice(0, NAMED_HIDDEN_FILES),
          `${keys.length - NAMED_HIDDEN_FILES} more`,
        ]
      : keys;
  return `${formatList(named)} are left out and stay as they are when you save.`;
});

/** Text secrets a `${KEY}` reference can name, while references are on. */
const referenceKeys = computed<string[] | null>(() => {
  if (!auth.secretReferences) return null;
  return (secrets.value ?? [])
    .filter((secret) => !secret.file)
    .map((secret) => secret.key);
});
const referenceKeySet = computed(() =>
  referenceKeys.value ? new Set(referenceKeys.value) : null,
);
/** What the open form may name: every text secret but its own key. */
const formReferenceKeys = computed<string[] | null>(() => {
  const keys = referenceKeys.value;
  const current = form.value;
  if (!keys || !current) return null;
  const own = current.mode === "edit" ? current.secret.key : current.key.trim();
  return keys.filter((key) => key !== own);
});

/** The secret a new one would overwrite, when its key is already taken. */
const existingSecret = computed(() => {
  const current = form.value;
  if (!current || current.mode !== "create") return null;
  const key = current.key.trim();
  return secrets.value?.find((secret) => secret.key === key) ?? null;
});

/** A typed or empty value over a file secret turns it back into a plain value. */
const typedOverFile = computed(() => {
  const current = form.value;
  return (
    current !== null &&
    current.mode === "edit" &&
    current.secret.file !== undefined &&
    current.kind === "text" &&
    (current.value !== "" || current.useEmptyValue)
  );
});

function onFormValue(value: string): void {
  if (!form.value) return;
  form.value.value = value;
  form.value.error = null;
}

function onFormKind(kind: SecretValueKind): void {
  const current = form.value;
  if (!current) return;
  // A file is a value, so "Use empty value" goes back to what was typed.
  if (kind === "file") setUseEmptyValue(false);
  current.kind = kind;
  current.error = null;
}

function onFormFile(file: SecretFileDraft | null): void {
  const current = form.value;
  if (!current) return;
  current.file = file;
  current.error = null;
  if (!file || current.mode !== "create") return;
  if (current.key.trim() === "") current.key = suggestKey(file.name);
}

function closeForm(): void {
  if (!saving.value) form.value = null;
}

function setUseEmptyValue(enabled: boolean): void {
  const current = form.value;
  if (!current) return;
  if (enabled === current.useEmptyValue) return;
  if (enabled) {
    current.valueDraft = current.value;
    current.value = "";
  } else {
    current.value = current.valueDraft;
    current.valueDraft = "";
  }
  current.useEmptyValue = enabled;
  current.error = null;
}

async function submitForm(): Promise<void> {
  if (!form.value) return;
  if (
    form.value.mode === "create" &&
    !isValidSecretKey(form.value.key.trim())
  ) {
    form.value.error =
      "Use 1 to 128 characters. Use letters, numbers, and '_', and start with a letter or '_'.";
    return;
  }
  if (form.value.kind === "file" && form.value.file === null) {
    form.value.error = "Choose a file to upload.";
    return;
  }
  const value = form.value.trimSpaces
    ? form.value.value.trim()
    : form.value.value;
  if (
    form.value.kind === "text" &&
    !form.value.useEmptyValue &&
    value.length === 0
  ) {
    form.value.error = "Enter a value or select Use empty value.";
    return;
  }
  saving.value = true;
  try {
    const key =
      form.value.mode === "create"
        ? form.value.key.trim()
        : form.value.secret.key;
    const file = form.value.kind === "file" ? form.value.file : null;
    if (file)
      await controller.setSecret(key, file.value, {
        name: file.name,
        encoding: file.encoding,
      });
    else await controller.setSecret(key, value);
    form.value = null;
  } catch (cause) {
    if (form.value) {
      form.value.error =
        cause instanceof ApiError && cause.hasCode("REQUEST_INVALID")
          ? "Keys may use letters, numbers, and '_', and cannot start with a number."
          : cause instanceof ApiError && cause.hasCode("SECRET_FILE_INVALID")
            ? "The server couldn't store that file. Choose it again and retry."
            : cause instanceof ApiError &&
                cause.hasCode("SECRET_VALUE_TOO_LARGE")
              ? "That is too large. A secret can hold up to 64 KB."
              : "The secret could not be saved.";
    }
  } finally {
    saving.value = false;
  }
}

async function confirmDelete(): Promise<void> {
  if (!deleteTarget.value) return;
  deleteLoading.value = true;
  deleteError.value = null;
  try {
    await controller.deleteSecret(deleteTarget.value.key);
    deleteTarget.value = null;
  } catch {
    deleteError.value = "The secret could not be deleted.";
  } finally {
    deleteLoading.value = false;
  }
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <!-- Sized by its own width, not the window's: the sidebar takes part of
         the window on desktop. Too narrow for one row, the filter or status
         keeps the switch beside it and the actions take the second row. -->
    <div v-if="!showChecklist" class="@container" data-testid="secrets-toolbar">
      <div class="flex flex-wrap items-center gap-2">
        <div
          class="flex min-w-0 flex-1 items-center"
          :class="view === 'table' ? '@3xl:mr-auto @3xl:flex-none' : ''">
          <DbSearchField
            v-if="view === 'table'"
            v-model="filter"
            class="w-full @3xl:w-55"
            placeholder="Filter keys" />
          <template v-else>
            <DbBadge v-if="editorDirty" tone="warn">unsaved changes</DbBadge>
            <DbBadge v-else-if="editorContent !== null" tone="ok">
              saved
            </DbBadge>
          </template>
        </div>
        <!-- With only the table to show, there is nothing to switch. -->
        <DbSegment
          v-if="viewOptions.length > 1"
          :model-value="view"
          :options="viewOptions"
          label="Show secrets as"
          @update:model-value="switchView($event as PanelView)" />
        <div
          v-if="view === 'table'"
          v-show="canRead || canWrite"
          class="flex w-full justify-end gap-2 @3xl:w-auto">
          <DbButton
            v-if="canRead"
            variant="ghost"
            class="whitespace-nowrap @max-md:flex-auto @max-md:px-3"
            data-testid="secrets-export"
            @click="showExport = true">
            <DownloadIcon class="h-4 w-4" />
            Export
          </DbButton>
          <template v-if="canWrite">
            <DbButton
              class="whitespace-nowrap @max-md:flex-auto @max-md:px-3"
              data-testid="secrets-import"
              @click="showImport = true">
              <UploadIcon class="h-4 w-4" />
              Import
            </DbButton>
            <DbButton
              variant="primary"
              class="whitespace-nowrap @max-md:flex-auto @max-md:px-3"
              data-testid="secrets-add"
              @click="openCreate">
              <PlusIcon class="h-4 w-4" />
              Add secret
            </DbButton>
          </template>
        </div>
        <div v-else class="flex w-full justify-end gap-2 @md:w-auto">
          <DbButton
            variant="ghost"
            class="@max-md:flex-1"
            :disabled="editorSaving || !editorDirty"
            data-testid="env-editor-revert"
            @click="discardDraft">
            Revert
          </DbButton>
          <DbButton
            variant="primary"
            class="@max-md:flex-1"
            :disabled="!editorCanSave"
            :loading="editorSaving"
            data-testid="env-editor-save"
            @click="saveDraft">
            Save
          </DbButton>
        </div>
      </div>
    </div>

    <!-- Table view -->
    <template v-if="view === 'table'">
      <DbExpand gap="1rem">
        <DbAlert v-if="actionError">
          {{ actionError }}
        </DbAlert>
      </DbExpand>

      <div
        v-if="loading"
        class="overflow-hidden rounded-card border border-line bg-panel"
        data-testid="secrets-skeleton">
        <div
          v-for="i in 5"
          :key="i"
          class="flex h-12 items-center gap-6 border-b border-line-soft px-4 last:border-b-0">
          <DbSkeleton class="h-4 w-40" />
          <DbSkeleton class="h-4 w-32" />
          <DbSkeleton class="ml-auto h-4 w-20" />
        </div>
      </div>

      <DbAlert v-else-if="loadError">
        {{ loadError }}
      </DbAlert>

      <template v-else-if="showChecklist">
        <!-- A dropped file that isn't a .env file says so here. -->
        <DbExpand gap="1rem">
          <DbAlert
            v-if="dropImport.fileError.value"
            class="max-w-180"
            data-testid="drop-file-error">
            {{ dropImport.fileError.value }}
          </DbAlert>
        </DbExpand>
        <DbSkeleton
          v-if="emptyView === 'loading'"
          class="h-48 w-full max-w-180 rounded-card"
          data-testid="empty-skeleton" />
        <FirstRunChecklist
          v-else-if="emptyView === 'first-run'"
          :project-name="projectName"
          :environment-name="environmentName"
          :environment-names="environmentNames"
          :importing="dropImport.parsing.value"
          @choose-file="showImport = true"
          @drop-file="dropImport.processFile"
          @paste-env="switchView('editor')"
          @add-one="openCreate" />
        <EmptyEnvironmentStart
          v-else-if="copySources"
          :project-name="projectName"
          :environment-name="environmentName"
          :sources="copySources"
          :importing="dropImport.parsing.value"
          @review="(source, values) => (copyRequest = { source, values })"
          @choose-file="showImport = true"
          @drop-file="dropImport.processFile"
          @paste-env="switchView('editor')"
          @add-one="openCreate" />
      </template>

      <!-- Someone who can't write: say why, and where to ask. -->
      <div
        v-else-if="secrets && secrets.length === 0"
        class="mx-auto mt-6 flex w-full max-w-[600px] flex-col items-center gap-3 rounded-card border border-dashed border-line bg-panel/50 px-8 py-12 text-center"
        data-testid="secrets-read-only-empty">
        <div
          class="flex h-11 w-11 items-center justify-center rounded-control border border-line bg-raised text-ink-muted">
          <KeyIcon class="h-5 w-5" />
        </div>
        <h3 class="text-base font-semibold text-ink-strong">
          <span class="font-mono">{{ environmentName }}</span> has no secrets
          yet
        </h3>
        <p class="max-w-md text-sm text-ink-muted">
          {{ canRead ? "You can read" : "You can see the keys in" }}
          <span class="font-mono">{{ environmentName }}</span
          >, but adding secrets needs write access. A project manager of
          <span class="font-mono">{{ projectName }}</span> can add them or
          change your access.
        </p>
        <DbButton v-if="canOpenAccess" class="mt-1" @click="openProjectAccess">
          <ShieldIcon class="h-4 w-4" />
          See who has access
        </DbButton>
        <p v-if="canRead" class="max-w-md text-sm text-ink-faint">
          Once secrets are here,
          <span class="font-mono"
            >dopbase run {{ projectName }}/{{ environmentName }}</span
          >
          works for you too.
        </p>
      </div>

      <div
        v-else-if="secrets && visibleSecrets"
        class="overflow-x-auto rounded-card border border-line bg-panel">
        <DbExpand>
          <div
            v-if="selectedKeys.length > 0"
            class="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line-soft bg-accent-soft px-4 py-2 text-sm"
            role="region"
            aria-label="Selected keys"
            data-testid="secrets-selection">
            <span class="font-medium text-ink-strong">
              {{ selectedKeys.length }} selected
            </span>
            <DbButton
              size="sm"
              data-testid="secrets-copy-names"
              @click="copySelectedNames">
              <CheckIcon v-if="copiedCount !== null" class="h-4 w-4 text-ok" />
              <CopyIcon v-else class="h-4 w-4" />
              {{
                copiedCount === null
                  ? "Copy names"
                  : `Copied ${copiedCount} key ${copiedCount === 1 ? "name" : "names"}`
              }}
            </DbButton>
            <DbButton
              size="sm"
              variant="ghost"
              data-testid="secrets-clear-selection"
              @click="clearSelection">
              Clear
            </DbButton>
            <span class="sr-only" aria-live="polite">{{
              copiedCount === null
                ? ""
                : `Copied ${copiedCount} key ${copiedCount === 1 ? "name" : "names"}`
            }}</span>
          </div>
        </DbExpand>
        <table
          ref="tableRef"
          class="min-w-full text-left text-sm"
          data-testid="secrets-table">
          <thead>
            <tr class="border-b border-line-soft">
              <th class="h-11 w-10 pl-4 pr-0">
                <DbCheckbox
                  :model-value="allVisibleSelected"
                  :indeterminate="someVisibleSelected"
                  :disabled="visibleSecrets.length === 0"
                  aria-label="Select every key shown"
                  data-testid="secrets-select-all"
                  @update:model-value="toggleAllVisible" />
              </th>
              <th class="h-11 px-4 font-medium text-ink-muted">Key</th>
              <th
                class="hidden h-11 px-4 font-medium text-ink-muted sm:table-cell">
                Value
              </th>
              <th
                class="hidden h-11 px-2 text-right font-medium text-ink-muted md:table-cell">
                Updated
              </th>
              <th class="h-11 w-12 px-2">
                <span class="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="visibleSecrets.length === 0">
              <td
                colspan="5"
                class="px-4 py-8 text-center text-ink-muted"
                data-testid="secrets-no-match">
                No keys match “{{ filter.trim() }}”.
              </td>
            </tr>
            <tr
              v-for="secret in visibleSecrets"
              :key="secret.key"
              class="group border-b border-line-soft transition-colors last:border-b-0 hover:bg-raised"
              :class="revealedKey === secret.key ? 'bg-raised' : ''"
              data-testid="secret-row"
              :data-key="secret.key"
              :data-selected="isSelected(secret.key) || undefined">
              <td class="w-10 py-2.5 pl-4 pr-0 align-top">
                <div class="flex min-h-8 items-center">
                  <DbCheckbox
                    :model-value="isSelected(secret.key)"
                    :aria-label="`Select ${secret.key}`"
                    data-testid="secret-select"
                    @update:model-value="setSelected(secret.key, $event)" />
                </div>
              </td>
              <td
                class="h-[52px] w-full max-w-0 px-4 py-2.5 align-top sm:w-[30%]">
                <p
                  class="flex min-h-8 items-center gap-1 font-mono text-sm leading-[22px] text-ink-strong">
                  <component
                    :is="canExpand(secret.key) ? 'button' : 'span'"
                    :type="canExpand(secret.key) ? 'button' : undefined"
                    class="min-w-0 rounded-control text-left"
                    :class="[
                      expandedKey === secret.key
                        ? '[overflow-wrap:anywhere]'
                        : 'truncate',
                      canExpand(secret.key)
                        ? 'cursor-pointer hover:text-ink-strong focus-visible:outline-2 focus-visible:outline-accent'
                        : '',
                    ]"
                    :aria-expanded="
                      canExpand(secret.key)
                        ? expandedKey === secret.key
                        : undefined
                    "
                    :title="
                      !canExpand(secret.key)
                        ? undefined
                        : expandedKey === secret.key
                          ? 'Click to shorten'
                          : 'Click to show the full name'
                    "
                    :data-key-name="secret.key"
                    data-testid="secret-key"
                    @click="toggleKey(secret.key)">
                    <template v-if="expandedKey === secret.key"
                      ><template
                        v-for="(part, index) in keyParts(secret.key)"
                        :key="index"
                        >{{ part }}<wbr /></template></template
                    ><template v-else>{{ secret.key }}</template>
                  </component>
                  <button
                    type="button"
                    class="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-control text-ink-faint transition-colors hover:bg-line hover:text-ink-strong focus-visible:text-ink-strong group-hover:text-ink-muted group-focus-within:text-ink-muted"
                    :aria-label="
                      copiedName === secret.key
                        ? `Copied ${secret.key}`
                        : `Copy key ${secret.key}`
                    "
                    :title="copiedName === secret.key ? 'Copied' : 'Copy key'"
                    data-testid="secret-copy-key"
                    @click="copyKeyName(secret.key)">
                    <CheckIcon
                      v-if="copiedName === secret.key"
                      class="h-3.5 w-3.5 text-ok" />
                    <CopyIcon v-else class="h-3.5 w-3.5" />
                  </button>
                </p>
                <p class="text-[13px] text-ink-muted md:hidden">
                  v{{ secret.version }} · {{ formatAge(secret.updatedAt) }}
                </p>
                <DbExpand>
                  <div v-if="narrow && showsUnderKey(secret)" class="mt-1.5">
                    <SecretValueCell
                      :secret="secret"
                      :can-read="canRead"
                      :copied="copiedKey === secret.key"
                      :revealed-value="
                        revealedKey === secret.key ? revealedValue : null
                      "
                      :revealed-file="revealedFile"
                      :countdown="revealCountdown"
                      :reference-keys="referenceKeySet"
                      :show-references="showReferences"
                      :resolved-value="revealedResolved"
                      @update:show-references="controller.setShowReferences"
                      @reveal="reveal(secret.key)"
                      @hide="hideRevealed()"
                      @download="controller.downloadRevealed()" />
                  </div>
                </DbExpand>
              </td>
              <td
                class="hidden max-w-0 px-4 py-2.5 align-top sm:table-cell sm:w-[70%]">
                <DbExpand>
                  <div
                    v-if="!narrow"
                    class="flex min-h-8 min-w-0 flex-col justify-center">
                    <SecretValueCell
                      :secret="secret"
                      :can-read="canRead"
                      :copied="copiedKey === secret.key"
                      :revealed-value="
                        revealedKey === secret.key ? revealedValue : null
                      "
                      :revealed-file="revealedFile"
                      :countdown="revealCountdown"
                      :reference-keys="referenceKeySet"
                      :show-references="showReferences"
                      :resolved-value="revealedResolved"
                      @update:show-references="controller.setShowReferences"
                      @reveal="reveal(secret.key)"
                      @hide="hideRevealed()"
                      @download="controller.downloadRevealed()" />
                  </div>
                </DbExpand>
              </td>
              <td
                class="hidden whitespace-nowrap py-2.5 pl-2 pr-1 align-top md:table-cell md:w-px">
                <div
                  class="relative flex min-h-8 items-center justify-end gap-2">
                  <!-- The border keeps the badge visible on a hovered row,
                       where the fill and the row share a colour. -->
                  <DbBadge
                    class="shadow-[inset_0_0_0_1px_var(--color-line-strong)]">
                    v{{ secret.version }}
                  </DbBadge>
                  <button
                    type="button"
                    class="min-w-7 cursor-pointer rounded-control text-right text-[13px] text-ink-muted transition-colors hover:text-ink-strong"
                    :class="dateTipKey === secret.key ? 'text-ink-strong' : ''"
                    :aria-label="`Updated ${formatDateTime(secret.updatedAt)}`"
                    :aria-expanded="dateTipKey === secret.key"
                    @click="toggleDateTip(secret.key)"
                    @blur="dateTipKey = null">
                    <time
                      :datetime="secret.updatedAt"
                      :title="formatDateTime(secret.updatedAt)"
                      data-testid="secret-updated">
                      {{ formatAge(secret.updatedAt) }}
                    </time>
                  </button>
                  <!-- Touch screens never show a title, so a click or tap
                       opens the same date here. -->
                  <span
                    v-if="dateTipKey === secret.key"
                    role="tooltip"
                    class="absolute right-full top-1/2 z-10 mr-2 -translate-y-1/2 whitespace-nowrap rounded-control border border-line bg-raised px-2.5 py-1.5 text-[13px] text-ink-strong shadow-xl"
                    data-testid="secret-updated-tooltip">
                    {{ formatDateTime(secret.updatedAt) }}
                  </span>
                </div>
              </td>
              <td class="w-12 px-2 py-2.5 text-right align-top">
                <DbMenu :label="`Actions for ${secret.key}`">
                  <template v-if="canRead">
                    <!-- Nothing readable in a binary file: download it, or
                         copy the base64 text it is stored as. -->
                    <template v-if="secret.file?.encoding === 'base64'">
                      <DbMenuItem @select="controller.downloadFile(secret.key)">
                        <template #icon
                          ><DownloadIcon class="h-4 w-4"
                        /></template>
                        Download file
                      </DbMenuItem>
                      <DbMenuItem @select="controller.copyValue(secret.key)">
                        <template #icon><CopyIcon class="h-4 w-4" /></template>
                        Copy as base64
                      </DbMenuItem>
                    </template>
                    <template v-else>
                      <DbMenuItem
                        v-if="revealedKey !== secret.key"
                        @select="reveal(secret.key)">
                        <template #icon><EyeIcon class="h-4 w-4" /></template>
                        Reveal
                      </DbMenuItem>
                      <DbMenuItem v-else @select="hideRevealed()">
                        <template #icon
                          ><EyeOffIcon class="h-4 w-4"
                        /></template>
                        Hide
                      </DbMenuItem>
                      <DbMenuItem @select="controller.copyValue(secret.key)">
                        <template #icon><CopyIcon class="h-4 w-4" /></template>
                        Copy value
                      </DbMenuItem>
                      <DbMenuItem
                        v-if="secret.file"
                        @select="controller.downloadFile(secret.key)">
                        <template #icon
                          ><DownloadIcon class="h-4 w-4"
                        /></template>
                        Download file
                      </DbMenuItem>
                    </template>
                  </template>
                  <DbMenuItem @select="openHistory(secret.key)">
                    <template #icon><HistoryIcon class="h-4 w-4" /></template>
                    History
                  </DbMenuItem>
                  <template v-if="canWrite">
                    <DbMenuItem @select="openEdit(secret)">
                      <template #icon><PencilIcon class="h-4 w-4" /></template>
                      Edit value
                    </DbMenuItem>
                    <div class="my-0.5 h-px bg-line-soft" role="separator" />
                    <DbMenuItem tone="danger" @select="deleteTarget = secret">
                      <template #icon><TrashIcon class="h-4 w-4" /></template>
                      Delete
                    </DbMenuItem>
                  </template>
                </DbMenu>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>

    <!-- Editor view -->
    <template v-else>
      <div
        v-if="editorLoading"
        class="space-y-3"
        data-testid="env-editor-skeleton">
        <DbSkeleton class="h-64 w-full rounded-card" />
      </div>

      <div v-else-if="editorLoadError" class="flex flex-col items-start gap-3">
        <DbAlert>{{ editorLoadError }}</DbAlert>
        <DbButton size="sm" variant="secondary" @click="openEditor">
          Try again
        </DbButton>
      </div>

      <div
        v-else-if="editorAwaitingReauth"
        class="flex flex-col items-start gap-3"
        data-testid="env-editor-awaiting-reauth">
        <DbAlert tone="info">
          Confirm your password in the dialog to load the secrets for editing.
        </DbAlert>
        <DbButton size="sm" variant="secondary" @click="openEditor">
          Try again
        </DbButton>
      </div>

      <template v-else-if="editorContent !== null">
        <DbAlert
          v-if="hiddenFilesNote"
          tone="info"
          title="File secrets can't be edited here"
          data-testid="env-editor-hidden-files">
          {{ hiddenFilesNote }}
          <button
            type="button"
            class="cursor-pointer text-accent-strong underline-offset-2 hover:underline"
            @click="switchView('table')">
            {{
              editorHiddenFiles.length === 1
                ? "Change it in Table."
                : "Change them in Table."
            }}
          </button>
        </DbAlert>
        <EnvFileEditor
          v-model="editorContent"
          :issues="editorIssues"
          :disabled="editorSaving"
          :dirty="editorDirty"
          :subtitle="environmentName"
          :references="auth.secretReferences"
          :environment-name="environmentName"
          @save="saveDraft" />

        <DbExpand gap="1rem">
          <DbAlert v-if="editorError">
            {{ editorError }}
          </DbAlert>
        </DbExpand>

        <!-- Dry-run confirmation before applying -->
        <div
          v-if="editorDiff"
          data-testid="env-editor-diff"
          class="flex flex-col gap-3 rounded-card border border-line bg-panel p-4">
          <div class="flex flex-wrap items-center gap-2">
            <DbBadge tone="accent">Validate changes is ok</DbBadge>
            <span class="text-xs text-ink-muted">
              nothing stored yet, review the effect
            </span>
          </div>
          <div
            v-for="group in diffGroups"
            :key="group.label"
            class="rounded-control border px-3 py-2"
            :class="diffGroupClasses[group.label]">
            <p
              class="mb-1 font-mono text-xs font-semibold uppercase tracking-wide"
              :class="diffGroupLabelClasses[group.label]">
              {{ group.label }} ({{ group.keys.length }})
            </p>
            <p class="break-words font-mono text-xs text-ink">
              {{ group.keys.join(", ") || "—" }}
            </p>
          </div>
          <div class="flex flex-wrap items-center justify-end gap-2">
            <DbButton
              variant="ghost"
              :disabled="editorSaving"
              @click="backToEditing">
              Back to editing
            </DbButton>
            <DbButton
              variant="primary"
              :loading="editorSaving"
              data-testid="env-editor-apply"
              @click="applyDraft">
              Apply changes
            </DbButton>
          </div>
        </div>
      </template>
    </template>

    <!-- Create / edit secret -->
    <DbModal
      :open="form !== null"
      :title="form?.mode === 'edit' ? 'Update secret' : 'Add secret'"
      size="lg"
      @close="closeForm">
      <form
        v-if="form"
        class="flex flex-col gap-4"
        novalidate
        @submit.prevent="submitForm">
        <DbInput
          v-if="form.mode === 'create'"
          v-model="form.key"
          label="Key"
          name="key"
          placeholder="DATABASE_URL"
          mono
          hint="Use letters, numbers, and '_'. The first character cannot be a number." />
        <div v-else class="flex flex-col gap-1.5">
          <!-- Read-only: outlined, not filled, like DbInput's readonly. -->
          <div
            class="rounded-control shadow-[inset_0_0_0_1px_var(--color-line)]"
            data-testid="secret-key-field">
            <p class="px-3.5 pb-0.5 pt-2 text-xs font-semibold text-ink-muted">
              Key
            </p>
            <div class="flex h-9 items-center gap-2 px-3.5">
              <LockIcon
                class="h-3.5 w-3.5 shrink-0 text-ink-faint"
                aria-hidden="true" />
              <span
                class="min-w-0 flex-1 truncate font-mono text-xs text-ink"
                :title="form.secret.key">
                {{ form.secret.key }}
              </span>
              <DbBadge>v{{ form.secret.version }}</DbBadge>
            </div>
          </div>
          <p class="text-xs text-ink-muted">
            Keys can't be renamed. Saving stores the new value as v{{
              form.secret.version + 1
            }}.
            <button
              type="button"
              class="cursor-pointer text-accent-strong underline-offset-2 hover:underline"
              @click="openHistory(form.secret.key)">
              See history
            </button>
          </p>
        </div>
        <DbExpand gap="1rem" class="-mt-2">
          <p
            v-if="existingSecret"
            class="text-xs text-warn"
            data-testid="secret-key-exists">
            {{ existingSecret.key }} already exists. Saving adds v{{
              existingSecret.version + 1
            }}.
          </p>
        </DbExpand>
        <SecretFileField
          :kind="form.kind"
          :model-value="form.value"
          :file="form.file"
          :disabled="form.useEmptyValue"
          :required="!form.useEmptyValue"
          :hint="
            form.useEmptyValue
              ? 'This secret will be saved with an empty value.'
              : 'Sent over HTTPS and stored encrypted, it is never shown in listings.'
          "
          :reference-keys="formReferenceKeys"
          :environment-name="environmentName"
          @update:kind="onFormKind"
          @update:model-value="onFormValue"
          @update:file="onFormFile" />
        <DbExpand gap="1rem" class="-mt-2">
          <p
            v-if="typedOverFile && form.mode === 'edit'"
            class="text-xs text-warn"
            data-testid="secret-file-tag-warning">
            Saving this as text removes the file tag from
            {{ form.secret.key }}.
          </p>
        </DbExpand>
        <DbExpand gap="1rem">
          <div
            v-if="form.kind === 'text'"
            class="flex flex-wrap items-center gap-x-6 gap-y-2">
            <DbCheckbox
              v-model="form.trimSpaces"
              label="Trim whitespace"
              :disabled="saving || form.useEmptyValue"
              data-testid="secret-trim-spaces" />
            <DbCheckbox
              :model-value="form.useEmptyValue"
              label="Use empty value"
              :disabled="saving"
              @update:model-value="setUseEmptyValue" />
          </div>
        </DbExpand>
        <DbExpand gap="1rem">
          <p v-if="form.error" class="text-xs text-crit">
            {{ form.error }}
          </p>
        </DbExpand>
        <div class="flex items-center justify-end gap-2">
          <DbButton variant="ghost" :disabled="saving" @click="closeForm">
            Cancel
          </DbButton>
          <DbButton variant="primary" type="submit" :loading="saving">
            {{ form.mode === "edit" ? "Save new version" : "Save secret" }}
          </DbButton>
        </div>
      </form>
    </DbModal>

    <!-- Delete secret -->
    <DbConfirmDialog
      :open="deleteTarget !== null"
      title="Delete secret"
      :description="`Deleting '${deleteTarget?.key}' permanently removes its value and its version history. This is recorded in the audit log.`"
      :confirm-word="deleteTarget?.key"
      confirm-label="Delete secret"
      :loading="deleteLoading"
      :error="deleteError"
      @confirm="confirmDelete"
      @close="deleteTarget = null" />

    <!-- Discard unsaved editor changes when switching views -->
    <DbConfirmDialog
      :open="discardTarget !== null"
      title="Discard unsaved changes?"
      description="Your edits in the editor are not saved yet. Switching views discards them."
      confirm-label="Discard changes"
      tone="danger"
      @confirm="confirmDiscardSwitch"
      @close="discardTarget = null" />

    <!-- Version history and rollback -->
    <SecretHistoryDialog
      :environment-id="environmentId"
      :secret-key="historyKey"
      @close="historyKey = null"
      @rolled-back="onRolledBack" />

    <!-- Import / export -->
    <ImportSecretsDialog
      :open="showImport"
      :environment-id="environmentId"
      :environment-name="environmentName"
      @close="showImport = false" />
    <CopySecretsDialog
      :open="copyRequest !== null"
      :environment-id="environmentId"
      :environment-name="environmentName"
      :source="copyRequest?.source ?? null"
      :with-values="copyRequest?.values ?? false"
      @close="copyRequest = null"
      @copied="onCopied" />
    <ExportSecretsDialog
      :open="showExport"
      :environment-name="environmentName"
      :project-name="projectName"
      :action="controller.exportSecretsFile"
      :references="auth.secretReferences"
      @close="showExport = false" />
  </div>
</template>

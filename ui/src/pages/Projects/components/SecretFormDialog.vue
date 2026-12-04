<script setup lang="ts">
import { computed, ref, watch } from "vue";
import SecretFileField from "./SecretFileField.vue";
import {
  DbBadge,
  DbButton,
  DbCheckbox,
  DbExpand,
  DbInput,
  DbModal,
} from "~/components/ui";
import { LockIcon } from "~/assets/icons";
import {
  suggestKey,
  type SecretFileDraft,
  type SecretValueKind,
} from "~/utils/file-secret";
import { ApiError } from "~/services/http.client";
import { isValidSecretKey } from "~/utils/validation";
import type { SecretFileInput, SecretMetadata } from "~/services";

/** What the dialog opens for: a new secret, or a new version of one. */
export type SecretFormTarget =
  { mode: "create" } | { mode: "edit"; secret: SecretMetadata };

/**
 * SecretFormDialog — adds a secret or saves a new version of one.
 *
 * The typed value or file lives here only until it is sent, and is dropped
 * when the dialog closes. Keys can't be renamed, so an edit shows its key
 * read-only.
 */
const props = defineProps<{
  /** Null keeps the dialog closed. A new target starts a fresh form. */
  target: SecretFormTarget | null;
  /** The environment's secrets, to warn before overwriting one. */
  secrets: SecretMetadata[];
  /** Text secrets a `${KEY}` reference can name. Null while references are off. */
  referenceKeys: string[] | null;
  environmentName: string;
  /** Stores the value, or the file when one is given. */
  save: (key: string, value: string, file?: SecretFileInput) => Promise<void>;
}>();

const emit = defineEmits<{
  close: [];
  saved: [];
  history: [key: string];
}>();

interface FormState {
  /** Typed in create mode, fixed in edit mode. */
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

const form = ref<FormState | null>(null);
const saving = ref(false);

const editing = computed(() =>
  props.target?.mode === "edit" ? props.target.secret : null,
);

watch(
  () => props.target,
  (target) => {
    form.value = target && {
      key: target.mode === "edit" ? target.secret.key : "",
      // A file secret most likely gets a new file.
      kind: target.mode === "edit" && target.secret.file ? "file" : "text",
      value: "",
      useEmptyValue: false,
      valueDraft: "",
      trimSpaces: true,
      file: null,
      error: null,
    };
  },
  { immediate: true },
);

/** What the form may name: every text secret but its own key. */
const formReferenceKeys = computed<string[] | null>(() => {
  const keys = props.referenceKeys;
  const current = form.value;
  if (!keys || !current) return null;
  const own = current.key.trim();
  return keys.filter((key) => key !== own);
});

/** The secret a new one would overwrite, when its key is already taken. */
const existingSecret = computed(() => {
  const current = form.value;
  if (!current || editing.value) return null;
  const key = current.key.trim();
  return props.secrets.find((secret) => secret.key === key) ?? null;
});

/** A typed or empty value over a file secret turns it back into a plain value. */
const typedOverFile = computed(() => {
  const current = form.value;
  return (
    current !== null &&
    editing.value?.file !== undefined &&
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
  if (!file || editing.value) return;
  if (current.key.trim() === "") current.key = suggestKey(file.name);
}

function close(): void {
  if (!saving.value) emit("close");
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

async function submit(): Promise<void> {
  const current = form.value;
  if (!current) return;
  const key = current.key.trim();
  if (!editing.value && !isValidSecretKey(key)) {
    current.error =
      "Use 1 to 128 characters. Use letters, numbers, and '_', and start with a letter or '_'.";
    return;
  }
  if (current.kind === "file" && current.file === null) {
    current.error = "Choose a file to upload.";
    return;
  }
  const value = current.trimSpaces ? current.value.trim() : current.value;
  if (current.kind === "text" && !current.useEmptyValue && value.length === 0) {
    current.error = "Enter a value or select Use empty value.";
    return;
  }
  saving.value = true;
  try {
    const file = current.kind === "file" ? current.file : null;
    if (file)
      await props.save(key, file.value, {
        name: file.name,
        encoding: file.encoding,
      });
    else await props.save(key, value);
    emit("saved");
  } catch (cause) {
    current.error =
      cause instanceof ApiError && cause.hasCode("REQUEST_INVALID")
        ? "Keys may use letters, numbers, and '_', and cannot start with a number."
        : cause instanceof ApiError && cause.hasCode("SECRET_FILE_INVALID")
          ? "The server couldn't store that file. Choose it again and retry."
          : cause instanceof ApiError && cause.hasCode("SECRET_VALUE_TOO_LARGE")
            ? "That is too large. A secret can hold up to 64 KB."
            : "The secret could not be saved.";
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <DbModal
    :open="form !== null"
    :title="editing ? 'Update secret' : 'Add secret'"
    size="lg"
    @close="close">
    <form
      v-if="form"
      class="flex flex-col gap-4"
      novalidate
      @submit.prevent="submit">
      <DbInput
        v-if="!editing"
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
              :title="editing.key">
              {{ editing.key }}
            </span>
            <DbBadge>v{{ editing.version }}</DbBadge>
          </div>
        </div>
        <p class="text-xs text-ink-muted">
          Keys can't be renamed. Saving stores the new value as v{{
            editing.version + 1
          }}.
          <button
            type="button"
            class="cursor-pointer text-accent-strong underline-offset-2 hover:underline"
            @click="emit('history', editing.key)">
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
          v-if="typedOverFile && editing"
          class="text-xs text-warn"
          data-testid="secret-file-tag-warning">
          Saving this as text removes the file tag from
          {{ editing.key }}.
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
        <DbButton variant="ghost" :disabled="saving" @click="close">
          Cancel
        </DbButton>
        <DbButton variant="primary" type="submit" :loading="saving">
          {{ editing ? "Save new version" : "Save secret" }}
        </DbButton>
      </div>
    </form>
  </DbModal>
</template>

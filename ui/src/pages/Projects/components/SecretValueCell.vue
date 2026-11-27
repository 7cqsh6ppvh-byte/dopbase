<script setup lang="ts">
import { ref } from "vue";
import RevealedValue from "./RevealedValue.vue";
import SecretFileChip from "./SecretFileChip.vue";
import { DownloadIcon } from "~/assets/icons";
import { DbButton, DbCopyButton } from "~/components/ui";
import type { SecretFile, SecretMetadata } from "~/services/secrets.api";

/**
 * SecretValueCell — what one secret shows in the Value column: dots, a
 * file chip, the revealed value in place, or a short "Copied". Clicking the
 * dots, or the chip of a text file, asks to reveal. A revealed value comes
 * with Copy, and a revealed file with Download too. A binary file has
 * nothing readable, so clicking its chip says why it stays hidden.
 * Presentation-only.
 */
defineProps<{
  secret: SecretMetadata;
  /** Whether you can read values here. Without it, names only. */
  canRead: boolean;
  /** Whether this value was just copied. */
  copied: boolean;
  /** The revealed value, or null while it is hidden. */
  revealedValue: string | null;
  revealedFile: SecretFile | null;
  countdown: string;
  /** Keys a reference can name, to colour them. Null while references are off. */
  referenceKeys?: ReadonlySet<string> | null;
}>();

const emit = defineEmits<{ reveal: []; hide: []; download: [] }>();

const BINARY_TIP =
  "Binary (base64) files can't be revealed. Download the file instead.";

/** Whether the note on a binary file's chip is open. */
const binaryTip = ref(false);
</script>

<template>
  <span
    v-if="copied"
    class="font-mono text-[13px] leading-[22px] text-ok"
    role="status">
    Copied
  </span>
  <RevealedValue
    v-else-if="revealedValue !== null"
    :value="revealedValue"
    :file="revealedFile"
    :countdown="countdown"
    :reference-keys="referenceKeys"
    :self-key="secret.key"
    :hide-label="`Hide ${secret.key}`"
    @hide="emit('hide')">
    <template #actions>
      <!-- The border keeps the button visible on the raised row. -->
      <DbCopyButton
        v-if="revealedValue !== ''"
        :value="revealedValue"
        class="shadow-[inset_0_0_0_1px_var(--color-line-strong)]"
        data-testid="secret-revealed-copy" />
      <DbButton
        v-if="revealedFile"
        size="sm"
        data-testid="secret-revealed-download"
        @click="emit('download')">
        <DownloadIcon class="h-3.5 w-3.5" />
        Download
      </DbButton>
    </template>
  </RevealedValue>
  <template v-else-if="secret.file">
    <button
      v-if="canRead && secret.file.encoding === 'text'"
      type="button"
      class="inline-flex max-w-full cursor-pointer self-start rounded-control text-left transition-opacity hover:opacity-80"
      :aria-label="`Reveal ${secret.key}`"
      title="Reveal"
      @click="emit('reveal')">
      <SecretFileChip :file="secret.file" />
    </button>
    <!-- Nothing to reveal in a binary file. A title never shows on a touch
         screen, so a click or tap opens the same note. -->
    <span
      v-else-if="canRead"
      class="relative inline-flex max-w-full self-start">
      <button
        type="button"
        class="inline-flex max-w-full cursor-help rounded-control text-left"
        :aria-label="`Why ${secret.key} can't be revealed`"
        :aria-expanded="binaryTip"
        :title="BINARY_TIP"
        data-testid="secret-binary-chip"
        @click="binaryTip = !binaryTip"
        @blur="binaryTip = false"
        @keydown.esc="binaryTip = false">
        <SecretFileChip :file="secret.file" />
      </button>
      <span
        v-if="binaryTip"
        role="tooltip"
        class="absolute bottom-full left-0 z-10 mb-1.5 w-max max-w-[min(30rem,80vw)] rounded-control border border-line bg-raised px-2.5 py-1.5 text-[13px] leading-[18px] text-ink-strong shadow-xl"
        data-testid="secret-binary-tooltip">
        {{ BINARY_TIP }}
      </span>
    </span>
    <SecretFileChip v-else :file="secret.file" />
  </template>
  <button
    v-else-if="canRead"
    type="button"
    class="-ml-1 cursor-pointer self-start rounded-control px-1 font-mono text-[13px] leading-[22px] tracking-widest text-ink-muted transition-colors hover:text-ink-strong"
    :aria-label="`Reveal ${secret.key}`"
    title="Reveal"
    @click="emit('reveal')">
    ••••••••••••••••
  </button>
  <span
    v-else
    class="text-[13px] text-ink-faint"
    title="Your access shows names only">
    Hidden
  </span>
</template>

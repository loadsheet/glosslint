<script setup lang="ts">
// One glossary text rendered as Markdown. The plain text shows until Comark has parsed it, and again while a changed
// text parses, so an entry never shows another entry's words.
import { MarkdownDocument } from '@comark/vue'
import { computedAsync } from '@vueuse/core'
import { parseInline } from '~/glossary-viewer/markdown'

const props = defineProps<{ text: string }>()
const parsed = computedAsync(async () => {
  const text = props.text
  return { text, doc: await parseInline(text) }
})
const doc = computed(() => parsed.value?.text === props.text ? parsed.value.doc : undefined)
</script>

<template>
  <MarkdownDocument v-if="doc" :value="doc" />
  <template v-else>
    {{ text }}
  </template>
</template>

<script setup lang="ts">
// One glossary text rendered as inline Markdown, with no wrapper, so it sits in a <p> or <span> like plain text. The
// plain text shows until Comark has parsed it, and again while a changed text parses, so an entry never shows another
// entry's words.
import type { Node } from 'comark'
import { computedAsync } from '@vueuse/core'
import { h, type VNodeChild } from 'vue'
import { parseInline } from '~/glossary-viewer/markdown'

const props = defineProps<{ text: string }>()
const parsed = computedAsync(async () => {
  const text = props.text
  return { text, nodes: await parseInline(text) }
})
const nodes = computed(() => parsed.value?.text === props.text ? parsed.value.nodes : undefined)

const render = (node: Node): VNodeChild =>
  typeof node === 'string' ? node : h(node[0]!, node[0] === 'code' ? { class: 'gl-code' } : node[1], node.slice(2).map(child => render(child as Node)))
const Inline = () => nodes.value!.map(render)
</script>

<template>
  <Inline v-if="nodes" />
  <template v-else>
    {{ text }}
  </template>
</template>

<style>
/* Global: the render function's nodes carry no scope id. */
.gl-code { padding: 0 4px; border-radius: 4px; background: var(--ui-bg-elevated); font: .9em var(--font-mono, ui-monospace, monospace); }
</style>

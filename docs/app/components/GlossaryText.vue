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

// Pasted and shared glossaries are untrusted, so no attribute from the Markdown reaches the DOM except an absolute
// http(s) link target. A relative link would resolve against this site, not the glossary's, so it stays text.
function safeAttrs([tag, attrs]: Exclude<Node, string>) {
  if (tag === 'code') return { class: 'gl-code' }
  if (tag !== 'a' || typeof attrs.href !== 'string') return null
  return /^https?:$/.test(protocolOf(attrs.href)) ? { href: attrs.href, rel: 'noopener noreferrer' } : null
}
// URL.parse would read better, but Safari before 18 lacks it.
function protocolOf(href: string) {
  try {
    return new URL(href).protocol
  }
  catch {
    return ''
  }
}
function render(node: Node): VNodeChild {
  if (typeof node === 'string') return node
  const attrs = safeAttrs(node)
  const children = node.slice(2).map(child => render(child as Node)) // Comark types the children as the whole node union
  return node[0] === 'a' && !attrs ? children : h(node[0]!, attrs, children)
}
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

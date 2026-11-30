<script setup lang="ts">
// One term of the glossary viewer: its headword, then a row per field in the glossary format's order.
import type { Term } from '../../../src/types.ts'
import { avoidsOf, badHits, casingOf, type LoadedGlossary, splitAt } from '~/glossary-viewer/model'

const props = defineProps<{
  term: Term
  glossary: LoadedGlossary
  href: string
  level: 2 | 3
  /** Cuts a text where the search matches. */
  marked: (text: string) => { text: string, hit?: boolean }[]
  /** The preset the term comes from, shown while searching. */
  origin?: string
}>()

const avoid = computed(() => avoidsOf(props.term))
const withReasons = computed(() => avoid.value.some(item => item.why))
const bad = computed(() => (props.term.examples?.bad ?? []).map(example => splitAt(example, badHits(props.glossary, props.term, example))))
const casing = computed(() => casingOf(props.term, props.glossary.corpus))
const byLocale = (record: Record<string, string | string[]> | undefined) =>
  Object.entries(record ?? {}).map(([locale, value]) => ({ locale, value: Array.isArray(value) ? value.join(', ') : value }))
const translations = computed(() => byLocale(props.term.translations))
const forms = computed(() => byLocale(props.term.forms))
</script>

<template>
  <div class="gv-hw">
    <component :is="`h${level}`" class="gv-h">
      <a :href="href"><template v-for="(part, at) in marked(term.term)" :key="at"><mark v-if="part.hit">{{ part.text }}</mark><template v-else>{{ part.text }}</template></template></a>
    </component>
    <abbr v-for="abbr in term.abbr" :key="abbr"><template v-for="(part, at) in marked(abbr)" :key="at"><mark v-if="part.hit">{{ part.text }}</mark><template v-else>{{ part.text }}</template></template></abbr>
    <span v-if="origin" class="gv-tag">{{ origin }}</span>
  </div>
  <dl class="gv-rows">
    <template v-if="term.description"><dt>What</dt><dd><GlossaryText :text="term.description" /></dd></template>
    <template v-if="term.nuance"><dt>How</dt><dd><GlossaryText :text="term.nuance" /></dd></template>
    <template v-if="term.why"><dt>Why</dt><dd><GlossaryText :text="term.why" /></dd></template>
    <template v-if="avoid.length">
      <dt>Avoid</dt>
      <dd>
        <template v-for="(item, index) in avoid" :key="item.word">
          <span v-if="withReasons" class="gv-line"><span class="gv-avoid"><template v-for="(part, at) in marked(item.word)" :key="at"><mark v-if="part.hit">{{ part.text }}</mark><template v-else>{{ part.text }}</template></template></span><template v-if="item.why"> <GlossaryText :text="item.why" /></template></span>
          <template v-else><span class="gv-avoid"><template v-for="(part, at) in marked(item.word)" :key="at"><mark v-if="part.hit">{{ part.text }}</mark><template v-else>{{ part.text }}</template></template></span><template v-if="index < avoid.length - 1">, </template></template>
        </template>
      </dd>
    </template>
    <template v-if="term.examples?.good?.length">
      <dt>Good</dt>
      <dd><span v-for="example in term.examples.good" :key="example" class="gv-line"><GlossaryText :text="example" /></span></dd>
    </template>
    <template v-if="bad.length">
      <dt>Bad</dt>
      <dd>
        <span v-for="(parts, index) in bad" :key="index" class="gv-line"><template v-for="(part, at) in parts" :key="at"><u v-if="part.fix !== undefined" :title="part.fix || undefined">{{ part.text }}</u><template v-else>{{ part.text }}</template></template></span>
      </dd>
    </template>
    <template v-if="term.links?.length">
      <dt>Links</dt>
      <dd class="gv-links"><a v-for="link in term.links" :key="link.url" :href="link.url" target="_blank" rel="noreferrer">{{ link.title }}</a></dd>
    </template>
    <template v-if="casing.length">
      <dt>Casing</dt>
      <dd class="gv-dots"><span v-for="item in casing" :key="item.form"><b>{{ item.form }}</b> in {{ item.places.join(' and ') }}</span></dd>
    </template>
    <template v-if="translations.length">
      <dt>Translations</dt>
      <dd class="gv-dots"><span v-for="item in translations" :key="item.locale"><code>{{ item.locale }}</code>&nbsp;<template v-for="(part, at) in marked(item.value)" :key="at"><mark v-if="part.hit">{{ part.text }}</mark><template v-else>{{ part.text }}</template></template></span></dd>
    </template>
    <template v-if="forms.length">
      <dt>Forms</dt>
      <dd class="gv-dots"><span v-for="item in forms" :key="item.locale"><code>{{ item.locale }}</code>&nbsp;{{ item.value }}</span></dd>
    </template>
  </dl>
</template>

<style scoped>
.gv-hw { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 8px; }
.gv-h { margin: 0; font-size: 17px; font-weight: 600; line-height: 1.3; }
.gv-h a { color: inherit; text-decoration: none; }
.gv-h a:hover { text-decoration: underline; text-decoration-thickness: 1px; text-underline-offset: 3px; }
abbr { font-size: 13px; font-weight: 500; color: var(--gv-muted); text-decoration: none; }
.gv-tag { font-size: 13px; color: var(--gv-muted); font-variant-numeric: tabular-nums; }
.gv-avoid { color: var(--gv-avoid); }
.gv-line { display: block; }
.gv-line > .gv-avoid { margin-right: 6px; }
b { font-weight: 500; }
.gv-dots > span + span::before { content: " · "; color: var(--gv-muted); }
.gv-links a + a { margin-left: 16px; }
code { font: 13px var(--font-mono, ui-monospace, monospace); color: var(--gv-muted); background: none; padding: 0; border: 0; }
u { text-decoration: underline wavy var(--gv-avoid); text-decoration-thickness: 1.5px; text-underline-offset: 4px; }
mark { border-radius: 2px; background: color-mix(in oklab, var(--gv-fg) 12%, transparent); color: inherit; }
</style>

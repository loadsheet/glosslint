<script setup lang="ts">
// A glossary file to read: every entry open, the field names in a faint gutter on the left, and two columns when there
// is room. The docs page and the playground tab mount it, each with its own source field in the top bar. The title row
// under it holds the search and stays at the top while you scroll.
import type { GlossaryProblem } from '../../../src/glossary-text.ts'
import type { Term } from '../../../src/types.ts'
import { isBlocking, type LoadedGlossary, originOf, ruleHints, score, slugOf } from '~/glossary-viewer/model'
import type { MessageItem, SourceMessage } from '~/glossary-viewer/source'
import { useElementBounding } from '@vueuse/core'

const props = withDefaults(defineProps<{
  /** Prefixes the ids of entries, so two viewers on one page link to their own. */
  id: string
  /** Nothing to read yet: only the `source` slot shows. */
  glossary?: LoadedGlossary
  /** Shown instead of the glossary, such as why a link didn't load. */
  message?: SourceMessage
  busy?: boolean
  /** `blocking` shows only the problems that leave no terms; `all` shows every problem `glosslint doctor` reports. */
  problems?: 'all' | 'blocking'
  /** Problem lines become buttons, as in an editor that can go to the line. */
  problemsClickable?: boolean
}>(), { problems: 'all' })

const emit = defineEmits<{
  problem: [problem: GlossaryProblem]
  pick: [item: MessageItem]
}>()

defineSlots<{
  /** The left of the top bar: a URL field, a file path. */
  source?: () => unknown
  /** Beside the title, such as a share button. */
  actions?: () => unknown
}>()

// The title row draws its bottom line only while it is stuck and the list scrolls under it: the bar then sits lower
// than the empty marker that stays where the bar started.
const { top: markTop } = useElementBounding(useTemplateRef('mark'))
const { top: barTop } = useElementBounding(useTemplateRef('bar'))
const stuck = computed(() => barTop.value - markTop.value > 0.5)

const query = ref('')
const rulesOpen = ref(false)
const q = computed(() => query.value.trim().toLowerCase())

const shownProblems = computed(() => (props.glossary?.problems ?? []).filter(problem => props.problems === 'all' || isBlocking(problem)))
const hints = computed(() => props.glossary ? ruleHints(props.glossary) : {})
const rules = computed(() => {
  if (!props.glossary) return []
  const { fields, extra } = props.glossary
  return (['Presets', 'Allow', 'Casing'] as const).filter(name => fields[name]).map(name => ({
    name,
    value: fields[name]!,
    more: name === 'Presets' && extra.length ? `+${extra.length}` : '',
    hint: hints.value[name],
  }))
})

// More than 40 terms read better under their first letter.
const groups = computed(() => {
  const own = props.glossary?.own ?? []
  if (own.length <= 40) return [{ letter: '', terms: own }]
  const byLetter = new Map<string, Term[]>()
  for (const term of own) {
    const letter = term.term[0]!.toUpperCase()
    byLetter.set(letter, [...byLetter.get(letter) ?? [], term])
  }
  return [...byLetter].map(([letter, terms]) => ({ letter, terms }))
})

const hits = computed(() => {
  if (!q.value || !props.glossary) return []
  const { own, extra } = props.glossary
  return [...own.map(term => ({ term, own: 1 })), ...extra.map(term => ({ term, own: 0 }))]
    .map(hit => ({ ...hit, score: score(hit.term, q.value) }))
    .filter(hit => hit.score)
    .sort((a, b) => b.score - a.score || b.own - a.own || a.term.term.localeCompare(b.term.term, 'en', { sensitivity: 'base' }))
})

/** `text` cut where the query matches, to mark it. */
function marked(text: string): { text: string, hit?: boolean }[] {
  const at = q.value ? text.toLowerCase().indexOf(q.value) : -1
  if (at < 0) return [{ text }]
  return [{ text: text.slice(0, at) }, { text: text.slice(at, at + q.value.length), hit: true }, { text: text.slice(at + q.value.length) }]
}

const entryId = (term: Term) => `${props.id}-${slugOf(term.term)}`

function clearQuery(event: KeyboardEvent) {
  if (!query.value) return
  event.preventDefault()
  query.value = ''
}
</script>

<template>
  <div class="gv" :class="{ 'is-busy': busy }">
    <div v-if="$slots.source" class="gv-top">
      <div class="gv-in">
        <slot name="source" />
      </div>
    </div>

    <div v-if="glossary && !message" ref="mark" aria-hidden="true" />
    <div v-if="glossary && !message" ref="bar" class="gv-bar" :class="{ 'is-stuck': stuck }">
      <div class="gv-in">
        <div class="gv-bar-row">
          <h1 class="gv-title">{{ glossary.title || 'Glossary' }} <span class="gv-muted">{{ glossary.own.length || '' }}</span></h1>
          <div v-if="$slots.actions" class="gv-actions">
            <slot name="actions" />
          </div>
          <input
            :id="`${id}-q`"
            v-model="query"
            class="gv-q"
            type="search"
            placeholder="Search"
            aria-label="Search terms"
            autocomplete="off"
            spellcheck="false"
            @keydown.esc="clearQuery"
          >
        </div>
      </div>
    </div>

    <div class="gv-in gv-out" :aria-busy="busy || undefined">
      <div v-if="message" class="gv-head gv-msg" role="status">
        <p class="gv-msg-1">{{ message.title }}</p>
        <p v-if="message.detail || message.link" class="gv-hint">
          {{ message.detail }}
          <template v-if="message.link"> <NuxtLink :to="message.link.to">{{ message.link.text }}</NuxtLink>.</template>
        </p>
        <ul v-if="message.items?.length" class="gv-pick">
          <li v-for="item in message.items.slice(0, 20)" :key="item.href">
            <a :href="item.href" @click.prevent="emit('pick', item)">{{ item.text }}</a>
          </li>
          <li v-if="message.items.length > 20" class="gv-muted">+{{ message.items.length - 20 }}</li>
        </ul>
      </div>

      <template v-else-if="glossary && !q">
        <header v-if="glossary.intro || shownProblems.length || rules.length" class="gv-head">
          <p v-if="glossary.intro" class="gv-lede"><GlossaryText :text="glossary.intro" /></p>
          <dl v-if="shownProblems.length" class="gv-rows gv-problems">
            <template v-for="(problem, index) in shownProblems" :key="index">
              <dt>{{ problem.line }}</dt>
              <dd>
                <button v-if="problemsClickable" type="button" @click="emit('problem', problem)">{{ problem.why }}<template v-if="glossary.blocked"> {{ problem.fix }}</template></button>
                <template v-else>{{ problem.why }}<template v-if="glossary.blocked"> {{ problem.fix }}</template></template>
              </dd>
            </template>
          </dl>
          <template v-if="rules.length">
            <button type="button" class="gv-more" :aria-expanded="rulesOpen" :aria-controls="`${id}-rules`" @click="rulesOpen = !rulesOpen">File rules</button>
            <dl v-show="rulesOpen" :id="`${id}-rules`" class="gv-rows gv-rules">
              <template v-for="rule in rules" :key="rule.name">
                <dt>{{ rule.name }}</dt>
                <dd>
                  {{ rule.value }} <span v-if="rule.more" class="gv-muted">{{ rule.more }}</span>
                  <p v-if="rule.hint" class="gv-hint">{{ rule.hint }}</p>
                </dd>
              </template>
            </dl>
          </template>
        </header>

        <section v-for="group in groups" :key="group.letter" class="gv-group">
          <h2 v-if="group.letter" class="gv-letter">{{ group.letter }}</h2>
          <ol class="gv-list">
            <li v-for="term in group.terms" :id="entryId(term)" :key="term.term" class="gv-e">
              <GlossaryViewerEntry :term="term" :glossary="glossary" :href="`#${entryId(term)}`" :level="group.letter ? 3 : 2" :marked="marked" />
            </li>
          </ol>
        </section>
      </template>

      <template v-else-if="glossary">
        <ol v-if="hits.length" class="gv-list">
          <li v-for="hit in hits.slice(0, 30)" :id="entryId(hit.term)" :key="hit.term.term" class="gv-e">
            <GlossaryViewerEntry :term="hit.term" :glossary="glossary" :href="`#${entryId(hit.term)}`" :level="2" :marked="marked" :origin="originOf(hit.term)" />
          </li>
        </ol>
        <p v-if="hits.length > 30" class="gv-foot">+{{ hits.length - 30 }}</p>
        <p v-if="!hits.length" class="gv-foot">Nothing for “{{ query.trim() }}”</p>
      </template>
    </div>
  </div>
</template>

<style scoped>
/* One grid at every width: field names right-aligned in a gutter, then the headword and every value on one left edge. */
.gv {
  --gv-fg: var(--ui-text-highlighted);
  --gv-muted: var(--ui-text-muted);
  --gv-line: var(--ui-border);
  --gv-accent: var(--gl-cyan-text, var(--ui-primary));
  --gv-avoid: var(--gl-coral, var(--ui-error));
  container-type: inline-size;
  color: var(--gv-fg);
  font-size: 15px;
  line-height: 1.5;
}

.gv :deep(p) { margin: 0; text-wrap: pretty; }
/* Comark's wrapper stays out of the layout, so a rendered text flows inline like the plain text it replaces. */
.gv :deep(.comark-content) { display: contents; }
.gv :deep(.comark-content code) { padding: 0 4px; border-radius: 4px; background: var(--ui-bg-elevated); font: .9em var(--font-mono, ui-monospace, monospace); }
.gv :focus-visible { outline: 2px solid var(--gv-accent); outline-offset: 2px; border-radius: 4px; }

.gv-in { max-width: 744px; margin: 0 auto; padding: 0 16px; }
.gv-top .gv-in { padding-block: 12px; }
/* The title row: 61px tall with its border, which the sticky letters and the entries' scroll margin count on. */
.gv-bar {
  position: sticky;
  top: var(--gv-top, 0);
  z-index: 2;
  background: var(--ui-bg);
  border-bottom: 1px solid transparent;
  transition: border-color .15s ease-out;
}
.gv-bar.is-stuck { border-bottom-color: var(--gv-line); }
/* Title, count and actions share one baseline; the search box centers in the row. */
.gv-bar-row { display: flex; align-items: baseline; gap: 16px; padding: 12px 0 12px 92px; }
.gv-actions { display: flex; align-items: baseline; gap: 4px; }
.gv-q {
  flex: 0 1 220px;
  min-width: 120px;
  align-self: center;
  margin-left: auto;
  height: 36px;
  padding: 0 12px;
  border: 1px solid var(--gv-line);
  border-radius: 8px;
  background: none;
  color: inherit;
  font: inherit;
}
.gv-q:focus { border-color: var(--gv-accent); outline: 0; }
.gv-q::placeholder { color: var(--gv-muted); }

.gv-out { padding-bottom: 48px; transition: opacity .15s ease-out; }
.gv.is-busy .gv-out { opacity: .5; }
.gv-muted { color: var(--gv-muted); font-weight: 400; }

.gv-head, .gv-e { display: grid; grid-template-columns: 80px minmax(0, 1fr); column-gap: 12px; align-content: start; }
.gv-head > *, .gv-e > :deep(.gv-hw) { grid-column: 2; }
.gv :deep(.gv-rows) { display: grid; grid-column: 1 / -1; grid-template-columns: subgrid; row-gap: 6px; align-items: baseline; margin: 6px 0 0; }
.gv :deep(.gv-rows:empty) { display: none; }
.gv :deep(.gv-rows dt) { grid-column: 1; text-align: right; white-space: nowrap; font-size: 13px; color: var(--gv-muted); }
.gv :deep(.gv-rows dd) { grid-column: 2; margin: 0; min-width: 0; overflow-wrap: anywhere; }
.gv :deep(.gv-rows a) {
  color: inherit;
  text-decoration: underline color-mix(in oklab, var(--gv-muted) 55%, transparent);
  text-decoration-thickness: 1px;
  text-underline-offset: 3px;
}
.gv :deep(.gv-rows a:hover) { color: var(--gv-accent); text-decoration-color: currentColor; }

/* Field names stay faint until you point at their entry. Touch screens keep them readable. */
@media (hover: hover) {
  .gv-e :deep(dt) { opacity: .4; transition: opacity .15s ease-out; }
  .gv-e:is(:hover, :focus-within) :deep(dt) { opacity: 1; }
}

.gv-head { padding: 20px 0 12px; }
.gv-title { min-width: 0; margin: 0; font-size: 24px; font-weight: 600; line-height: 1.25; letter-spacing: -0.01em; }
.gv-title .gv-muted { margin-left: 4px; font-size: 15px; font-variant-numeric: tabular-nums; }
.gv-lede { font-size: 16px; }
.gv-problems { margin-top: 10px !important; }
.gv-problems dt { font-variant-numeric: tabular-nums; }
.gv-problems dd { color: var(--gv-avoid); }
.gv-problems button { padding: 0; border: 0; background: none; color: inherit; font: inherit; text-align: start; cursor: pointer; }
.gv-problems button:hover { text-decoration: underline; text-underline-offset: 3px; }
.gv-more {
  justify-self: start;
  margin-top: 10px;
  padding: 0;
  border: 0;
  background: none;
  font-size: 13px;
  color: var(--gv-muted);
  cursor: pointer;
}
.gv-more::after {
  content: "";
  display: inline-block;
  width: 5px;
  height: 5px;
  margin: 0 0 2px 7px;
  border: solid currentColor;
  border-width: 0 1.5px 1.5px 0;
  transform: rotate(45deg);
  transition: transform .15s ease-out;
}
.gv-more[aria-expanded="true"]::after { transform: translateY(2px) rotate(-135deg); }
.gv-more:hover { color: var(--gv-fg); }
.gv-rules { row-gap: 10px !important; margin-top: 10px !important; }
.gv-hint { max-width: 56ch; margin-top: 2px !important; font-size: 13px; line-height: 1.45; color: var(--gv-muted); }
.gv-hint a { color: inherit; text-decoration: underline; text-underline-offset: 3px; }

.gv-msg-1 { font-size: 16px; }
.gv-pick { display: grid; row-gap: 6px; margin: 10px 0 0; padding: 0; list-style: none; font: 14px var(--font-mono, ui-monospace, monospace); }
.gv-pick a {
  color: inherit;
  text-decoration: underline color-mix(in oklab, var(--gv-muted) 55%, transparent);
  text-decoration-thickness: 1px;
  text-underline-offset: 3px;
}
.gv-pick a:hover { color: var(--gv-accent); text-decoration-color: currentColor; }

.gv-list { margin: 0; padding: 0; list-style: none; }
.gv-e { padding: 20px 0; scroll-margin-top: calc(var(--gv-top, 0px) + 72px); }
.gv-foot { margin-top: 20px !important; padding-left: 92px; font-size: 14px; color: var(--gv-muted); font-variant-numeric: tabular-nums; }
.gv-letter {
  position: sticky;
  top: calc(var(--gv-top, 0px) + 61px);
  z-index: 1;
  margin: 0;
  padding: 16px 0 6px 92px;
  background: var(--ui-bg);
  font-size: 13px;
  font-weight: 600;
  color: var(--gv-muted);
}

/* Narrow: no gutter. Each field name sits above its value, like a form label. */
@container (max-width: 559px) {
  .gv-head, .gv-e { grid-template-columns: minmax(0, 1fr); }
  .gv-head > *, .gv-e > :deep(.gv-hw) { grid-column: 1; }
  .gv :deep(.gv-rows) { grid-template-columns: minmax(0, 1fr); row-gap: 0; margin-top: 2px; }
  .gv :deep(.gv-rows dt) { margin-top: 10px; text-align: left; font-size: 12px; line-height: 1.3; }
  .gv :deep(.gv-rows dd) { grid-column: 1; }
  .gv-e :deep(dt) { opacity: 1; }
  .gv .gv-problems { grid-template-columns: auto minmax(0, 1fr); column-gap: 8px; row-gap: 4px; }
  .gv .gv-problems dt { margin-top: 0; font-size: 13px; line-height: inherit; }
  .gv .gv-problems dd { grid-column: 2; }
  .gv .gv-rules dt:first-child { margin-top: 0; }
  .gv-foot, .gv-letter { padding-left: 0; }
  .gv-bar-row { padding-left: 0; }
  .gv-title { font-size: 20px; }
  .gv-q { font-size: 16px; }
}

/* Wide: two columns, entries running down the first and then the second, like a printed dictionary. */
@container (min-width: 1100px) {
  .gv-in { max-width: 1320px; }
  .gv-list { columns: 2; column-gap: 64px; }
  .gv-e { break-inside: avoid; }
}
</style>

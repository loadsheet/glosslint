<script setup lang="ts">
// The /viewer page: paste a GitHub repo or a glossary.md link and read the glossary with your team. A repo's glossary
// goes into the address as `?repo=owner/repo` or `?repo=owner/repo/folder`, any other link as `?url=`, so the address
// opens the same glossary. With neither, the page waits for a link and offers the basic example. A pasted or dropped
// file opens without an address: its text stays in the tab's sessionStorage, so a private glossary never leaves the
// browser and a reload keeps it. Share link copies a link that carries the text, compressed, in its #fragment.
import type { ComponentPublicInstance } from 'vue'
import { type GlossarySource, type LoadedGlossary, loadGlossary } from '~/glossary-viewer/model'
// doctor-disable-next-line vueuse/no-nuxt-auto-import-collision -- aliased to useWebStorage, so it can't shadow an auto-import
import { computedAsync, type StorageLike, unrefElement, useClipboard, useEventListener, useMediaQuery, useStorage as useWebStorage, useTimeoutFn } from '@vueuse/core'
import { pack, unpack } from '~/glossary-viewer/share'
import { type MessageItem, readGitHubFile, type Resolved, resolveSource, type SourceMessage } from '~/glossary-viewer/source'

const DEMO = 'words-with-agents/glosslint/examples/basic'
const TITLE = 'GLOSSLINT_G001'
const PASTED = 'glosslint:viewer:pasted'

const route = useRoute()
const router = useRouter()

const text = (value: unknown) => typeof value === 'string' ? value.trim() : ''
const queried = () => text(route.query.repo) || text(route.query.url)

const input = useTemplateRef<HTMLInputElement>('input')
// The whole viewer takes a dropped file, so a second file replaces an open one even while the field is hidden.
const viewer = useTemplateRef<ComponentPublicInstance>('viewer')
const viewerEl = () => unrefElement(viewer)
const field = ref(queried())
const loaded = ref('')
const glossary = shallowRef<LoadedGlossary>()
const message = ref<SourceMessage>()
const busy = ref(false)
const pasted = ref(false)
// The server, or a browser that blocks site data, keeps nothing: the glossary still opens and shares, and a reload
// starts empty.
const nowhere: StorageLike = { getItem: () => null, setItem: () => {}, removeItem: () => {} }
function tabStorage(): StorageLike {
  try {
    // useSessionStorage() reads window.sessionStorage without a guard, and that read throws where site data is blocked.
    // doctor-disable-next-line vueuse/prefer-use-storage -- the guarded read hands the storage to useStorage() below
    return import.meta.client ? window.sessionStorage : nowhere
  }
  catch {
    return nowhere
  }
}
const storage = tabStorage()
// A write that fails, as when sessionStorage is full, drops the old text, so a reload starts empty instead of showing
// the wrong glossary.
const kept = useWebStorage<string | null>(PASTED, null, storage, {
  initOnMounted: true,
  writeDefaults: false,
  flush: 'sync',
  onError: () => storage.removeItem(PASTED),
})
// `legacy` copies through a hidden textarea where the Clipboard API is missing, as on a page opened over plain http.
const { copy, copied } = useClipboard({ copiedDuring: 2000, legacy: true })
// Only a drag that carries files is ours; a dragged word still drops into the search box. Every browser lists 'Files'
// in the types during the drag, while VueUse's useDropZone skips its type check in Safari.
const dragging = shallowRef(false)
const carriesFiles = (event: DragEvent) => !!event.dataTransfer?.types.includes('Files')
useEventListener(viewerEl, 'dragover', (event: DragEvent) => {
  if (!carriesFiles(event)) return
  event.preventDefault()
  dragging.value = true
})
useEventListener(viewerEl, 'dragleave', (event: DragEvent) => {
  if (!viewerEl()?.contains(event.relatedTarget instanceof Node ? event.relatedTarget : null)) dragging.value = false
})
useEventListener(viewerEl, 'drop', (event: DragEvent) => {
  if (!carriesFiles(event)) return
  event.preventDefault()
  dragging.value = false
  const file = event.dataTransfer?.files[0]
  if (file) void openFile(file)
})
const pastedText = shallowRef('')
const here = useRequestURL()
// Built ahead of the click: Safari only lets the clipboard write happen inside the click itself. Until the link for
// the glossary on screen is ready, there is none, so the button never copies the previous one.
const shareable = computedAsync(async () => {
  const text = pastedText.value
  return { text, link: text && `${here.origin}${here.pathname}#g=${await pack(text)}` }
}, { text: '', link: '' })
const shareLink = computed(() => shareable.value.text === pastedText.value ? shareable.value.link : '')
let runs = 0
let loadedQuery: { repo?: string, url?: string } = {}

// The bare /viewer centres the field under a heading. A shared link, loading or not, keeps the field in the top row,
// so it never flashes the centred page first.
const hero = computed(() => !glossary.value && !queried())
const fileLink = computed(() => field.value === loaded.value ? glossary.value?.source?.href : undefined)

const withoutScheme = (href: string) => href.replace(/^https:\/\//, '')

function remember(text?: string) {
  kept.value = text || null
}

function accept(text: string, source?: GlossarySource, what = 'file') {
  const next = loadGlossary(text, source)
  if (next.problems.some(problem => problem.code === TITLE)) {
    message.value = { title: `This ${what} isn’t a glossary`, detail: 'A glossary starts with # Glossary.' }
    return false
  }
  glossary.value = next
  message.value = undefined
  input.value?.blur()
  return true
}

function show(result: Resolved) {
  if ('message' in result) {
    message.value = result.message
    return
  }
  if (!accept(result.text, result.source)) return
  pasted.value = false
  remember()
  const { short, href } = result.source
  field.value = loaded.value = short ?? withoutScheme(href)
  loadedQuery = short ? { repo: short } : { url: loaded.value }
  address(loadedQuery)
}

function address(query: { repo?: string, url?: string }) {
  if (route.query.repo === query.repo && route.query.url === query.url) return
  const { repo: _repo, url: _url, ...rest } = route.query
  void router.replace({ query: { ...rest, ...query } })
}

// A slow answer dims the page after 200ms; a fast one never flickers.
let slowRun = 0
const slow = useTimeoutFn(() => slowRun === runs && (busy.value = true), 200, { immediate: false })
async function run(read: () => Promise<Resolved>) {
  const current = slowRun = ++runs
  slow.start()
  try {
    const result = await read()
    if (current === runs) show(result)
  }
  finally {
    if (current === runs) {
      slow.stop()
      busy.value = false
    }
  }
}

function open() {
  const value = field.value.trim()
  if (value) void run(() => resolveSource(value))
}

function demo() {
  field.value = DEMO
  open()
}

const pick = ({ file }: MessageItem) => file && run(() => readGitHubFile(file))

// A link is one line. More than one line, or a Markdown heading, is the file itself.
const isFile = (text: string) => /\n|^#{1,6}\s/.test(text.trim())

// Opens a pasted or dropped file. An answer still on its way for a link is dropped, so it can't replace it.
function openText(text: string) {
  runs++
  busy.value = false
  if (!accept(text, undefined, 'text')) return
  pasted.value = true
  pastedText.value = text
  remember(text)
  field.value = loaded.value = ''
  loadedQuery = {}
  address({})
}

// Pasting is the whole gesture: a link loads without Enter, and a file opens as it is. The field would join a
// file's lines into one, so the paste never reaches it.
// A pasted link reaches the field after the paste event, so it opens on the next task.
const openSoon = useTimeoutFn(open, 0, { immediate: false })
function onPaste(event: ClipboardEvent) {
  const text = event.clipboardData?.getData('text/plain') ?? ''
  if (!isFile(text)) return void openSoon.start()
  event.preventDefault()
  openText(text)
}

async function openFile(file: File) {
  const current = ++runs
  busy.value = false
  const text = await file.text()
  if (current === runs) openText(text)
}

const sharedIn = (hash: string) => queried() ? undefined : hash.match(/^#g=([\w-]+)$/)?.[1]

// Opens a shared link once, then drops the fragment, so × and a reload behave as after a paste.
async function openShared(packed: string) {
  const current = ++runs
  const text = await unpack(packed).catch(() => '')
  if (current !== runs) return
  void router.replace({ query: route.query, hash: '' })
  if (text) openText(text)
  else message.value = { title: 'This link is cut short', detail: 'Part of the glossary is missing from the link.' }
}

// Settles on what is on screen: an answer still on its way is dropped, so it can't replace the page or its address.
function settle() {
  runs++
  busy.value = false
  message.value = undefined
  field.value = loaded.value
}

// Escape goes back to what is on screen, and the address follows, so a reload doesn't bring a dismissed link back.
function dismiss() {
  settle()
  address(glossary.value ? loadedQuery : {})
}

// Open and See a demo turn into a spinner or go disabled while a link loads. When a key pressed them, focus moves to
// the field so Escape still cancels. A tap leaves it alone: the field would open the keyboard.
function keepFocus(event: MouseEvent) {
  if (event.detail === 0) input.value?.focus({ preventScroll: true })
}

function clear() {
  glossary.value = undefined
  loaded.value = ''
  pasted.value = false
  remember()
  settle()
}

// The address drives the page: a link opens its glossary, the bare /viewer empties it. `show()` writes the
// address of what it loaded, which matches `loaded` and reads nothing again.
function follow(value: string) {
  if (!value) return pasted.value ? settle() : clear()
  if (value === loaded.value) return settle()
  field.value = value
  busy.value = true
  open()
}

// With a mouse, the centred field takes focus; on touch the keyboard would cover the page.
const finePointer = useMediaQuery('(pointer: fine)')
function focusHero() {
  if (hero.value && finePointer.value) input.value?.focus({ preventScroll: true })
}

onMounted(() => {
  // A shared link skips the first `follow('')`, which would clear the glossary kept in the tab before the link opens.
  const packed = sharedIn(route.hash)
  if (kept.value && !queried() && !packed) openText(kept.value)
  watch(queried, follow, { immediate: !packed })
  if (packed) void openShared(packed)
  // A shared link opened in a tab already on /viewer changes only the fragment.
  watch(() => route.hash, (hash) => {
    const next = sharedIn(hash)
    if (next) void openShared(next)
  })
  watch(hero, now => now && nextTick(focusHero))
  focusHero()
})
</script>

<template>
  <GlossaryViewer id="viewer" ref="viewer" class="glossary-url-viewer not-prose" :class="{ 'is-hero': hero, 'is-dragging': dragging }" :glossary="glossary" :message="message" :busy="busy" problems="blocking" @pick="pick">
    <template v-if="pasted && glossary && !message" #actions>
      <button type="button" class="gv-action" :disabled="!shareLink" @click="copy(shareLink)">
        <UIcon :name="copied ? 'i-lucide-check' : 'i-lucide-link'" class="gv-action-icon" />
        <span class="gv-action-label" aria-live="polite">{{ copied ? 'Copied' : 'Share link' }}</span>
      </button>
      <button type="button" class="gv-action" @click="clear()">
        <UIcon name="i-lucide-rotate-ccw" class="gv-action-icon" />
        <span class="gv-action-label">Clear</span>
      </button>
    </template>
    <template v-if="!(pasted && glossary && !message)" #source>
      <h1 v-if="!glossary" :class="hero ? 'gv-hero-title' : 'sr-only'">Open a glossary</h1>
      <p v-if="hero" id="viewer-hint" class="gv-hero-hint">Paste a GitHub repo, a glossary.md link, or the file itself.</p>
      <div class="gv-field">
        <input
          ref="input"
          v-model="field"
          class="gv-url"
          type="text"
          inputmode="url"
          enterkeyhint="go"
          aria-label="GitHub repo, glossary.md URL, or the glossary itself"
          :aria-describedby="hero ? 'viewer-hint' : undefined"
          placeholder="owner/repo, a link, or the file"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          :aria-busy="busy || undefined"
          @focus="input?.select()"
          @keydown.enter="open"
          @keydown.esc.prevent="dismiss"
          @paste="onPaste"
        >
        <span v-if="busy" class="gv-end gv-spin" aria-hidden="true" />
        <a
          v-else-if="fileLink"
          class="gv-end"
          :href="fileLink"
          target="_blank"
          rel="noreferrer"
          :title="fileLink"
          aria-label="Open the file"
        >↗</a>
        <button v-else-if="hero || field.trim()" type="button" class="gv-end" aria-label="Open" :disabled="!field.trim()" @click="keepFocus($event); open()">
          →
        </button>
      </div>
      <button v-if="!glossary && !message" type="button" class="gv-demo" :disabled="busy" @click="keepFocus($event); demo()">
        See a demo
      </button>
      <p v-if="hero" class="gv-private">
        <UIcon name="i-lucide-lock" /> Pasted text stays in your browser.
      </p>
    </template>
  </GlossaryViewer>
</template>

<style scoped>
.glossary-url-viewer {
  --gv-top: var(--ui-header-height, 64px);
}

.gv-field { position: relative; }

.gv-url {
  width: 100%;
  height: 36px;
  padding: 0 36px 0 12px;
  border: 1px solid var(--ui-border);
  border-radius: 8px;
  background: none;
  color: inherit;
  font: 14px var(--font-mono, ui-monospace, monospace);
  text-overflow: ellipsis;
  transition: border-color .15s ease-out;
}
.gv-url:focus { border-color: var(--gl-cyan-text, var(--ui-primary)); outline: 0; }
.gv-url::placeholder { color: var(--ui-text-muted); }
.is-dragging .gv-url { border-color: var(--gl-cyan-text, var(--ui-primary)); box-shadow: var(--gl-glow-ring); }

/* Beside the title of a pasted glossary: copy a link that carries it, or clear it and paste another. Quiet text
   buttons, so the title stays the loudest thing in the row. */
.gv-action {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 8px;
  border: 0;
  border-radius: 6px;
  background: none;
  color: var(--ui-text-muted);
  font-family: inherit;
  font-size: 13px;
  font-weight: 500;
  line-height: 20px;
  cursor: pointer;
  transition-property: color, background-color, transform;
  transition-duration: .15s;
  transition-timing-function: ease-out;
}
/* A 40px tall target around the 28px button. */
.gv-action::before { content: ""; position: absolute; inset: -6px 0; }
.gv-action-icon { width: 14px; height: 14px; }
.gv-action:hover:not(:disabled) { background: var(--ui-bg-elevated); color: var(--ui-text-highlighted); }
.gv-action:active:not(:disabled) { transform: scale(.96); }
.gv-action:focus-visible { outline: 2px solid var(--ui-border-inverted); outline-offset: 2px; }
.gv-action:disabled { opacity: .5; cursor: default; }
/* On a phone the row also holds the search box, so the buttons keep only their icons; the labels stay for screen readers. */
@container (max-width: 559px) {
  .gv-action { padding: 4px 7px; }
  .gv-action-label { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
}

/* One slot at the end of the field: open the file, open what you typed, or wait. */
.gv-end {
  position: absolute;
  inset: 0 0 0 auto;
  display: grid;
  place-items: center;
  width: 36px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--ui-text-muted);
  font: inherit;
  text-decoration: none;
  cursor: pointer;
  transition: color .15s ease-out;
}
.gv-end:hover:not(:disabled) { color: var(--ui-text-highlighted); }
.gv-end:disabled { opacity: .5; cursor: default; }
.gv-end:focus-visible { outline: 2px solid var(--gl-cyan-text, var(--ui-primary)); outline-offset: -4px; border-radius: 8px; }

.gv-spin::after {
  content: "";
  width: 14px;
  height: 14px;
  border: 1.5px solid currentColor;
  border-right-color: transparent;
  border-radius: 50%;
  animation: gv-spin .8s linear infinite;
}
@keyframes gv-spin { to { transform: rotate(1turn); } }
@media (prefers-reduced-motion: reduce) {
  .gv-spin::after { content: "→"; width: auto; height: auto; border: 0; opacity: .5; animation: none; }
}

.gv-demo {
  position: relative;
  margin-top: 10px;
  padding: 4px 12px;
  border: 1px solid var(--ui-border);
  border-radius: 999px;
  background: none;
  color: var(--ui-text-muted);
  font-size: 13px;
  cursor: pointer;
  transition: color .15s ease-out, border-color .15s ease-out, opacity .15s ease-out;
}
.gv-demo:hover:not(:disabled) { color: var(--ui-text-highlighted); border-color: var(--ui-border-accented); }
.gv-demo:disabled { opacity: .5; cursor: default; }
.gv-demo:focus-visible { outline: 2px solid var(--gl-cyan-text, var(--ui-primary)); outline-offset: 2px; }

.glossary-url-viewer .gv-private {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  margin: 16px 0 0;
  color: var(--ui-text-muted);
  font-size: 13px;
}

/* The bare /viewer: one centred column, the field a little above the middle of the screen. */
.is-hero :deep(.gv-in) { max-width: 592px; }
.is-hero :deep(.gv-top) { padding-top: max(40px, calc((100svh - var(--gv-top)) * .42 - 125px)); }
.is-hero :deep(.gv-out) { min-height: 40svh; }
.is-hero :deep(.gv-msg) { display: block; padding: 4px 0 0; }
.is-hero :deep(.gv-msg-1) { font-size: 15px; }

.gv-hero-title {
  margin: 0;
  font-size: 28px;
  font-weight: 600;
  line-height: 1.2;
  letter-spacing: -0.01em;
  text-align: center;
  text-wrap: balance;
}
.glossary-url-viewer .gv-hero-hint {
  margin: 8px 0 24px;
  color: var(--ui-text-muted);
  text-align: center;
  text-wrap: balance;
}
.is-hero .gv-url {
  height: 48px;
  padding: 0 44px 0 14px;
  border-color: var(--ui-border-accented);
  border-radius: 12px;
  background: var(--ui-bg-elevated);
  font-size: 16px;
}
.is-hero .gv-url:focus { border-color: var(--gl-cyan-text, var(--ui-primary)); box-shadow: var(--gl-glow-ring); }
.is-hero .gv-end { width: 44px; }
.is-hero .gv-demo {
  display: block;
  height: 32px;
  margin: 14px auto 0;
  padding: 0 14px;
}

@container (max-width: 559px) {
  .gv-url { font-size: 16px; }
  .is-hero :deep(.gv-top) { padding-top: 56px; }
  .gv-hero-title { font-size: 24px; }
  /* A 44px tap target around the 32px chip. */
  .is-hero .gv-demo::before { content: ""; position: absolute; inset: -6px 0; }
}
</style>

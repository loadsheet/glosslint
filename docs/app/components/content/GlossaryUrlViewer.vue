<script setup lang="ts">
// The /viewer page: paste a GitHub repo or a glossary.md link and read the glossary with your team. A repo's glossary
// goes into the address as `?repo=owner/repo` or `?repo=owner/repo/folder`, any other link as `?url=`, so the address
// opens the same glossary. With neither, the page waits for a link and offers the basic example.
import { type LoadedGlossary, loadGlossary } from '~/glossary-viewer/model'
import { type MessageItem, readGitHubFile, type Resolved, resolveSource, type SourceMessage } from '~/glossary-viewer/source'

const DEMO = 'onmax/glosslint/examples/basic'
const TITLE = 'GLOSSLINT_G001'

const route = useRoute()
const router = useRouter()

const field = ref('')
const loaded = ref('')
const glossary = shallowRef<LoadedGlossary>()
const message = ref<SourceMessage>()
const busy = ref(false)
let runs = 0

const withoutScheme = (href: string) => href.replace(/^https:\/\//, '')

function show(result: Resolved) {
  if ('message' in result) {
    message.value = result.message
    return
  }
  const next = loadGlossary(result.text, result.source)
  if (next.problems.some(problem => problem.code === TITLE)) {
    message.value = { title: 'This file isn’t a glossary', detail: 'A glossary starts with # Glossary.' }
    return
  }
  glossary.value = next
  message.value = undefined
  const { short, href } = result.source
  field.value = loaded.value = short ?? withoutScheme(href)
  const query = short ? { repo: short } : { url: loaded.value }
  if (route.query.repo !== query.repo || route.query.url !== query.url) {
    const { repo: _repo, url: _url, ...rest } = route.query
    void router.replace({ query: { ...rest, ...query } })
  }
}

// A slow answer dims the page after 200ms; a fast one never flickers.
async function run(read: () => Promise<Resolved>) {
  const current = ++runs
  const slow = setTimeout(() => current === runs && (busy.value = true), 200)
  try {
    const result = await read()
    if (current === runs) show(result)
  }
  finally {
    clearTimeout(slow)
    if (current === runs) busy.value = false
  }
}

function open() {
  const input = field.value.trim()
  if (input) void run(() => resolveSource(input))
}

function demo() {
  field.value = DEMO
  open()
}

const pick = (item: MessageItem) => item.file && run(() => readGitHubFile(item.file!))

function restore() {
  field.value = loaded.value
}

// Pasting is the whole gesture: the link loads without Enter.
function onPaste() {
  setTimeout(open)
}

const text = (value: unknown) => typeof value === 'string' ? value.trim() : ''
const queried = () => text(route.query.repo) || text(route.query.url)

// Settles on what is on screen: an answer still on its way is dropped, so it can't replace the page or its address.
function settle() {
  runs++
  busy.value = false
  message.value = undefined
  field.value = loaded.value
}

function clear() {
  glossary.value = undefined
  loaded.value = ''
  settle()
}

// The address drives the page: a link opens its glossary, the bare /viewer empties it. `show()` writes the
// address of what it loaded, which matches `loaded` and reads nothing again.
function follow(input: string) {
  if (!input) return clear()
  if (input === loaded.value) return settle()
  field.value = input
  busy.value = true
  open()
}

onMounted(() => watch(queried, follow, { immediate: true }))
</script>

<template>
  <GlossaryViewer id="viewer" class="glossary-url-viewer not-prose" :glossary="glossary" :message="message" :busy="busy" problems="blocking" @pick="pick">
    <template #source>
      <div class="gv-field">
        <input
          v-model="field"
          class="gv-url"
          type="text"
          inputmode="url"
          enterkeyhint="go"
          aria-label="Glossary URL"
          placeholder="GitHub repo or glossary.md URL"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          :aria-busy="busy || undefined"
          @focus="($event.target as HTMLInputElement).select()"
          @keydown.enter="open"
          @keydown.esc.prevent="restore"
          @paste="onPaste"
        >
        <a
          v-if="glossary?.source && field === loaded"
          class="gv-open"
          :href="glossary.source.href"
          target="_blank"
          rel="noreferrer"
          :title="glossary.source.href"
          aria-label="Open the file"
        >↗</a>
      </div>
      <button v-if="!glossary && !message && !busy" type="button" class="gv-demo" @click="demo">
        See a demo
      </button>
    </template>
    <template #empty>
      <h1 class="sr-only">Glossary viewer</h1>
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
}
.gv-url:focus { border-color: var(--gl-cyan-text, var(--ui-primary)); outline: 0; }
.gv-url::placeholder { color: var(--ui-text-muted); }

.gv-open {
  position: absolute;
  inset: 0 0 0 auto;
  display: grid;
  place-items: center;
  width: 36px;
  color: var(--ui-text-muted);
  text-decoration: none;
}
.gv-open:hover { color: var(--ui-text-highlighted); }

.gv-demo {
  margin-top: 10px;
  padding: 4px 12px;
  border: 1px solid var(--ui-border);
  border-radius: 999px;
  background: none;
  color: var(--ui-text-muted);
  font-size: 13px;
  cursor: pointer;
  transition: color .15s ease-out, border-color .15s ease-out;
}
.gv-demo:hover { color: var(--ui-text-highlighted); border-color: var(--ui-border-accented); }

@container (max-width: 559px) {
  .gv-url { font-size: 16px; }
}
</style>

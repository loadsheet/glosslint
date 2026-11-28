<script setup lang="ts">
// The /viewer page: paste a GitHub repo or a glossary.md link and read the glossary with your team. The loaded link goes
// into `?url=`, so the page's address opens the same glossary. With no link, it shows the basic example.
import example from '../../../../examples/basic/.agents/glossary.md?raw'
import { type LoadedGlossary, loadGlossary } from '~/glossary-viewer/model'
import { type GitHubFile, gitHubSource, type MessageItem, readGitHubFile, type Resolved, resolveSource, type SourceMessage } from '~/glossary-viewer/source'

const EXAMPLE: GitHubFile = { owner: 'onmax', repo: 'glosslint', ref: 'HEAD', path: 'examples/basic/.agents/glossary.md' }
const TITLE = 'GLOSSLINT_G001'

const route = useRoute()
const router = useRouter()

const field = ref('')
const loaded = ref('')
const glossary = shallowRef<LoadedGlossary>(loadGlossary(example, gitHubSource(EXAMPLE)))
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
  field.value = loaded.value = withoutScheme(result.source.href)
  if (route.query.url !== loaded.value) void router.replace({ query: { ...route.query, url: loaded.value } })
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

const pick = (item: MessageItem) => item.file && run(() => readGitHubFile(item.file!))

function restore() {
  field.value = loaded.value
}

// Pasting is the whole gesture: the link loads without Enter.
function onPaste() {
  setTimeout(open)
}

onMounted(() => {
  const url = route.query.url
  if (typeof url !== 'string' || !url) return
  field.value = url
  open()
})
</script>

<template>
  <GlossaryViewer id="viewer" class="glossary-url-viewer not-prose" :glossary="glossary" :message="message" :busy="busy" problems="blocking" @pick="pick">
    <template #source>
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
    </template>
  </GlossaryViewer>
</template>

<style scoped>
.glossary-url-viewer {
  --gv-top: var(--ui-header-height, 64px);
}

.gv-url {
  width: 100%;
  height: 36px;
  padding: 0 12px;
  border: 1px solid var(--ui-border);
  border-radius: 8px;
  background: none;
  color: inherit;
  font: 14px var(--font-mono, ui-monospace, monospace);
}
.gv-url:focus { border-color: var(--gl-cyan-text, var(--ui-primary)); outline: 0; }
.gv-url::placeholder { color: var(--ui-text-muted); }

@container (max-width: 559px) {
  .gv-url { font-size: 16px; }
}
</style>

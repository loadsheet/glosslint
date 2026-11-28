<script setup lang="ts">
// The Glossary tab of /playground: the workspace's .agents/glossary.md as the glossary viewer shows it, following each
// edit. A problem line opens the file in the editor.
import { useWorkspace } from '@vite-hub/ui/workspace'
import { loadGlossary } from '~/glossary-viewer/model'
import { GLOSSARY } from '~/playground/commands'

const { files, show } = useWorkspace()

const glossary = computed(() => loadGlossary(files.value[GLOSSARY] ?? ''))
</script>

<template>
  <div class="pg-glossary">
    <GlossaryViewer id="playground-glossary" :glossary="glossary" problems-clickable @problem="show(GLOSSARY)">
      <template #source>
        <button type="button" class="pg-glossary-path" @click="show(GLOSSARY)">{{ GLOSSARY }}</button>
      </template>
    </GlossaryViewer>
  </div>
</template>

<style scoped>
.pg-glossary {
  height: 100%;
  min-height: 0;
  overflow: auto;
  background: var(--ui-bg);
}

.pg-glossary-path {
  padding: 0;
  border: 0;
  background: none;
  color: var(--ui-text-muted);
  font: 13px var(--font-mono, ui-monospace, monospace);
  cursor: pointer;
}
.pg-glossary-path:hover { color: var(--ui-text-highlighted); text-decoration: underline; text-underline-offset: 3px; }
</style>

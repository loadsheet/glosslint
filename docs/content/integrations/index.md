---
title: Integrations overview
description: Connect your glossary to ESLint, Oxlint, x18n, and the CLI to check JavaScript, TypeScript, Vue, YAML and JSON locales, and Markdown docs.
navigation.order: 1
navigation.title: Overview
icon: i-lucide-plug
---

Every integration reads [`.agents/glossary.md`](/guide/glossary) by default, or a [`defineCorpus`](/guide/corpus) corpus you pass in when you need TypeScript options. Pick the ones that fit your repository.

- **[ESLint](/integrations/eslint).** Checks JS, TS, Vue templates and `<script>`, YAML and JSON locales, comments, and identifiers, with autofixes via `eslint --fix`.
- **[Nuxt](/integrations/nuxt).** The `glosslint/nuxt` module adds glosslint to the ESLint config `@nuxt/eslint` generates, for `.ts`, `.vue`, and the `@nuxtjs/i18n` source locale, with autofixes via `eslint --fix`. It checks the glossary when Nuxt starts.
- **[Oxlint](/integrations/oxlint).** Checks JS, TS, Vue `<script>`, comments, and identifiers via Oxlint's alpha JS plugins without Vue templates or YAML, with autofixes via `oxlint --fix`.
- **[x18n](/integrations/x18n).** Checks source-locale messages and hard-coded strings, fixes messages with `x18n check --fix`, and exports terms through `toX18nGlossary`.
- **[CLI](/integrations/cli).** Checks Markdown, MDX, and plain text files read-only, and repairs `.agents/glossary.md` with `doctor --fix`.

## Typical setups

- **Nuxt.** Add `"glosslint/nuxt"` to `modules` to lint `.ts`, `.vue`, and your source locale through `@nuxt/eslint`, then check docs with the CLI in CI.
- **Vue without Nuxt.** Spread `glosslint()` from `glosslint/eslint` into your flat config, with a parser for your source locale.
- **Oxlint.** Add `"glosslint/oxlint"` to `.oxlintrc.json` for JS and TS, and run the CLI on Markdown docs.
- **x18n.** Wire `glosslint/x18n` and `toX18nGlossary` in `x18n.config.ts` to check source messages and feed translator glossaries.

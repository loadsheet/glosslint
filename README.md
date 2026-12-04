<h1><img src="./.github/assets/banner.svg" alt="glosslint" width="100%"></h1>

<!-- automd:comark-badges packages=glosslint -->

[![npm version](https://comark-ui.onmax.me/badge.svg?source=npm-version&package=glosslint&label=glosslint&icon=npm)](https://www.npmjs.com/package/glosslint)
[![npm downloads](https://comark-ui.onmax.me/badge.svg?source=npm-downloads&package=glosslint&period=month&icon=npm)](https://www.npmjs.com/package/glosslint)
[![CI](https://comark-ui.onmax.me/badge.svg?source=github-actions&repository=words-with-agents%2Fglosslint&workflow=pkg-pr-new.yml&icon=github)](https://github.com/words-with-agents/glosslint/actions/workflows/pkg-pr-new.yml)
[![license: MIT](https://comark-ui.onmax.me/badge.svg?label=license&value=MIT)](./LICENSE)

<!-- /automd -->

[![docs](https://comark-ui.onmax.me/badge.svg?label=docs&value=glosslint.loadsheet.dev)](https://glosslint.loadsheet.dev)

glosslint checks your product's vocabulary against one Markdown file, `.agents/glossary.md`. People and coding agents read that file directly, while ESLint, Oxlint, x18n and the CLI enforce it on code, source-locale messages and docs. Translated messages aren't checked: `toX18nGlossary` hands the terms, with any `translations` and `forms`, to x18n's glossary for translators, and `glosslint export --diglot <locale>` writes a locale's decisions, accepted forms and hints into its diglot glossary. Every finding carries the reason and meaning alongside the fix.

[Docs](https://glosslint.loadsheet.dev) · [Installation](https://glosslint.loadsheet.dev/guide/installation) · [The glossary file](https://glosslint.loadsheet.dev/guide/glossary) · [ESLint](https://glosslint.loadsheet.dev/integrations/eslint) · [Oxlint](https://glosslint.loadsheet.dev/integrations/oxlint) · [x18n](https://glosslint.loadsheet.dev/integrations/x18n) · [CLI](https://glosslint.loadsheet.dev/integrations/cli) · [For agents](https://glosslint.loadsheet.dev/guide/agents)

## The glossary

Write your product's terms in `.agents/glossary.md`. This excerpt comes from the bike-share app in [`examples/basic/.agents/glossary.md`](https://github.com/words-with-agents/glosslint/blob/main/examples/basic/.agents/glossary.md):

<!-- prettier-ignore -->
```md
# Glossary

<!-- Format and checks: https://glosslint.loadsheet.dev/guide/glossary -->

The words the rider app and the help center use.

Presets: tech, inclusive
Allow: check out our, roof rack

## Dock
What: A powered stand where one bike is locked.
How: A station is a group of docks.
Avoid:
- rack: Racks are unpowered.
- bay
Good:
- Return the bike to any dock
Bad:
- Return the bike to any rack
Links:
- [Docks](https://example.com/docs/docks)

## eBike

## Day Pass (DP)
Case: context
```

`eBike` gets `Case: exact` automatically because of its inner capital. `Day Pass (DP)` sets the abbreviation `DP` and enforces Title Case in labels and lowercase in sentences. Every runner reads `.agents/glossary.md` by default. When you need fields such as `skip` or `wholeLabel`, build a corpus with `defineCorpus` and pass it to the runner: `glosslint({ corpus })` in ESLint or x18n, `--corpus <module>` in the CLI.

A monorepo can keep a glossary per folder: a package's `.agents/glossary.md` adds or replaces terms for its own subtree, and `Covers:` extends it to its docs page. `fromGlossaries()` gives each file the merged corpus of the glossaries above it; see [A glossary per folder](https://glosslint.loadsheet.dev/guide/glossary#a-glossary-per-folder).

## Install

```sh
pnpm add -D glosslint
```

glosslint requires Node 22.18 or later. ESLint (`>=9.15.0`), Oxlint (`>=1.94.0`) and `@x18n/core` (`>=0.1.14`) are optional peer dependencies. Install only the ones you use.

## One finding

Run the CLI on Markdown docs:

```sh
npx glosslint check docs/guide
```

Here is one finding from `examples/basic`:

```txt
[GLOSSLINT_AVOID] "rack" in docs/guide/riding.md:3:56
├▶ why: Racks are unpowered.
├▶ fix: Use "dock": "Unlock a bike at any station, then return it to a free dock when you finish."
├▶ term: Dock, a powered stand where one bike is locked.
╰▶ see: https://example.com/docs/docks
```

## Where it checks

- [ESLint](https://glosslint.loadsheet.dev/integrations/eslint): `glosslint()` reads `.agents/glossary.md` with no options and checks strings, comments and identifiers in JavaScript, TypeScript and Vue templates, plus YAML and JSON locale values.
- [Nuxt and vue-i18n](https://glosslint.loadsheet.dev/integrations/nuxt): add `"glosslint/nuxt"` to `modules` and `eslint .` lints Vue, TypeScript and the `@nuxtjs/i18n` source locale through `@nuxt/eslint`. It also checks the glossary when Nuxt starts.
- [Oxlint](https://glosslint.loadsheet.dev/integrations/oxlint): add `"glosslint/oxlint"` to `jsPlugins` in `.oxlintrc.json` to run the four rules on JavaScript, TypeScript and Vue `<script>` blocks (Oxlint JS plugins are alpha).
- [x18n](https://glosslint.loadsheet.dev/integrations/x18n): check source-locale messages and hard-coded strings, and pass the corpus to `toX18nGlossary` for x18n's glossary.
- [CLI](https://glosslint.loadsheet.dev/integrations/cli): checks Markdown, MDX and text files and fixes them with `--fix`, adopts a large docs tree with `--update-baseline` and `--baseline`, tests term examples, prints corpora and explains words from the terminal.

## Doctor

`glosslint doctor` checks `.agents/glossary.md` for format mistakes, bad values, duplicate terms and failing `Good`/`Bad` examples. Pass `--fix` to rewrite fixable layout, heading and field-name issues into canonical form without dropping text:

```sh
npx glosslint doctor --fix
```

## For agents

Coding agents read `.agents/glossary.md` directly, so link it from `AGENTS.md`. When an agent is unsure which word to use, `glosslint explain "<word>"` prints the term, its meaning, its usage notes and the words to avoid. [For agents](https://glosslint.loadsheet.dev/guide/agents) covers the editing loop by `fix.kind`.

## License

MIT. The tech preset includes data from case-police, also MIT. See [NOTICE](./NOTICE).

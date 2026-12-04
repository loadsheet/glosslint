# Spec

One Markdown glossary, `.agents/glossary.md`, that people and coding agents read and that ESLint, Oxlint, x18n and a CLI enforce, with a Nuxt module that wires it into `@nuxt/eslint`.

## Problem

A product's words (which term to use, what it means, which words to avoid) live in people's heads or in a wiki page nothing checks. Coding agents write a lot of user-facing text and have no file to read the vocabulary from, and no lint tells them they picked the wrong word.

glosslint used to keep the corpus in `glosslint.config.ts` and could also read a Markdown table with `fromGlossaryTable`. A table works for short cells. A term with a meaning, usage notes, several avoid words with reasons, examples and links makes rows hundreds of characters wide that nobody edits by hand, and the TypeScript config is not a file an agent is told to read.

Prior art:

- [case-police](https://github.com/antfu/case-police) fixes the casing of known names from a dictionary. It has no meanings, no avoid words and no project glossary. The `tech` preset comes from its data.
- [Vale](https://vale.sh/docs) keeps substitution rules in YAML styles and lints prose files and code comments. It does not read string literals, Vue templates or locale files, and its rule files are not a glossary a person reads.
- [textlint-rule-terminology](https://github.com/sapegin/textlint-rule-terminology) checks term spelling in Markdown and text from a list of terms and patterns, without meanings.

## Scope

The first user is a Nuxt 4 app of about 390 Vue files with an ESLint flat config (`@nuxt/eslint` with `@antfu/eslint-config`), vue-i18n YAML locales (one source locale, two translated) and agents that read `AGENTS.md` and `.agents/`. What that app needs is in: the glossary file as the one source, ESLint on Vue templates, TypeScript and the source YAML locale, and a CLI that checks Markdown, explains a word and repairs the glossary. A dev-only Nuxt module, `glosslint/nuxt`, checks the glossary when Nuxt starts and adds glosslint to the config `@nuxt/eslint` generates, with the `@nuxtjs/i18n` source locale's files, so that app's setup is one line in `modules`. Oxlint covers JavaScript and TypeScript only. The x18n plugin reads the glossary file the way the ESLint config does, and `defineCorpus` keeps its API. `fromGlossaryTable` is removed with no alias and no migration. The README and the docs lead with the glossary file and show `defineCorpus` second.

## The glossary file

<!-- prettier-ignore -->
```md
# Glossary

The words the rider app and the help center use.

Presets: tech, inclusive
Allow: check out our, roof rack
Casing: label sentence, header title

## Dock
What: A powered stand where one bike is locked.
How: A station is a group of docks. Say dock for one stand.
Why: Riders read "dock" on the stand itself.
Avoid:
- rack: Racks are unpowered.
- bay
Good:
- Return the bike to any dock
Bad:
- Return the bike to any rack
Links:
- [Docks](https://example.com/docs/docks)

## Day Pass (DP)
Case: context
```

- The H1 is `Glossary`. Each H2 is one term. Prose between the H1 and the first field or H2 is an introduction and is not read.
- A field starts at a line that begins with its name and a colon, in any case, even inside a paragraph, and a term's heading and its fields go on consecutive lines, as do the corpus fields. Names are fixed, in English, written as above. An unknown name is an error, never prose, so a typo is not silently read as text. A paragraph under a text field that does not start with a field continues it.
- Markdown previews such as GitHub's join consecutive field lines into one paragraph, so the file reads best as source, which is how people and agents read it. A Markdown formatter such as Prettier indents a field that follows a list into the list's last item, so add `.agents/glossary.md` to its ignore file.
- Corpus fields, before the first H2: `Presets` (the presets `tech` and `inclusive`, by name, merged in order before the file's terms), `Allow` (`allow`), `Casing` (`casing`, as `kind style` pairs), `Covers` (folders, relative to the root, that the glossary also applies to, as a comma list or `-` list) and `Parent` (only `none`). `Covers` and `Parent` change nothing in a glossary read alone; they place it among the glossaries of a project.
- Term fields, in canonical order: `What` (`description`), `How` (`nuance`), `Why` (`why`, new), `Avoid` (`avoid`), `Good` and `Bad` (`examples`), `Links` (`links`), `Case` (`case`: `exact`, `spelling` or `context`), `Casing` (`casing`, the term's own `kind style` pairs; without `Case` it makes the term `context`), `Translations` (`translations` and `decisions`), `Forms` (`forms` and `patterns`), `Hints` (`hints`).
- `What`, `How` and `Why` are text, kept as written; line and paragraph breaks read as one space. `Avoid`, `Good`, `Bad` and `Links` are `-` lists. `Presets`, `Allow`, `Casing`, `Avoid` and `Translations` also take a comma list on the field's line. `Translations`, `Forms` and `Hints` items are `locale: value`, split at the first colon; a `Forms` value is a comma list. `Hints` is always a `-` list.
- A `Translations` value of `keep`, `keep (gloss)` or `translate` is a decision, read into `decisions` as `{ decision: "keep" }`, `{ decision: "keep-gloss", gloss }` or `{ decision: "translate" }` (no target). Any other value is the translation, kept in `translations` as written; a value that is one backticked span, such as `` `keep` ``, is the literal word. `termDecisions(term)` gives every locale's decision, each translation as `{ decision: "translate", target }` with the backticks dropped.
- A `Forms` entry written `` `/pattern/` `` in backticks is a regular expression source for that locale, read into `patterns` and compiled with the `u` flag. Other entries, a bare `/api/` among them, stay in `forms`. A `Hints` item is a note for that locale's translators, read into `hints`.
- An avoid item is `word` or `word: reason`, split at the first colon followed by a space. Backticks around the word are dropped, which is how a word holding a comma or a colon is written. A link is `[title](url)` with an http or https URL.
- `## Day Pass (DP, D)` gives the term and its abbreviations. Parentheses in a heading hold only abbreviations: single words that are one capital or have a capital after their first letter.
- A name with a capital right after a letter (`eBike`, `SOS`) is `exact` unless `Case` or a term-level `Casing` says otherwise. Nothing is inferred from the text of `How`.
- `skip` and `wholeLabel` have no field. A project that needs them writes `defineCorpus({ extends: [fromGlossary()], … })` and passes the corpus to the runner that needs it: `glosslint({ corpus })` in ESLint or x18n, `--corpus <module>` in the CLI. No file is discovered by name besides `.agents/glossary.md`.

## A glossary per folder

A project such as a monorepo keeps its shared words in the root `.agents/glossary.md` and lets a package or a docs section define its own terms in its own folder.

<!-- prettier-ignore -->
```md
# Glossary

The words of the queue package and its docs page.

Covers: docs/content/docs/queue

## Job
What: One unit of work the queue runs.
```

- Any folder may hold `.agents/glossary.md`, which applies to that folder and everything under it. `fromGlossaries({ root })` finds them by scanning down once from the root, the current folder by default, and never looks above it. It skips `node_modules`, `.git` and hidden folders, so `.nuxt` and `.output` are skipped too, and does not follow symbolic links. `chainFor` and `corpusFor` resolve a relative path from the root. No config file or `extends` path names the glossaries.
- `Covers` makes a glossary apply to more folders, relative to the root, so a package defines its terms once for its code and its docs page. Either separator works and `.` is the root itself. An item that is rooted, names a drive (`C:/docs`), holds `..` or is a glob is `G006`.
- **Depth.** A folder's depth is its number of path segments below the root; the root is 0. A glossary reaches a file through its own folder and each covered folder that holds the file, at the depth of the deepest of those folders. So `packages/queue/.agents/glossary.md` with `Covers: docs/content/docs/queue` reaches `docs/content/docs/queue/intro.md` at depth 4, below a `docs/.agents/glossary.md` at depth 1.
- **Chain.** A file's chain is every glossary that reaches it, from the shallowest to the deepest, ties in path order. `Parent: none` starts a fresh chain: the glossaries shallower than the deepest `Parent: none` in a chain are dropped, which suits examples and fixtures that must not inherit the project's words.
- **Merge.** A chain merges as `defineCorpus({ extends: [root, …, nearest] })` does: a nearer glossary's term replaces a farther one's with the same words, whole; `Allow` lists join; `Casing` is set per kind by the nearest glossary that sets it. A nearer term lifts a farther avoid word with its words, as one corpus does today. An avoid word of a nearer term that is a farther term drops that term in the nearer glossary's folders and every glossary below them, even when a preset loaded there has it, until a nearer glossary defines the term itself; inside one file it is still `G008`. A preset that a farther glossary loaded is not loaded again, so the terms a farther glossary wrote over it stay. A chain of one glossary gives the corpus `fromGlossary` gives.
- **`G010`.** Two glossaries that reach one folder at the same depth, which only `Covers` can cause, and define a term with the same words, are `G010` in the later of the two by path. Neither is nearer, so the term they merge to depends on path order. Terms that only one of them defines, and the other glossaries of the chain, are not reported.
- `doctorGlossaries({ root })` reads every glossary as `readGlossary` does, adds `G010`, and lists each override: a term that replaces a term earlier in the chain (`term`), an avoid word that drops one (`drop`), and a term that lifts an earlier avoid word (`unavoid`). It compares glossaries' own terms, not their presets'. Filesystem errors such as an unreadable glossary can throw instead of returning reports.
- The runners (ESLint, Oxlint, x18n, the Nuxt module and the CLI) still read one glossary. `fromGlossaries` is the API they will pick a corpus per file from: `corpusFor` returns one object per chain, so a matcher cached per corpus is cached per folder.

## Behaviour

Each scenario names the test file that proves it. Fixtures are in `test/fixtures/glossary/`. A scenario is done when its test passes in `pnpm test run`, in `pnpm test:dist` for `test/dist.test.ts`, or in `pnpm test:e2e` for `test/nuxt/e2e.test.ts`.

1. **Read the file.** The file above reads into the same corpus as the `defineCorpus` call with those values, presets included. `test/glossary.test.ts`
2. **Inference.** `eBike` and `SOS` are `exact`, `kiosk` is not, `Case: spelling` on `eBike` wins, and `(DP, D)` becomes `abbr`. `test/glossary.test.ts`
3. **Loaders throw on what they cannot read.** `fromGlossary` throws a `GlosslintConfigError` with the code, `path:line` and the fix for `G004` to `G008`. A file with only fixable problems (`G001` to `G003`) loads as its fixed form would. `test/glossary.test.ts`
4. **No glossary.** A missing file throws `GLOSSLINT_C009`, naming the path it looked for. `test/glossary.test.ts`
5. **`Why` in findings.** An avoid finding prints the avoid word's own reason, else the term's `why`, else its `nuance`. `explain` prints `why`. `test/core/matcher.test.ts`, `test/tools.test.ts`
6. **CLI loading.** `check`, `test`, `print`, `explain` and `export` take the corpus from the `--corpus` module's default export, else the `--glossary` file, else `.agents/glossary.md`. A `glosslint.config.*` file is no longer discovered; it loads only when named with `--corpus`. `--corpus` takes a path or a package specifier, such as `glosslint/presets/tech`, resolved from the current folder and then from glosslint's own install. Both flags together exit 2 with `GLOSSLINT_USAGE`. A missing file exits 2 with `GLOSSLINT_C009`. `test/cli/load.test.ts`
7. **`check` leaves the glossary alone.** The file loaded by `--glossary` or by default is never checked, even when named or inside a checked folder. `test/cli/check.test.ts`
8. **`doctor` reports.** On a fixture with one problem of each code it prints each with its line and fix and exits 1. A clean file exits 0. A missing file exits 2. `test/cli/doctor.test.ts`
9. **`doctor --fix` repairs.** A file with `G001` to `G003` problems is rewritten in canonical form, `doctor` then exits 0, and a second `--fix` changes no byte. Term order, introduction and text are kept. `test/cli/doctor.test.ts`
10. **`doctor --fix` never drops text.** With a `G004` or `G007` problem the file is left untouched and the exit code is 1. `test/cli/doctor.test.ts`
11. **Failing examples.** A `Good` item that is reported, or a `Bad` item that is not, is `G009` in `doctor`, checked against the corpus the file alone gives. `test/cli/doctor.test.ts`
12. **ESLint with no options.** `glosslint()` reads `.agents/glossary.md` from `process.cwd()` once, when the config is built. Findings and fixes appear in a Vue template, a TypeScript string and a YAML locale value. `test/eslint/glossary.test.ts`
13. **ESLint and x18n options.** `glossary` reads another path, `corpus` takes a corpus, and both together throw `GLOSSLINT_C012`. The x18n plugin with no options reads `.agents/glossary.md` once, when it is built. `test/eslint/glossary.test.ts`, `test/x18n.test.ts`
14. **Oxlint.** With `jsPlugins: ["glosslint/oxlint"]` and the four rules on, the `oxlint` binary reports term, avoid, comment and identifier findings in `.ts` files and in the `<script>` of a `.vue` file, `--fix` applies the autofixes and leaves the suggestions, and `settings.glosslint.glossary` changes the path. `test/oxlint.test.ts`
15. **The package.** `glosslint` exports `fromGlossary` and `readGlossary` and no `fromGlossaryTable`, `glosslint/oxlint` and `glosslint/nuxt` resolve, and the built plugin loads in `oxlint`. `test/dist.test.ts`
16. **The example.** `examples/basic` has `.agents/glossary.md` and no corpus module. Every CLI output the README and docs show, `doctor` included, is what the CLI prints there. `test/example.test.ts`
17. **`export --merge`.** `export` prints the glossary's own terms, not its presets', as x18n glossary YAML. `--merge` writes them into a YAML file, matching by term or source-locale form with only case, hyphens and spaces ignored, a term before a form, and keeps the file's translations and comments. A term that matches two entries, two terms that match one entry, or translations for an entry marked `doNotTranslate`, exit 2 and write nothing; a locale that keeps the term is not a translation there. A locale that keeps the term exports the term as its translation, a gloss goes into the note, and a bare `translate`, `` `/…/` `` forms and `Hints` are left out. An `exact` term whose locales all keep it is `doNotTranslate`. `test/x18n-merge.test.ts`, `test/cli/export.test.ts`, `test/tools.test.ts`
18. **Translation decisions, patterns and hints.** `keep`, `keep (couche)` and `translate` read as decisions, `` `keep` `` and plain text as translations, `` `/…/` `` forms in backticks as patterns (a bare `/api/` stays a form), a gloss with commas whole, and `Hints` items per locale. An empty gloss or a pattern that does not compile is `G006`, a locale twice in `Hints` is `G005`, and `doctor --fix` puts `Hints` after `Forms`. A glossary without them reads into the same corpus as before. `test/glossary.test.ts`, `test/cli/doctor.test.ts`
19. **`export --diglot`.** `export --diglot fr` prints a diglot `terms:` map for the terms with an `fr` item in `Translations`: the decision, `target` or `gloss`, `accept` from the locale's escaped forms and patterns for `translate`, the hint as `note`, `caseSensitive: true` for `Case: exact`, and a `match` that every term, abbreviation, source form and `Good` example of the example glossary matches. `--merge` keeps the file's `match` and `caseSensitive` (adding neither to an entry without them), its line endings, note without a hint, other keys and comments, and a second merge changes no byte. The summary reads ``N terms merged, N added, N updated, N unchanged, N kept `match`.`` A locale that is missing or not BCP 47, one no term has, a merge file that is missing, invalid or an x18n list, or an ambiguous match exit 2 and write nothing. `test/tools.test.ts`, `test/cli/export.test.ts`, `test/example.test.ts`
20. **`check --fix`.** Every `GLOSSLINT_TERM` and `GLOSSLINT_CASE` fix is written into its file; avoid words, code, frontmatter and ignored lines are left alone. It prints the findings left and exits 1 only on those, a second run changes no byte, and `--format json` adds `fixed` to the summary. `test/cli/fix.test.ts`
21. **ESLint `ignores`.** `glosslint({ ignores })` skips those files, so a translated locale that the app's config parses gets no findings while the source locale does. `test/eslint/config.test.ts`
22. **The Nuxt module adds glosslint to `@nuxt/eslint`.** In `examples/nuxt`, `nuxt prepare` then `eslint .` reports glosslint findings in `app/app.vue` and the source locale `i18n/locales/en.yml`, and none in `fr.yml`, even when the app's config parses every YAML file. It does so with `glosslint/nuxt` listed before or after `@nuxt/eslint`, and reports nothing without the module. `test/nuxt/e2e.test.ts`, run by `pnpm test:e2e`
23. **Locale files.** Each layer's `i18n` and `@nuxtjs/i18n` module tuple are merged as i18n merges them. The source locale is `glosslint.sourceLocale`, else `i18n.defaultLocale`, else the only locale left after `bundle.onlyLocales`. Its `file` or `files`, under `<layer>/<restructureDir ?? "i18n">/<langDir ?? "locales">/` of each local layer (`<srcDir>/<langDir ?? "">/` with i18n 9's `restructureDir: false`), get `jsonc-eslint-parser` (`.json`, `.json5`, `.jsonc`) or `yaml-eslint-parser` (`.yml`, `.yaml`) and the rules; every other locale's files go into `ignores`, unless the source locale shares them. Layers in `node_modules` are skipped. Explicit `localeFiles` globs replace inference for both parsers and rules; `false` ignores all detected locale files. `eslint.files` limits the rules and gets the selected locale files added, and globs are relative to `eslint.config.rootDir`, else `rootDir`. `test/nuxt/setup.test.ts`, `test/nuxt/e2e.test.ts`
24. **The glossary at startup.** The module reads `glossary`, else `.agents/glossary.md`, from `rootDir`, then `workspaceDir`, or imports `corpus` (a path or package, as `--corpus` takes it). Both together throw `GLOSSLINT_C012`. A glossary with problems prints what `glosslint doctor` prints, as one warning. A usable corpus still joins ESLint; a blocking problem leaves the rest of ESLint running without glosslint. `test/nuxt/setup.test.ts`, `test/nuxt/e2e.test.ts`
25. **The Nuxt module never fails the build.** Each case below is one warning that names its fix, and the module adds nothing to ESLint: a missing glossary or corpus module; no `@nuxt/eslint`, or its `config: false` (the glossary is still checked); an `eslint.config.*` that already imports `glosslint/eslint`. With several locales and no source locale it warns and lints code only; without `@nuxtjs/i18n`, or with `eslint: false`, it says nothing. `test/nuxt/setup.test.ts`
26. **`check` baseline.** `--update-baseline [file]` writes the findings as sorted `{ file, code, text, count }` entries (forward-slash paths relative to the current folder, no line numbers) to `file`, default `.agents/glossary-baseline.json`, and exits 0. It replaces the entire snapshot and refuses to overwrite a checked input, glossary, corpus, or invalid baseline. `--baseline [file]` drops as many findings per entry as its count, prints how many it suppressed and how many baselined findings no longer occur in the files read, and exits 1 only on findings left, so a new finding or a higher count fails. A missing or invalid baseline fails with a usage error before autofix. `--format json` adds `summary.baseline`. The default name is not `glossary.md`, so no glossary lookup reads it. `test/cli/baseline.test.ts`
27. **Glossaries per folder.** `fromGlossaries` finds the root glossary and nested ones, skips `node_modules`, and chains them from the root to the nearest. A folder with no glossary of its own gets its nearest ancestor's chain. With no glossary under the root it throws `GLOSSLINT_C009` for `<root>/.agents/glossary.md`. `test/core/glossary-tree.test.ts`
28. **`Covers` and `Parent: none`.** A package's glossary that covers a docs folder joins that folder's chain at the covered folder's depth, after a shallower `docs` glossary. A glossary with `Parent: none` starts its own chain. A `Covers` item with `..`, a drive or a glob, and a `Parent` other than `none`, are `G006`. `test/core/glossary-tree.test.ts`
29. **Merging a chain.** A nearer term replaces a farther one whole and lifts its avoid word, `Allow` joins, `Casing` is set per kind, an avoid word that is a farther term drops it, and a preset loaded above is not loaded again, so the root's term over it stays; a preset loaded there or deeper does not bring back a term dropped there, and only a deeper glossary's own term does. `corpusFor` returns the same object for two files with one chain. `test/core/glossary-tree.test.ts`
30. **One glossary as before.** A tree with only the root glossary gives every file the corpus `fromGlossary` and `readGlossary` give. `test/core/glossary-tree.test.ts`
31. **`doctorGlossaries`.** Two glossaries that reach one folder at the same depth with the same term give `G010` on the later one's term line; each override is listed once, against the term in effect above, with both files and lines. `test/core/glossary-tree.test.ts`

## Shape

```ts
// glosslint
fromGlossary(path?: string | URL): Corpus // ".agents/glossary.md"; a string resolves from process.cwd()
fromGlossaries(options?: { root?: string | URL }): GlossaryTree // root: process.cwd()
interface GlossaryTree { files: readonly string[], chainFor(file: string): readonly string[], corpusFor(file: string): Corpus }
doctorGlossaries(options?: { root?: string | URL }): { reports: GlossaryReport[], overrides: GlossaryOverride[] }
interface GlossaryReport { file: string, problems: GlossaryProblem[], fixed?: string }
interface GlossaryOverride { kind: "term" | "drop" | "unavoid", file: string, line: number, term: string, over: { file: string, line: number, term: string } }
readGlossary(text: string): { problems: GlossaryProblem[], corpus?: Corpus, fixed?: string }
interface GlossaryProblem { code: string, line: number, why: string, fix: string, fixable: boolean, term?: string }
interface Term { /* the existing fields, plus */ why?: string, decisions?: Record<string, TranslationDecision>, patterns?: Record<string, string[]>, hints?: Record<string, string> }
type TranslationDecision = { decision: "keep" } | { decision: "keep-gloss", gloss: string } | { decision: "translate", target?: string }
termDecisions(term: Term): Record<string, TranslationDecision> // translations as targets, then decisions

// glosslint/eslint — options are optional now; `corpus` and `glossary` exclude each other
glosslint(options?: { glossary?: string | URL, corpus?: Corpus, files?, ignores?, ignoreCallees?, identifierAvoid?, kindOf? }): Linter.Config[]

// glosslint/nuxt — a Nuxt module, `modules: ["glosslint/nuxt"]`, options under `glosslint` in nuxt.config
interface ModuleOptions { glossary?: string, corpus?: string, sourceLocale?: string, localeFiles?: string[] | false,
  eslint?: boolean | { files?: string[], ignoreCallees?: string[], identifierAvoid?: boolean } }

// glosslint/x18n — the same `glossary` and `corpus` rule
glosslint(options?: { glossary?: string | URL, corpus?: Corpus, sourceLocale?, kindOf? }): Plugin

// glosslint/oxlint — default export { meta: { name: "glosslint" }, rules: { term, avoid, comment, identifier } }
// .oxlintrc.json: { "jsPlugins": ["glosslint/oxlint"], "rules": { "glosslint/term": "error", … },
//   "settings": { "glosslint": { "glossary"?: string, "ignoreCallees"?: string[], "identifierAvoid"?: boolean } } }

// CLI
// glosslint [check] [...paths] [--glossary <path> | --corpus <module>] [--format text|json] [--ext <list>] [--fix] [--baseline [file]] [--update-baseline [file]]
// glosslint doctor [--glossary <path>] [--fix]
// glosslint test | print | explain <query>   (same two flags)
// glosslint export [--merge <file>] [--note full|short] [--source-locale <locale>]   (same two flags)
// glosslint export --diglot <locale> [--merge <file>] [--source-locale <locale>]   (same two flags)
```

- **`readGlossary`** (`src/glossary.ts`) is the one parser. `fromGlossary`, `doctor` and every adapter go through it. `corpus` is set when no `G004` to `G008` problem exists; `fixed` is the canonical text, set when the file can be rewritten and differs from it.
- **Problems `--fix` rewrites.** `GLOSSLINT_G001`: the H1 is missing or not `Glossary` (inserted or retitled). `G002`: a field name in another case, an alias (`Description` or `Meaning` for `What`, `Notes` or `Nuance` for `How`, `See`, `Related` or `Related links` for `Links`, `Extends` for `Presets`), or a near miss by the `nearest` rule of `src/corpus.ts`. `G003`: layout, meaning a blank line after a term's heading or between fields, `*` or `+` bullets, a bare URL under `Links` (becomes `[url](url)`), fields out of canonical order, or spacing.
- **Problems only reported.** `G004`: an unknown field, or content the format has no place for (text before a term's first field or after a list, a table, a code fence, an H3, an HTML comment among the fields or with no closing `-->`). `G005`: a term or a field written twice, or a locale listed twice in `Translations`, `Forms` or `Hints`. `G006`: a bad value (`Case`, `Casing`, an unknown preset, a `Covers` folder that is absolute, holds `..` or is a glob, a `Parent` other than `none`, a link that is not `[title](http…)`, an empty field, a `Translations`, `Forms` or `Hints` item with no locale, a locale that is not a BCP 47 tag, no value, `keep ()` with an empty gloss, or a `` `/pattern/` `` in `Forms` that does not compile with the `u` flag). `G007`: a term heading with no words, or with parentheses that are not abbreviations. `G008`: an avoid word that is a term of the file. `G009`: a failing example, which `doctor` reports and loaders ignore. `G010`: a term two glossaries define for one folder at the same depth, which `doctorGlossaries` reports and loaders ignore.
- **Canonical form.** `# Glossary`, the introduction as written, the corpus fields, then each term in file order with its fields in canonical order. A list stays in the form it was written, on the field's line or as `-` items. One blank line before each heading, between introduction blocks, after the introduction and between the paragraphs of a text field, and none after a `##` heading or between fields. LF line endings and one final newline.
- **`doctor`** reads only the glossary file, never a corpus module. Exit 0 with no problems, 1 with problems left, 2 when the file is missing.
- **ESLint** sets no parser: the app's config supplies typescript-eslint, vue-eslint-parser and yaml-eslint-parser. `files` picks the source locale file, and `ignores` skips the translated ones.
- **The Nuxt module** runs only in `nuxt dev`, `prepare` and `build`, with no runtime, Vite or Nitro code. In `@nuxt/eslint`'s `eslint:config:addons` hook it adds a parser config for the source locale's JSON and YAML files, the one place glosslint sets a parser, then `...glosslint({ … })`. It imports `glosslint/eslint` and the parsers by `file://` URL, since `@nuxt/eslint` resolves a bare specifier from its own folder. `kindOf` is a function, which nuxt.config cannot pass to the generated config, so an app that needs it sets `eslint: false` and spreads `glosslint()` itself. `@nuxt/kit` is an optional peer; `jsonc-eslint-parser` and `yaml-eslint-parser` are dependencies.
- **Oxlint** has no config hook, so the rules read the glossary on the first file, from `context.cwd`, and keep it for the process. It takes a path only: plugin entries are module specifiers and settings are JSON, so there is no `corpus` and no `kindOf`. Oxlint offers no parser services, so Vue templates are not visited, and it does not lint YAML. JS plugins are alpha in Oxlint 1.94, so `oxlint` is an optional peer and the entry may change with it.
- **Removed.** `fromGlossaryTable`, `GlossaryTableColumns`, `src/table.ts`, its test and fixture, the codes `GLOSSLINT_NO_GLOSSARY_TABLE` and `GLOSSLINT_DUPLICATE_TERM`, and the docs page about tables.
- **Unchanged.** `defineCorpus` (it accepts `why`), the matcher, `kindOf`, the `test`, `print` and `explain` commands, and the presets.

## Out of scope

Oxlint on Vue templates and YAML. In the Nuxt module: `kindOf`, runtime or build-time findings, a DevTools tab, `<i18n>` blocks in `.vue` files, one glossary per layer or per locale, and Oxlint or x18n wiring. Markdown through ESLint or Oxlint; the CLI checks Markdown. Checking translated locales, and per-locale glossaries. Reading or converting glossary tables, and writing a glossary file from a TypeScript corpus. An `init` command; `doctor --fix` on a file with a few terms is the start. Includes, `extends` paths or a config file that name other glossaries, and presets other than the two bundled ones. Field names in other languages or chosen by the project. An editor extension or language server. Rereading the glossary while an ESLint or Oxlint process runs. Free Markdown inside a term, such as tables, images or sub-headings.

# glosslint

glosslint lints a product's vocabulary against one Markdown file, `.agents/glossary.md`. `readGlossary` and `fromGlossary` (`src/glossary.ts`) parse it into a `Corpus`; `defineCorpus` (`src/corpus.ts`) builds one in code. `fromGlossaries` (`src/glossary-tree.ts`) reads a glossary per folder and merges a file's chain of them. The matcher (`src/matcher.ts`) finds terms and avoid words, and the adapters apply it: ESLint (`src/eslint.ts`, `src/eslint/`), Oxlint (`src/oxlint.ts`), x18n (`src/x18n.ts`, `src/x18n/`) and the CLI (`src/cli.ts`, `src/cli-check.ts`, `src/cli-export.ts` and `src/cli-corpus.ts`, which checks Markdown). The Nuxt module (`src/nuxt.ts`, `src/nuxt/`) adds the ESLint adapter to the config `@nuxt/eslint` generates. The bundled presets are `glosslint/presets/tech` and `glosslint/presets/inclusive`. Behaviour is specified in `SPEC.md`, whose numbered scenarios link the tests that check them.

## Rules

- The glossary file format is parsed in one place, `parseGlossary` (`src/glossary-text.ts`). `readGlossary` is that parser with example checks on, used by the CLI and `doctor`; `fromGlossary` calls it with them off. The field list and problem codes `G001` to `G010` are in `SPEC.md`; do not write a second parser.
- A new check names the fix in its message.
- Config errors are `GlosslintConfigError` with a stable code: corpus errors and a missing glossary from `CONFIG_ERRORS` (`src/corpus.ts`), blocking glossary parse problems from `GLOSSARY_PROBLEMS` (`src/glossary-text.ts`). Add new codes there, not inline.
- Adapters share the matcher and `kindOf`. ESLint sets no parser (the Nuxt module adds one for the source locale's JSON and YAML files only), and Oxlint cannot read Vue templates or YAML (see `SPEC.md`), so do not add either to the Oxlint adapter.
- x18n checks the source locale only. Glossary entries and translation decisions leave through `toX18nGlossary` and `export --diglot`.
- The `tech` preset is generated from case-police's dictionaries. Never hand-edit `src/presets/tech-data.ts`.
- `docs/` is a separate Nuxt app with its own style. The root lint and format skip it.

## Easy to break

- The public API is `src/index.ts` plus the entries in `vite.config.ts` (`pack.entry`). A new subpath needs an entry there, an `exports` entry and a `typesVersions` entry in `package.json`. `test/dist.test.ts` checks the built package.
- `test/example.test.ts` runs the CLI on `examples/basic`. Every output the README and docs show must match what it prints, so a changed message changes those docs.
- `src/presets/tech-data.ts` is compared with `node_modules/case-police`. After bumping case-police, run `vp test presets-data -u`, then `test/tech-parity.test.ts`.
- `doctor --fix` must not change a byte on a second run and must not drop text. `test/cli/doctor.test.ts` pins both.
- Oxlint JS plugins are alpha. The `src/oxlint.ts` entry and the `oxlint` peer range may change together.
- The root `vite` devDependency aliases `@voidzero-dev/vite-plus-core`, at the version `vite-plus` pins. `@nuxt/kit` brings the real `vite`, and without the alias `eslint-vitest-rule-tester` gets a second vitest, so every rule test fails with "expect.soft() can only be used inside a test". Bump it with `vite-plus`.

## Quick checks

| Change                          | Command                                                       |
| ------------------------------- | ------------------------------------------------------------- |
| One module or rule              | `pnpm test run test/<file>.test.ts`                           |
| Glossary format or `doctor`     | `pnpm test run test/glossary.test.ts test/cli/doctor.test.ts` |
| Preset data                     | `pnpm test run presets-data tech-parity`                      |
| Lint and format changed files   | `vp check --fix <files>`                                      |
| Types                           | `pnpm typecheck`                                              |
| Lint, format and types          | `pnpm check`                                                  |
| Everything before a PR          | `pnpm ready`                                                  |
| Built package or `package.json` | `pnpm build && pnpm test:dist`                                |
| Nuxt module                     | `pnpm test run test/nuxt/setup.test.ts`, then `pnpm test:e2e` |

## Conventions

- Comments say why, never what.
- A `catch` that swallows an error says why in one line.
- A fallback needs a caller that produces that input.
- If a change contradicts a statement in a doc, fix that statement in the same commit. Docs describe the current state.

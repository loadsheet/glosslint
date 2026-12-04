---
title: Nuxt and vue-i18n
navigation.title: Nuxt
description: Lint product terms in Nuxt apps and the @nuxtjs/i18n source locale with the glosslint/nuxt module and @nuxt/eslint.
navigation.order: 2.5
icon: i-simple-icons-nuxt
---

`glosslint/nuxt` is a Nuxt module that adds glosslint to the ESLint config [`@nuxt/eslint`](https://eslint.nuxt.com) generates. It reads [`.agents/glossary.md`](/guide/glossary) by default and lints your Vue files, TypeScript, and the source locale files of `@nuxtjs/i18n`. It runs only in development and adds no runtime code. It requires Nuxt 4.

## Install

Add the module with the Nuxt CLI:

```sh
npx nuxt module add glosslint
```

The CLI installs `glosslint` and adds `"glosslint/nuxt"` to `modules`. To do it by hand, run `pnpm add -D glosslint` and add the module yourself:

```ts [nuxt.config.ts]
export default defineNuxtConfig({
  modules: ["@nuxt/eslint", "@nuxtjs/i18n", "glosslint/nuxt"],
});
```

The order of `modules` does not matter. Your `eslint.config.mjs` stays as `@nuxt/eslint` writes it:

```js [eslint.config.mjs]
import withNuxt from "./.nuxt/eslint.config.mjs";

export default withNuxt();
```

## What it does

On `nuxt dev`, `nuxt prepare` and `nuxt build`, the module:

1. Checks the glossary. If it has problems, it prints what `glosslint doctor` prints, as one warning. The glossary is still used.
2. Adds glosslint to the ESLint config `@nuxt/eslint` generates. `eslint .` then runs the four [glosslint rules](/integrations/eslint#rules) on Vue, TypeScript and the source locale files.
3. Gives the source locale's JSON and YAML files a parser, so ESLint can read them.
4. Puts every other locale's files in `ignores`. A translated locale follows the glossary of another language, so glosslint skips it, even when your own config parses every YAML file.

The module never fails the build. Each problem it finds is a warning that names its fix. See [When it warns](#when-it-warns).

To see findings while you work, set `eslint: { checker: true }` in `nuxt.config`. `@nuxt/eslint` then runs ESLint during `nuxt dev` and shows its findings, glosslint's included.

## Example

[`examples/nuxt`](https://github.com/words-with-agents/glosslint/tree/main/examples/nuxt) has an English and a French locale:

```ts [nuxt.config.ts]
export default defineNuxtConfig({
  modules: ["@nuxt/eslint", "@nuxtjs/i18n", "glosslint/nuxt"],
  i18n: {
    defaultLocale: "en",
    locales: [
      { code: "en", file: "en.yml" },
      { code: "fr", file: "fr.yml" },
    ],
  },
});
```

Its glossary says to write "dock", not "rack", and "Checkout", not "check-out". `app/app.vue` has `<p>Lock the bike to any rack.</p>`, and `i18n/locales/en.yml` has `cta: Go to check-out`. `nuxt prepare`, then `eslint .`, prints:

```txt
app/app.vue
  4:29  error  Use "dock" instead of "rack". Racks are unpowered. Dock: A powered stand where one bike is locked  glosslint/avoid

i18n/locales/en.yml
  2:12  error  "check-out" is spelled "checkout". Checkout: Paying for a ride or a pass  glosslint/term

✖ 2 problems (2 errors, 0 warnings)
  1 error and 0 warnings potentially fixable with the `--fix` option.
```

`i18n/locales/fr.yml` also says "rack" and "check-out", and gets no finding.

## Options

Set options under `glosslint` in `nuxt.config`. All of them are optional.

```ts [nuxt.config.ts]
export default defineNuxtConfig({
  modules: ["@nuxt/eslint", "@nuxtjs/i18n", "glosslint/nuxt"],
  glosslint: {
    glossary: "docs/glossary.md",
    eslint: { identifierAvoid: true },
  },
});
```

| Option                   | Default                                                    | What it does                                                                                                                                                                                                     |
| ------------------------ | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `glossary`               | `".agents/glossary.md"`                                    | The glossary file. It is looked for in the app's `rootDir`, then in the workspace root.                                                                                                                          |
| `corpus`                 | none                                                       | A module whose default export is a corpus, used instead of a glossary file. A path from `rootDir`, or a package, as the CLI's `--corpus` takes it. Setting both `glossary` and `corpus` throws `GLOSSLINT_C012`. |
| `sourceLocale`           | `i18n.defaultLocale`                                       | The locale the glossary is written in.                                                                                                                                                                           |
| `localeFiles`            | the source locale's `file` or `files`                      | Locale files to lint, as ESLint globs. `false` lints no locale file.                                                                                                                                             |
| `eslint`                 | `true`                                                     | Adds glosslint to the config `@nuxt/eslint` generates. `false` adds nothing and keeps only the glossary check.                                                                                                   |
| `eslint.files`           | every file ESLint lints                                    | Files the rules run on, as ESLint globs. The locale files are added to the list.                                                                                                                                 |
| `eslint.ignoreCallees`   | `["endsWith", "startsWith", "includes", "querySelector*"]` | Callees whose first argument is never checked, as in [`glosslint/eslint`](/integrations/eslint#ignorecallees).                                                                                                   |
| `eslint.identifierAvoid` | `false`                                                    | Reports avoid words in declared names too, as in [`glosslint/eslint`](/integrations/eslint#identifieravoid).                                                                                                     |

Globs in `localeFiles` and `eslint.files` are relative to `@nuxt/eslint`'s `config.rootDir`, else to the app's `rootDir`.

With `corpus`, the module does not run the glossary check. It only adds the corpus to ESLint.

## How it finds the source locale

The source locale is the first of these that is set:

1. `glosslint.sourceLocale`
2. `i18n.defaultLocale`
3. The only locale, after applying `i18n.bundle.onlyLocales`

The module reads the `file` or `files` declared in each layer's `i18n` config and `@nuxtjs/i18n` module tuple, merged as i18n merges them. It looks under `<layer>/<restructureDir ?? "i18n">/<langDir ?? "locales">/<file>`. With `restructureDir: false` in i18n 9, it resolves `langDir` from the layer's `srcDir` instead, and `langDir` defaults to `srcDir` itself. An empty `restructureDir` or `langDir` means the parent folder, as in i18n. Bare locale codes and layers in `node_modules` count toward source selection, but files in those packaged layers aren't linted automatically. A file the source locale shares with another locale is linted.

Locales registered dynamically by another module aren't detected. Pass `glosslint.localeFiles` to select source files explicitly. An explicit list overrides source-locale inference: detected locale files that don't match the globs are skipped, even if another ESLint config parses them. `localeFiles: false` or failed inference without an explicit list skips every detected locale file.

Each source locale file gets a parser by its extension:

- `.json`, `.json5` and `.jsonc` get `jsonc-eslint-parser`.
- `.yml` and `.yaml` get `yaml-eslint-parser`.
- `.ts` and `.js` locales are code, which your ESLint config already parses.

Both parsers come with glosslint, so you don't install them.

## When it warns

Each warning names its fix. In every case below except the last two, the module adds nothing to ESLint.

- **No glossary.** There is no `.agents/glossary.md`. Create it with `# Glossary` and a `## Term` section per term, or set `glosslint.glossary` to its path. If you set `glossary` and the file does not exist, check the path: it is read from the app's root or the workspace root.
- **No corpus module.** The `corpus` module does not exist. Check `glosslint.corpus`: a path from the app's root, or a package that exports a corpus.
- **No `@nuxt/eslint`.** Run `npx nuxt module add eslint`, or set `glosslint.eslint: false` to keep only the glossary check.
- **`eslint.config` is `false`.** `@nuxt/eslint` generates no config to join. Remove `config: false`, or set `glosslint.eslint: false` and spread `glosslint()` in your ESLint config, as in [Manual setup](#manual-setup).
- **Your `eslint.config.*` already imports `glosslint/eslint`.** ESLint would reject a second copy. Remove `glosslint()` from your config to let the module configure it, or set `glosslint.eslint: false`.
- **The glossary has problems.** The warning starts with `` `npx glosslint doctor` reports: `` and lists each problem with its fix. Run that command with `--fix` to fix the ones it can. Fixable problems and example failures don't stop linting, but a blocking problem prevents the module from adding glosslint so the rest of ESLint can still run. Run `nuxt prepare` again after fixing it.
- **No source locale.** `@nuxtjs/i18n` has several locales and no `defaultLocale`, or `sourceLocale` is not one of them. Set `i18n.defaultLocale`, or `glosslint.sourceLocale` to the locale your glossary is written in. Until then the module lints code only.

Without `@nuxtjs/i18n`, or with `eslint: false`, the module says nothing about locales.

## vue-i18n without @nuxtjs/i18n

Without `@nuxtjs/i18n`, the module lints code only. Pass your source locale files in `localeFiles` and they get the same parsers and rules:

```ts [nuxt.config.ts]
export default defineNuxtConfig({
  modules: ["@nuxt/eslint", "glosslint/nuxt"],
  glosslint: { localeFiles: ["locales/en.json"] },
});
```

glosslint reads locale string values, never keys, and uses the key above each value to set its text kind. See [Casing rules](/guide/casing). You can run it alongside `@intlify/eslint-plugin-vue-i18n` in the same config, since they do different jobs.

In code, glosslint skips vue-i18n keys: `<i18n-t keypath>`, dotted key strings, and the first argument of `t`, `$t`, `te`, and `tm`. Inside messages, it skips placeholders like `{count}`, linked messages like `@:common.save`, and plural `|` pipes. See [What glosslint skips](/guide/ignored-text) for the full list.

## Manual setup

`kindOf` is a function, and `nuxt.config` cannot pass a function to the generated ESLint config. For `kindOf`, or for full control, set `eslint: false` and spread `glosslint()` from [`glosslint/eslint`](/integrations/eslint) in `withNuxt()`. The module still checks the glossary when Nuxt starts.

```ts [nuxt.config.ts]
export default defineNuxtConfig({
  modules: ["@nuxt/eslint", "@nuxtjs/i18n", "glosslint/nuxt"],
  glosslint: { eslint: false },
});
```

`withNuxt` has no JSON or YAML parser. Install `jsonc-eslint-parser`, give it your source locale, and spread `glosslint()` after it:

```js [eslint.config.mjs]
import glosslint from "glosslint/eslint";
import * as jsoncParser from "jsonc-eslint-parser";
import withNuxt from "./.nuxt/eslint.config.mjs";

export default withNuxt(
  { files: ["i18n/locales/en.json"], languageOptions: { parser: jsoncParser } },
  ...glosslint({
    files: ["app/**/*.{ts,vue}", "shared/**/*.ts", "i18n/locales/en.json"],
    kindOf: ({ name }) => (name?.endsWith("Title") ? "header" : undefined),
  }),
);
```

Use `yaml-eslint-parser` for `.yml` locales. Drop the parser object if your config already lints JSON or YAML, such as `withNuxt(antfu(...))`. In that case, put the translated locales in [`ignores`](/integrations/eslint#ignores), so glosslint skips them. For other locales, use the [x18n integration](/integrations/x18n).

## Limits

- `<i18n>` custom blocks in `.vue` files are not read.
- Files parsed by `@eslint/json` are not read. Use `jsonc-eslint-parser` instead.

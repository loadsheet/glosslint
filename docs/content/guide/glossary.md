---
title: glossary.md
navigation.title: glossary.md
navigation.order: 3
description: Define your project's vocabulary in .agents/glossary.md with preferred terms, words to avoid, casing rules, and examples.
icon: i-lucide-file-text
---

`.agents/glossary.md` is a Markdown file that defines your project's vocabulary for people, coding agents, and glosslint. The [CLI](/integrations/cli), ESLint (`glosslint()`), Oxlint, and `fromGlossary()` read it from `.agents/glossary.md` by default, or from another path with `--glossary <path>`, `glossary` in ESLint, `settings.glosslint.glossary` in Oxlint, or `fromGlossary(path)`.

To read a glossary with your team, paste its GitHub link into the [glossary viewer](/viewer). For a private glossary, paste or drop the file itself: it stays in your browser. **Share link** copies a link that carries the glossary, compressed, after the `#`, the part of a link browsers never send to a server.

```md [.agents/glossary.md]
# Glossary

<!-- Format and checks: https://glosslint.loadsheet.dev/guide/glossary -->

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

## eBike

## Day Pass (DP)
Case: context
```

## Corpus fields

Optional file-level fields sit above the first `##` heading, written as comma lists or `-` lists. Any text between `# Glossary` and the first field is prose for readers that glosslint ignores, and so are HTML comments there. A comment among the fields or inside a term is a `G004` error; move it to the introduction. So is a comment with no closing `-->`, which would hide the rest of the file.

| Field | Example | What it does |
| --- | --- | --- |
| `Presets` | `Presets: tech, inclusive` | Merges built-in term lists (`tech`, `inclusive`) before your own terms. See [Presets](/guide/presets). |
| `Allow` | `Allow: check out our, roof rack` | Lists phrases glosslint never flags, so `check out` in `"check out our"` and `rack` in `"roof rack"` pass. |
| `Casing` | `Casing: label sentence, header title` | Sets how `Case: context` terms are capitalized in labels, headers, and sentences. See [Casing rules](/guide/casing) for all styles. |
| `Covers` | `Covers: docs/content/docs/queue` | Applies the glossary to more folders, relative to the root. See [A glossary per folder](#a-glossary-per-folder). |
| `Parent` | `Parent: none` | Starts a fresh chain, so the glossary inherits nothing from the folders above it. See [A glossary per folder](#a-glossary-per-folder). |

## Term fields

Each `##` heading starts one term. All fields below it are optional, so a bare heading like `## eBike` works on its own. Looking at `## Dock` and `## Day Pass (DP)` above:

| Field | What it does |
| --- | --- |
| `What` | One-sentence definition printed on every finding for the term. |
| `How` | How this term differs from nearby ones, such as a dock versus a station. Appears in ESLint and Oxlint messages and as a fallback reason. |
| `Why` | Why the project prefers this term. Appears in `glosslint explain` and as the fallback reason for `Avoid` words. |
| `Avoid` | Words to flag instead of the term, written as a `-` list or comma list. See [Avoid entries](#avoid-entries). |
| `Good` | `-` list of phrases that must pass with no findings for this term. |
| `Bad` | `-` list of phrases that must trigger a finding for this term. |
| `Links` | `-` list of `[title](url)` links using `http://` or `https://`. Findings print the first URL. |
| `Case` | `spelling` by default, `exact` for one form everywhere, or `context` for label, header, and sentence casing. See [Casing rules](/guide/casing). |
| `Casing` | Overrides the glossary's `Casing` for this term, such as `label as-written`. Setting `Casing` without `Case` treats the term as `context`. See [Casing rules](/guide/casing). |
| `Translations` | The term's translation per locale, as `locale: translation`, or a decision: `keep`, `keep (gloss)` or `translate`. See [Translations and forms](#translations-and-forms). |
| `Forms` | Other forms of the term per locale, as `locale: form, form`. A form written `` `/pattern/` ``, in backticks, is a regular expression. See [Translations and forms](#translations-and-forms). |
| `Hints` | A note for translators per locale, as a `-` list of `locale: hint`. See [Translations and forms](#translations-and-forms). |

For options this file has no field for, such as `skip`, `wholeLabel`, or merging corpora, use [`defineCorpus`](/guide/corpus).

## Term headings, abbreviations, and case

Names with a capital after a letter, like `eBike` or `SOS`, infer `exact` casing, and trailing parentheses hold abbreviations checked as `exact`.

::code-group
```md [.agents/glossary.md]
## Dock

## eBike

## Day Pass (DP)
Case: context

## Ride history
Casing: label as-written
```

```json [Parsed]
[
  {
    "term": "Dock"
  },
  {
    "term": "eBike",
    "case": "exact"
  },
  {
    "term": "Day Pass",
    "abbr": ["DP"],
    "case": "context"
  },
  {
    "term": "Ride history",
    "casing": {
      "label": "as-written"
    }
  }
]
```
::

Parentheses only accept comma-separated abbreviations like `(DP, D)`, not notes like `(day ticket)`. Headings with the same letters and digits, such as `Day Pass`, `day-pass`, and `dayPass`, count as the same term.

## Avoid entries

```md
Avoid:
- bay
- rack: Racks are unpowered.
- `zone: west`: Retired name.
```

For short lists, put entries on one line separated by commas, wrapping any word with a comma or colon in backticks:

```md
Avoid: rack, stand, `bay, berth`: Old words.
```

A finding prints the avoid entry's own reason first, then falls back to the term's `Why` and `How`. Plurals ending in `s` or `es` match automatically, so `rack` also flags `"racks"` and suggests `"docks"`. An avoid word that ends in `ed` or `ing` where the term ends in the same word without it keeps that ending in its fix: `automatically imported` under `Auto-import` suggests `"auto-imported"`. An avoid word cannot be the term itself or another term in the same file, so use `Case: exact` if you only want to enforce capitalization. An avoid word split by a space or hyphen that spells a form of the term, such as `pre-rendered` under `Prerendering`, is a spelling: glosslint reports it as `GLOSSLINT_TERM` with the entry's reason and leaves `"prerendered"` alone.

## Translations and forms

`Translations` and `Forms` hold what translators decide per locale. glosslint checks the source text only; it passes both to [x18n's glossary](/integrations/x18n#exporting-your-corpus-to-x18ns-glossary), and `glosslint explain` finds a term by its forms.

```md
## Server route
What: A handler that answers HTTP requests at a path.
Translations:
- fr: route serveur
- de: Server-Route
Forms:
- en: server routes
- fr: routes serveur, route du serveur
```

Each item is a locale, a colon, then the value. A `Translations` item holds one translation, and a `Forms` item lists the forms of that locale separated by commas; wrap a value holding a comma in backticks. Short `Translations` fit on the field's line: `Translations: fr: route serveur, de: Server-Route`. `Forms` is always a `-` list.

A `Translations` value can also say what to do instead of giving a translation:

| Value | Meaning |
| --- | --- |
| `keep` | Keep the term as it is. |
| `keep (couche)` | Keep the term, and explain it once as "couche". |
| `translate` | Translate the term, with no set translation. |
| `` `keep` `` | The translation is the word "keep". Backticks make any value literal. |

A `Forms` entry written `` `/pattern/` ``, in backticks, is a regular expression that a translation of the term may also match, compiled with the `u` flag. A bare `/api/` stays a plain form. A gloss may hold commas, as in `fr: keep (couche, calque)`. `Hints` holds a note for each locale's translators, such as the article to use, and is always a `-` list:

```md
## Layer
Translations:
- fr: keep (couche)
- de: keep
Forms:
- fr: couches, `/calques?/`
Hints:
- de: der Layer, die Layer (nicht "Schicht")
```

The locale is a BCP 47 tag such as `fr`, `de` or `pt-BR`. An item with no locale, a locale that is not a tag, no value, an empty gloss such as `keep ()`, or a pattern that does not compile is `GLOSSLINT_G006`, and a locale listed twice in one field is `GLOSSLINT_G005`. Both keep the file from loading, so a typo never reaches a translator. The source locale's forms, such as `en` above, are other spellings of the term itself, which `glosslint export --merge` uses to find the term in a shared glossary.

## Layout

- Start the file with `# Glossary`, followed by a blank line.
- Put one field per line with no blank lines inside a term or between corpus fields.
- Leave one blank line before each `##` heading and after the introduction.
- Use `-` bullets for list fields, and always write `Good`, `Bad`, and `Links` as `-` lists.
- Keep Markdown formatters such as Prettier off `.agents/glossary.md` because they reflow field lines into one paragraph and indent fields after lists.

Run `glosslint doctor --fix` to put the file into canonical form.

## `glosslint doctor`

`glosslint doctor` checks `.agents/glossary.md` for formatting mistakes, invalid values, and failing examples.

```sh
npx glosslint doctor        # check format, values, and Good/Bad examples
npx glosslint doctor --fix  # rewrite G001 to G003 into canonical form
```

- **Fixable (`GLOSSLINT_G001` to `GLOSSLINT_G003`).** Missing or wrong `# Glossary` title, field-name case, aliases, or close typos, and layout differences. glosslint still loads the file as its fixed form would read, and `doctor --fix` rewrites it.
- **Blocking (`GLOSSLINT_G004` to `GLOSSLINT_G008`).** Unknown or misplaced fields, duplicates, empty or invalid values, bad headings, and avoid-word conflicts. These block loading, and `doctor --fix` leaves the file untouched so it never drops text.

`glosslint doctor` also runs each term's `Good` and `Bad` examples against the file and its `Presets` (`GLOSSLINT_G009`), which does not block loading. `glosslint test` runs those examples against the full loaded corpus, including presets and anything a `--corpus` module adds.

See [Config and glossary errors](/guide/config-errors) for every code and how to fix it.

## A glossary per folder

Any folder may hold its own `.agents/glossary.md`, which applies to that folder and everything under it. A monorepo keeps its shared words at the root and lets each package define its own terms next to its code. `fromGlossaries()` scans down from the root once, skipping `node_modules`, `.git`, and hidden folders, and gives each file the glossaries that reach it, from the root to the nearest.

```md [packages/queue/.agents/glossary.md]
# Glossary

The words of the queue package and its docs page.

Covers: docs/content/docs/queue

## Job
What: One unit of work the queue runs.
```

- `Covers` applies the glossary to more folders, so the package defines `Job` once for its code and its docs page. A covered folder counts at its own depth below the root: here `docs/content/docs/queue` is depth 4, so the queue glossary is nearer there than a `docs/.agents/glossary.md` at depth 1.
- The nearer glossary's term replaces a farther one with the same words, whole. `Allow` lists join, and `Casing` is set per kind by the nearest glossary that sets it.
- A nearer term lifts a farther avoid word with its words, and a nearer avoid word that is a farther term drops that term in the nearer folders, presets loaded there included, until a glossary below defines the term again. Inside one file, an avoid word that is a term is still `G008`.
- A preset a farther glossary loaded is not loaded again, so a term the root writes over it stays.
- `Parent: none` starts a fresh chain, for examples and fixtures that must not inherit the project's words.
- `doctorGlossaries()` checks every glossary, lists each override, and reports `GLOSSLINT_G010` when two glossaries reach one folder at the same depth with the same term, which only `Covers` can cause.

ESLint, Oxlint, x18n, the Nuxt module, and the CLI still read one glossary. See [`fromGlossaries`](/guide/api#fromglossaries) for the API.

## Reading the file from your own tool

Import `fromGlossary` or `readGlossary` from `glosslint` to parse a glossary in JavaScript or TypeScript. For exact parsing rules or readers in another language, read [`src/glossary-text.ts`](https://github.com/words-with-agents/glosslint/blob/main/src/glossary-text.ts).

::code-group
```md [.agents/glossary.md]
# Glossary

<!-- Format and checks: https://glosslint.loadsheet.dev/guide/glossary -->

The words the rider app and the help center use.

Allow: check out our, roof rack
Casing: label sentence, header title

## Dock
What: A powered stand where one bike is locked.
How: A station is a group of docks. Say dock for one stand.
Why: Riders read "dock" on the stand itself.
Avoid:
- rack: Racks are unpowered.
- bay
- `zone: west`: Retired name.
Good:
- Return the bike to any dock
Bad:
- Return the bike to any rack
Links:
- [Docks](https://example.com/docs/docks)

## eBike

## Day Pass (DP)
Case: context

## Ride history
Casing: label as-written
```

```json [corpus.json]
{
  "kind": "glosslint.corpus",
  "terms": [
    {
      "term": "Dock",
      "description": "A powered stand where one bike is locked.",
      "nuance": "A station is a group of docks. Say dock for one stand.",
      "why": "Riders read \"dock\" on the stand itself.",
      "avoid": [
        { "word": "rack", "why": "Racks are unpowered." },
        "bay",
        { "word": "zone: west", "why": "Retired name." }
      ],
      "examples": {
        "good": ["Return the bike to any dock"],
        "bad": ["Return the bike to any rack"]
      },
      "links": [
        { "title": "Docks", "url": "https://example.com/docs/docks" }
      ]
    },
    {
      "term": "eBike",
      "case": "exact"
    },
    {
      "term": "Day Pass",
      "abbr": ["DP"],
      "case": "context"
    },
    {
      "term": "Ride history",
      "casing": { "label": "as-written" }
    }
  ],
  "allow": ["check out our", "roof rack"],
  "casing": {
    "label": "sentence",
    "header": "title"
  }
}
```
::

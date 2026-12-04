// Compiles a corpus into the maps the matcher looks words up in.
import { caseModeOf } from "../kind.ts";
import type { MatcherOptions } from "../matcher.ts";
import type { Corpus } from "../types.ts";
import { escapeRegExp, splitWords, termKey } from "../words.ts";
import { DOTTED_WORDS, endingOf, symbols } from "./forms.ts";
import { type AvoidEntry, type Entry, type Found, inflected, lookup } from "./lookup.ts";

function allowPattern(phrase: string): RegExp {
  const body = phrase.trim().split(/\s+/).map(escapeRegExp).join("[\\s\\-‐‑_]+");
  return new RegExp(`(?<![\\p{L}\\p{N}])${body}(?:e?s)?(?![\\p{L}\\p{N}])`, "giu");
}

/** A corpus compiled for matching. */
export interface MatcherState {
  corpus: Corpus;
  options: MatcherOptions;
  terms: Map<string, Entry>;
  abbrs: Map<string, Entry>;
  /** The keys `tokenize` keeps as one word: those of exact terms and abbreviations. */
  keep: Set<string>;
  /** Terms that take `ed` and `ing`. */
  verbs: Map<string, Entry>;
  /** Terms ending in `ing`, by their key without it. */
  stems: Map<string, Entry>;
  avoids: Map<string, AvoidEntry>;
  allow: RegExp[];
  /** Words whose period ends no sentence. */
  dotted: Set<string>;
  termLimit: number;
  avoidLimit: number;
}

/** The corpus's terms and abbreviations by key, and the most words any of them has. */
function compileTerms(corpus: Corpus) {
  const terms = new Map<string, Entry>();
  const abbrs = new Map<string, Entry>();
  const keep = new Set<string>();
  let maxWords = 1;
  // `defineCorpus` lists terms from lowest to highest precedence, so a later abbreviation or avoid word wins.
  for (const term of corpus.terms) {
    const key = termKey(term.term);
    const { lead, core, trail } = symbols(term.term);
    const entry: Entry = {
      term,
      canonical: term.term,
      mode: caseModeOf(term),
      skip: new Set(term.skip),
      words: splitWords(core || term.term).map((word) => word.toLowerCase()),
      lead,
      trail,
    };
    terms.set(key, entry);
    if (entry.mode === "exact") keep.add(key);
    maxWords = Math.max(maxWords, entry.words.length);
    for (const abbr of term.abbr ?? []) {
      const abbrKey = termKey(abbr);
      const parts = symbols(abbr);
      const words = splitWords(parts.core || abbr).map((w) => w.toLowerCase());
      abbrs.set(abbrKey, {
        ...entry,
        canonical: abbr,
        mode: "abbr",
        words,
        lead: parts.lead,
        trail: parts.trail,
      });
      keep.add(abbrKey);
      maxWords = Math.max(maxWords, words.length);
    }
  }
  return { terms, abbrs, keep, maxWords };
}

/** The terms' avoid words by key, and the most words any of them has. */
function compileAvoids(
  terms: ReadonlyMap<string, Entry>,
  findForm: (key: string) => Found<Entry> | undefined,
) {
  const avoids = new Map<string, AvoidEntry>();
  let maxAvoidWords = 1;
  for (const entry of terms.values()) {
    for (const avoid of entry.term.avoid ?? []) {
      const { word, why } = typeof avoid === "string" ? { word: avoid, why: undefined } : avoid;
      const key = termKey(word);
      // An avoid word with a term's key is a spelling of that term, which the TERM pass reports, and
      // so is one split by a space or hyphen with the key of a term's form, such as `pre-rendered`.
      // `canceling`, written as one word, is a form the writer wants avoided.
      if (terms.has(key) || (/[\s\-‐‑_]/.test(word.trim()) && findForm(key))) continue;
      avoids.delete(key);
      avoids.set(key, {
        term: entry.term,
        entry,
        word,
        ...(why ? { why } : {}),
        caseSensitive: /\p{Lu}{2}/u.test(word),
        ending: endingOf(word, entry.canonical),
      });
      maxAvoidWords = Math.max(maxAvoidWords, splitWords(word).length);
    }
  }
  return { avoids, maxAvoidWords };
}

export function compile(corpus: Corpus, options: MatcherOptions): MatcherState {
  const { terms, abbrs, keep, maxWords } = compileTerms(corpus);
  // Only words take `ed` and `ing`: an exact term is a name, and a term with symbols, such as `C#`, takes no ending.
  const verbs = new Map<string, Entry>();
  const stems = new Map<string, Entry>();
  for (const [key, entry] of terms) {
    if (entry.mode === "exact" || entry.lead || entry.trail) continue;
    verbs.set(key, entry);
    if (key.length > 5 && key.endsWith("ing") && /ing$/i.test(entry.canonical))
      stems.set(key.slice(0, -3), entry);
  }
  const { avoids, maxAvoidWords } = compileAvoids(
    terms,
    (key) => lookup(terms, key) ?? inflected(verbs, stems, key),
  );
  const dotted = new Set(DOTTED_WORDS);
  for (const written of [
    ...[...terms.values(), ...abbrs.values()].map((entry) => entry.canonical),
    ...[...avoids.values()].map((avoid) => avoid.word),
  ]) {
    const last = written.split(/\s+/).at(-1)!;
    if (last.endsWith(".")) dotted.add(last.toLowerCase());
  }
  return {
    corpus,
    options,
    terms,
    abbrs,
    keep,
    verbs,
    stems,
    avoids,
    allow: corpus.allow.map(allowPattern),
    dotted,
    termLimit: maxWords + 1,
    avoidLimit: maxAvoidWords + 1,
  };
}

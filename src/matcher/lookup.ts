// Finds corpus keys in a run of words, as written or inflected.
import type { CaseMode, Term } from "../types.ts";
import { isUpper, splitWords } from "../words.ts";
import { ALNUM, isAllCaps, upperFirst } from "./forms.ts";

export interface Entry {
  term: Term;
  /** The form to write, with any leading or trailing symbols such as the `++` of `Notepad++`. */
  canonical: string;
  mode: CaseMode | "abbr";
  skip: ReadonlySet<string>;
  /** The canonical form's words without its symbols, lowercased. */
  words: string[];
  /** Symbols the canonical form starts with, such as the `.` of `.NET`, which must stand right before the word. */
  lead: string;
  /** Symbols the canonical form ends with, such as the `#` of `C#`, which must stand right after the word. */
  trail: string;
}

export interface AvoidEntry {
  term: Term;
  entry: Entry;
  word: string;
  why?: string;
  caseSensitive: boolean;
  /** The `ed` or `ing` the avoid word ends with, which the fix keeps, or "". */
  ending: string;
}

export interface Hit<T> {
  value: T;
  start: number;
  end: number;
  /** Index of the first word past the hit. */
  next: number;
  /** The ending as written past the matched form, such as `s`, `ES`, `ed` or `ing`, or "". */
  suffix: string;
  /** Letters to drop from the end of the canonical form before the ending goes on: the `e` of `cache` before `ing`, the `ing` of `prerendering`. */
  cut: number;
  /** Whether the ending is `ed` or `ing`, or a form of a term that ends in `ing`, which only a different spelling reports. */
  verb: boolean;
}

/** A key found as written or as one of its inflected forms. */
export interface Found<T> {
  value: T;
  /** Letters of the key past the form, which the text holds as the ending. */
  suffix: number;
  cut?: number;
  verb?: boolean;
}

export interface Word {
  key: string;
  start: number;
  end: number;
}

/** Finds a key in `map`, as written or as a plural ending in `s` or `es`. */
export function lookup<T>(map: ReadonlyMap<string, T>, key: string): Found<T> | undefined {
  const exact = map.get(key);
  if (exact) return { value: exact, suffix: 0 };
  if (key.length > 2 && key.endsWith("s")) {
    const single = map.get(key.slice(0, -1));
    if (single) return { value: single, suffix: 1 };
    const es = key.endsWith("es") ? map.get(key.slice(0, -2)) : undefined;
    if (es) return { value: es, suffix: 2 };
  }
  return undefined;
}

/**
 * Words of a term in another form: `ed` and `ing` endings, with the `e` of `cache` dropped before
 * `ing`, from `verbs`; and the stem forms of a term that ends in `ing`, so `prerendered` and
 * `prerenders` find Prerendering, from `stems`. A doubled consonant, as in `shipped`, is not read.
 */
export function inflected<T>(
  verbs: ReadonlyMap<string, T>,
  stems: ReadonlyMap<string, T>,
  key: string,
): Found<T> | undefined {
  const tries: Array<[stem: string, suffix: number, cut: number, map: ReadonlyMap<string, T>]> = [];
  if (key.endsWith("ing"))
    tries.push([key.slice(0, -3), 3, 0, verbs], [`${key.slice(0, -3)}e`, 3, 1, verbs]);
  if (key.endsWith("ed"))
    tries.push([key.slice(0, -2), 2, 0, verbs], [key.slice(0, -1), 1, 0, verbs]);
  // A stem is its term's key without `ing`, so the term's own canonical form loses three letters.
  tries.push([key, 0, 3, stems]);
  if (key.endsWith("s")) tries.push([key.slice(0, -1), 1, 3, stems]);
  if (key.endsWith("ed")) tries.push([key.slice(0, -2), 2, 3, stems]);
  for (const [stem, suffix, cut, map] of tries) {
    if (stem.length < 3) continue;
    const value = map.get(stem);
    if (value) return { value, suffix, cut, verb: true };
  }
  return undefined;
}

/** The longest run of words from `index` whose joined key `find` knows, up to `max` words. */
export function longest<T>(
  text: string,
  words: readonly Word[],
  index: number,
  max: number,
  gap: (between: string) => boolean,
  find: (key: string) => Found<T> | ReadonlyArray<Found<T> | undefined> | undefined,
  accept: (hit: Hit<T>) => Hit<T> | undefined = (hit) => hit,
): Hit<T> | undefined {
  let count = 1;
  while (
    count < max &&
    index + count < words.length &&
    gap(text.slice(words[index + count - 1]!.end, words[index + count]!.start))
  )
    count++;
  for (let n = count; n >= 1; n--) {
    const run = words.slice(index, index + n);
    const found = find(run.map((word) => word.key).join(""));
    const start = run[0]!.start;
    const end = run.at(-1)!.end;
    for (const candidate of [found].flat()) {
      if (!candidate) continue;
      const hit = accept({
        value: candidate.value,
        start,
        end,
        next: index + n,
        suffix: text.slice(end - candidate.suffix, end),
        cut: candidate.cut ?? 0,
        verb: candidate.verb ?? false,
      });
      if (hit) return hit;
    }
  }
  return undefined;
}

export function identifierWords(text: string): Word[] {
  const words: Word[] = [];
  let cursor = 0;
  for (const word of splitWords(text)) {
    const found = text.indexOf(word, cursor);
    if (found === -1) continue;
    cursor = found + word.length;
    // `splitWords` keeps a `$` inside a word, as in `$dockCount`: the rename leaves it in place.
    const lead = /^[^\p{L}\p{N}]*/u.exec(word)?.[0].length ?? 0;
    const trail = /[^\p{L}\p{N}]*$/u.exec(word)?.[0].length ?? 0;
    const start = found + lead;
    const end = Math.max(start, cursor - trail);
    const key = word.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
    if (key) words.push({ key, start, end });
  }
  return words;
}

/**
 * The separator `part` uses: `_` or `-` between its words, none between camel humps, and for a
 * single word the one joining it to a neighbouring word of `identifier`. A leading `_`, as in
 * `_dockCount`, joins no words, so it is not a separator.
 */
export function separatorOf(part: string, identifier: string, start: number, end: number): string {
  const inner = /[\p{L}\p{N}]([_-])[\p{L}\p{N}]/u.exec(part)?.[1];
  if (inner) return inner;
  if (splitWords(part).length > 1) return "";
  const before = identifier[start - 1] ?? "";
  if (/[_-]/.test(before) && ALNUM.test(identifier[start - 2] ?? "")) return before;
  const after = identifier[end] ?? "";
  if (/[_-]/.test(after) && ALNUM.test(identifier[end + 1] ?? "")) return after;
  return "";
}

/** Writes words in the casing style of `part`, the matched words of an identifier: snake, kebab or camel. */
export function identifierStyle(words: readonly string[], part: string, separator: string): string {
  const upper = isAllCaps(part);
  if (upper) return words.join(separator || "_").toUpperCase();
  if (separator) return words.join(separator);
  const camel = words.map((word, index) => (index === 0 ? word : upperFirst(word))).join("");
  return isUpper(part.charAt(0)) ? upperFirst(camel) : camel;
}

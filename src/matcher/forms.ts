// Casing styles and word forms: plurals, `ed` and `ing`, and where a sentence starts.
import type { CaseStyle } from "../types.ts";
import { isUpper, SMALL_WORDS, splitWords, termKey, WORD } from "../words.ts";

export const ALNUM = /[\p{L}\p{N}]/u;

export const hasLower = (text: string): boolean => /\p{Ll}/u.test(text);
export const isAllCaps = (text: string): boolean => /\p{Lu}.*\p{Lu}/u.test(text) && !hasLower(text);
export const upperFirst = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** Keeps a word's capitals when it has one past its first letter, such as `DP` or `eBike`. */
const keepsCapitals = (word: string): boolean => /^.+\p{Lu}/u.test(word);

/**
 * Words in parentheses keep their case ("(from dock)"), and the first word after a dash or colon
 * starts again, as in "Rentals - At Another Dock".
 */
function titleCase(text: string): string {
  return text.replace(WORD, (word, offset: number) => {
    const before = text.slice(0, offset);
    if (before.split("(").length > before.split(")").length) return word;
    const first = !/\p{L}/u.test(before) || /[-–—:]\s*$/.test(before);
    if (!first && SMALL_WORDS.has(word.toLowerCase())) return word.toLowerCase();
    return word === word.toLowerCase() ? upperFirst(word) : word;
  });
}

export function lowerCase(text: string): string {
  return text.replace(WORD, (word) => (keepsCapitals(word) ? word : word.toLowerCase()));
}

function sentenceCase(text: string, atStart: boolean): string {
  const lower = lowerCase(text);
  return atStart ? upperFirst(lower) : lower;
}

export function applyStyle(style: CaseStyle, text: string, atStart: boolean): string {
  if (style === "title") return titleCase(text);
  if (style === "sentence") return sentenceCase(text, atStart);
  if (style === "lower") return lowerCase(text);
  if (style === "upper") return text.toUpperCase();
  return text;
}

export function squash(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ");
}

/** Words joined by single spaces, without periods, so `Approx. time` and `Approx-time` compare equal. */
export function spaced(text: string): string {
  return text
    .replace(/\./g, "")
    .replace(/[\s\-‐‑_]+/g, " ")
    .trim();
}

/** Whether `written` is `word` with some of its periods left out, ignoring case and word gaps. */
export function periodsFit(written: string, word: string): boolean {
  // A period inside a word, as in `Node.js`, is part of that word, not a gap.
  const flat = (text: string) =>
    text
      .toLowerCase()
      .replace(/(?<=[\p{L}\p{N}])\.(?=[\p{L}\p{N}])/gu, "")
      .replace(/[\s\-‐‑_]+/g, "");
  const w = flat(written);
  const a = flat(word);
  let j = 0;
  for (const char of a) {
    if (char === w[j]) j++;
    else if (char !== ".") return false;
  }
  return j === w.length;
}

/** Splits `C++` into "", "C" and "++": the symbols before the first letter or digit, the rest, and the symbols after the last. */
export function symbols(text: string): { lead: string; core: string; trail: string } {
  const lead = /^[^\p{L}\p{N}]*/u.exec(text)![0];
  const trail = /[^\p{L}\p{N}]*$/u.exec(text.slice(lead.length))![0];
  return { lead, core: text.slice(lead.length, text.length - trail.length), trail };
}

/** Writes `canonical` with the writer's capitals: each word starts as the writer's letter at that place does. */
export function keepCapitals(canonical: string, surface: string): string {
  if (isAllCaps(surface)) return canonical.toUpperCase();
  const letters = Array.from(surface).filter((char) => ALNUM.test(char));
  const chars = Array.from(canonical);
  let index = 0;
  let out = "";
  for (const [position, char] of chars.entries()) {
    if (!ALNUM.test(char)) {
      out += char;
      continue;
    }
    const wordStart = position === 0 || !ALNUM.test(chars[position - 1]!);
    const written = letters[index++];
    out +=
      wordStart && written !== undefined
        ? isUpper(written)
          ? char.toUpperCase()
          : char.toLowerCase()
        : char;
  }
  return index === letters.length ? out : canonical;
}

/** Adds `s`, or `es` after `s`, `x`, `z`, `ch` and `sh`, in capitals when `word` is all caps. */
export function plural(word: string): string {
  const ending = /(?:s|x|z|ch|sh)$/i.test(word) ? "es" : "s";
  return word + (isAllCaps(word) ? ending.toUpperCase() : ending);
}

/**
 * The `ed` or `ing` that `word` ends with where `canonical` ends with the same word without it, as
 * `automatically imported` does for Auto-import, so the fix is "auto-imported". Else "".
 */
export function endingOf(word: string, canonical: string): string {
  const last = splitWords(word).at(-1)?.toLowerCase() ?? "";
  const key = termKey(canonical);
  for (const ending of ["ing", "ed"]) {
    if (!last.endsWith(ending)) continue;
    const stem = last.slice(0, -ending.length);
    if (!(stem.length >= 3 && (key.endsWith(stem) || key.endsWith(`${stem}e`)))) continue;
    // `canceling` avoided for Cancel wants another form than glosslint writes, so its fix is the term.
    return termKey(inflect(canonical, ending)) === termKey(word) ? "" : ending;
  }
  return "";
}

/**
 * Adds `ed` or `ing` to `word`. After a final `e`, `ed` adds only `d` (freed, tied). Before `ing`,
 * `ie` becomes `y` (tying), `ee`, `ye` and `oe` keep their `e` (freeing, dyeing, hoeing), and any
 * other final `e` drops (caching).
 */
export function inflect(word: string, ending: string): string {
  if (ending === "") return word;
  const upper = isAllCaps(word);
  let out = word + ending;
  if (/e$/i.test(word)) {
    if (ending === "ed") out = `${word}d`;
    else if (/ie$/i.test(word)) out = `${word.slice(0, -2)}ying`;
    else if (!/[eyo]e$/i.test(word)) out = `${word.slice(0, -1)}ing`;
  }
  return upper ? out.toUpperCase() : out;
}

export function withSuffix(replace: string, suffix: string, abbr: boolean): string {
  if (suffix === "") return replace;
  if (hasLower(replace) || abbr) return replace + suffix.toLowerCase();
  return replace + suffix;
}

/** Words whose period ends the word, not the sentence, beside those the corpus writes with one, such as `hrs.`. */
export const DOTTED_WORDS = ["e.g.", "i.e.", "vs.", "approx.", "incl.", "excl.", "avg.", "no."];

/**
 * Whether a term at `start` begins a sentence. After a colon, either case is right, so the writer's
 * first letter decides. A period after a word in `dotted`, such as `hrs.`, ends no sentence.
 */
export function atSentenceStart(text: string, start: number, dotted: ReadonlySet<string>): boolean {
  const before = text.slice(0, start);
  if (/^[\s\p{Ps}\p{Pi}"'*_•-]*$/u.test(before)) return true;
  // Each plural form after `|` ("{count} day | {count} days") starts again.
  if (/\|\s*[\p{Ps}\p{Pi}"'*_]*$/u.test(before)) return true;
  const end = /(\S*)([.!?:])["'\p{Pf}\p{Pe}]*\s+[\p{Ps}\p{Pi}"'*_]*$/u.exec(before);
  if (!end) return false;
  if (end[2] === ":") return isUpper(text.charAt(start));
  return !(end[2] === "." && dotted.has(`${end[1]!.toLowerCase()}.`));
}

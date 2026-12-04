import type {
  CaseStyle,
  Corpus,
  Finding,
  FindingCode,
  FixKind,
  Matcher,
  Term,
  TextKind,
} from "./types.ts";
import { capitalise, endSentence, isUpper, splitWords, tokenize, WORD_GAP } from "./words.ts";
import { type MatcherState, compile } from "./matcher/compile.ts";
import {
  applyStyle,
  atSentenceStart,
  hasLower,
  inflect,
  isAllCaps,
  keepCapitals,
  lowerCase,
  periodsFit,
  plural,
  spaced,
  squash,
  upperFirst,
  withSuffix,
} from "./matcher/forms.ts";
import {
  type AvoidEntry,
  type Entry,
  type Found,
  type Hit,
  type Word,
  identifierStyle,
  identifierWords,
  inflected,
  longest,
  lookup,
  separatorOf,
} from "./matcher/lookup.ts";

/** Options for `createMatcher`. */
export interface MatcherOptions {
  /** Report avoid words inside identifiers too. Off by default, since renaming touches every caller. */
  identifierAvoid?: boolean;
}

function makeFinding(
  code: FindingCode,
  start: number,
  end: number,
  text: string,
  term: Term,
  headline: string,
  fix: { kind: FixKind; replace: string } | undefined,
  reason?: string,
): Finding {
  const see = term.links?.[0]?.url;
  const why = reason ?? term.nuance;
  const parts = [
    headline,
    reason && endSentence(capitalise(reason)),
    term.description && `${term.term}: ${endSentence(term.description)}`,
    term.nuance && term.nuance !== reason ? endSentence(term.nuance) : undefined,
    see && `See ${see}`,
  ];
  return {
    code,
    start,
    end,
    text,
    message: parts.filter(Boolean).join(" "),
    ...(why ? { why } : {}),
    ...(fix ? { fix } : {}),
    term,
    ...(see ? { see } : {}),
  };
}

/** The reason of the term's avoid entry written like `written`, such as `pre-rendered: One word.` */
function spellingWhy(term: Term, written: string): string | undefined {
  const flat = (text: string) => spaced(text).toLowerCase();
  for (const avoid of term.avoid ?? [])
    if (typeof avoid !== "string" && avoid.why && flat(avoid.word) === flat(written))
      return avoid.why;
  return undefined;
}

/**
 * Whether `written` is a phrase rather than a split of an exact one-word name: `NuxtApp` is a name,
 * but "Nuxt app" is two words a space apart, each a word of its own. "E Bike" is still `eBike`, since
 * `E` is no word, and so is "Nuxt-app", which joins its words. Listing the spaced form as an avoid
 * word, as the tech preset does for "web assembly", reports it again.
 */
function isPhrase(entry: Entry, written: string): boolean {
  if (entry.mode !== "exact" || /\s/.test(entry.canonical)) return false;
  const words = written.trim().split(/\s+/);
  if (words.length < 2 || words.some((word) => word.replace(/[^\p{L}\p{N}]/gu, "").length < 2))
    return false;
  return !entry.term.avoid?.some(
    (avoid) => squash(typeof avoid === "string" ? avoid : avoid.word) === squash(written),
  );
}

/** A lowercase word against a slash, as in `nuxt/nuxt` or `nuxt/modules`, names a repository or path. */
function againstSlash(text: string, hit: { start: number; end: number }): boolean {
  return (
    !/\p{Lu}/u.test(text.slice(hit.start, hit.end)) &&
    (text[hit.start - 1] === "/" || text[hit.end] === "/")
  );
}

const textGap = (between: string): boolean => WORD_GAP.test(between);
const avoidGap = (between: string): boolean => WORD_GAP.test(between.replace(/^\./, ""));

/** A form of a term: as written, plural, or with `ed` or `ing`. */
function findForm(state: MatcherState, key: string): Found<Entry> | undefined {
  return lookup(state.terms, key) ?? inflected(state.verbs, state.stems, key);
}

// `C++` and the abbreviation `C#` share the key `c`, so both are tried until one's symbols fit.
function findTerm(state: MatcherState, key: string): Array<Found<Entry> | undefined> {
  return [findForm(state, key), lookup(state.abbrs, key)];
}

function startsSentence(state: MatcherState, text: string, start: number): boolean {
  return atSentenceStart(text, start, state.dotted);
}

/** The case style of `term` in `kind` of text, or undefined where casing isn't checked. */
function styleOf(state: MatcherState, term: Term, kind: TextKind): CaseStyle | undefined {
  const casing = state.corpus.casing ?? {};
  const own = term.casing ?? {};
  if (kind === "header") return own.header ?? casing.header ?? own.label ?? casing.label ?? "title";
  if (kind === "label") return own.label ?? casing.label ?? "title";
  if (kind === "sentence") return own.sentence ?? casing.sentence ?? "sentence";
  return undefined;
}

// A term with symbols, such as `C#` or `.NET`, matches only where the text holds them too, and its hit covers them.
function withSymbols(text: string) {
  return (hit: Hit<Entry>): Hit<Entry> | undefined => {
    if (isPhrase(hit.value, text.slice(hit.start, hit.end - hit.suffix.length))) return undefined;
    const { lead, trail } = hit.value;
    if (lead === "" && trail === "") return hit;
    if (trail !== "" && hit.suffix !== "") return undefined;
    if (text.slice(hit.start - lead.length, hit.start) !== lead) return undefined;
    if (text.slice(hit.end, hit.end + trail.length) !== trail) return undefined;
    return { ...hit, start: hit.start - lead.length, end: hit.end + trail.length };
  };
}

function termFinding(
  state: MatcherState,
  text: string,
  hit: Hit<Entry>,
  kind: TextKind,
): Finding | undefined {
  const entry = hit.value;
  const written = text.slice(hit.start, hit.end);
  const surface = written.slice(0, written.length - hit.suffix.length);
  const exact = entry.mode === "exact" || entry.mode === "abbr";
  const canonical = hit.cut ? entry.canonical.slice(0, -hit.cut) : entry.canonical;
  // An abbreviation in lowercase prose is usually another word or a unit: leave it.
  if (entry.mode === "abbr" && !/\p{Lu}/u.test(surface)) return undefined;
  // case-police's rule: a preset term written all lowercase or all caps passes, whatever its spelling.
  if (entry.skip.has("lower") && !/\p{Lu}/u.test(surface)) return undefined;
  if (entry.skip.has("upper") && !hasLower(surface)) return undefined;
  // A fix never spans a line break, since it would join the lines.
  const fixable = !/[\r\n]/.test(written);
  // Context casing applies to labels, headers and sentences only, so comments and unknown text get exact casing alone.
  const style = styleOf(state, entry.term, kind);
  const contextWant =
    entry.mode === "context" && style
      ? applyStyle(style, canonical, startsSentence(state, text, hit.start))
      : undefined;
  // Where the style is ALL CAPS, any term written in capitals fits, abbreviations and exact terms too.
  const shouted = style === "upper" && !hasLower(surface);
  if (squash(surface) !== squash(canonical)) {
    const base = shouted
      ? canonical.toUpperCase()
      : exact
        ? canonical
        : (contextWant ?? keepCapitals(canonical, surface));
    // `cache-ed` and `cache-ing` keep the `e` of `cache` in the text, so the fix inflects it: "cached", "caching".
    const ending = hit.verb ? hit.suffix.toLowerCase() : "";
    const replace =
      ending === "ed" || ending === "ing"
        ? inflect(base, ending)
        : withSuffix(base, hit.suffix, entry.mode === "abbr");
    return makeFinding(
      "GLOSSLINT_TERM",
      hit.start,
      hit.end,
      written,
      entry.term,
      `"${written}" is spelled "${replace}".`,
      fixable ? { kind: "autofix", replace } : undefined,
      spellingWhy(entry.term, written),
    );
  }
  // "Day Passed" in a label is a day that passed, not the term: an `ed` or `ing` form reports only its spelling.
  if (shouted || hit.verb) return undefined;
  if (againstSlash(text, hit)) return undefined;
  const want = exact ? entry.canonical : contextWant;
  const where = exact || contextWant === undefined ? "" : ` in ${kind}s`;
  if (want === undefined || surface.replace(/\s+/g, " ") === want) return undefined;
  const replace = withSuffix(want, hit.suffix, entry.mode === "abbr");
  return makeFinding(
    "GLOSSLINT_CASE",
    hit.start,
    hit.end,
    written,
    entry.term,
    `"${written}" is written "${replace}"${where}.`,
    fixable ? { kind: "autofix", replace } : undefined,
  );
}

function avoidFinding(
  state: MatcherState,
  text: string,
  hit: Hit<AvoidEntry>,
  kind: TextKind,
): Finding | undefined {
  const avoid = hit.value;
  // An abbreviation such as "Approx." keeps its period inside the finding.
  const end =
    hit.suffix === "" && avoid.word.endsWith(".") && text[hit.end] === "." ? hit.end + 1 : hit.end;
  const written = text.slice(hit.start, end);
  const surface = hit.suffix ? written.slice(0, -hit.suffix.length) : written;
  if (!periodsFit(surface, avoid.word)) return undefined;
  if (avoid.caseSensitive && spaced(surface) !== spaced(avoid.word)) return undefined;
  const { entry } = avoid;
  let base: string;
  // An acronym written in capitals, such as "SM", says nothing about the casing around it.
  const style = styleOf(state, entry.term, kind);
  if (style === "upper" && (entry.mode === "context" || !hasLower(surface)))
    base = entry.canonical.toUpperCase();
  else if (entry.mode === "exact" || avoid.caseSensitive) base = entry.canonical;
  else if (entry.mode === "context" && style && kind !== "sentence")
    base = applyStyle(style, entry.canonical, startsSentence(state, text, hit.start));
  else if (entry.mode === "context" && style && style !== "sentence")
    base = applyStyle(style, entry.canonical, false);
  // An avoid word that is itself an acronym, such as `SM`, is always in capitals, so they ask for none.
  else if (isAllCaps(surface) && hasLower(avoid.word)) base = entry.canonical.toUpperCase();
  else if (isUpper(surface.charAt(0))) base = upperFirst(entry.canonical);
  else base = lowerCase(entry.canonical);
  const replace = hit.suffix ? plural(base) : inflect(base, avoid.ending);
  // "a box crate" holds the avoid word "crate", but "a box box" is no fix.
  const words = splitWords(replace).map((word) => word.toLowerCase());
  const before = /([\p{L}\p{N}]+)\s+$/u.exec(text.slice(0, hit.start))?.[1]?.toLowerCase();
  const after = /^\s+([\p{L}\p{N}]+)/u.exec(text.slice(end))?.[1]?.toLowerCase();
  if (before === words[0] || after === words.at(-1)) return undefined;
  // A replacement ending in a period, such as `hrs.`, takes the place of a sentence's own period.
  const stop = replace.endsWith(".") && text[end] === "." ? end + 1 : end;
  return makeFinding(
    "GLOSSLINT_AVOID",
    hit.start,
    stop,
    text.slice(hit.start, stop),
    avoid.term,
    `Use "${replace}" instead of "${written}".`,
    { kind: "suggestion", replace },
    avoid.why ?? avoid.term.why,
  );
}

function checkText(state: MatcherState, text: string, kind: TextKind): Finding[] {
  const tokens = tokenize(text, state.keep);
  const accept = withSymbols(text);
  const findings: Finding[] = [];
  for (let index = 0; index < tokens.length;) {
    const hit = longest(
      text,
      tokens,
      index,
      state.termLimit,
      textGap,
      (key) => findTerm(state, key),
      accept,
    );
    if (!hit) {
      index++;
      continue;
    }
    const finding = termFinding(state, text, hit, kind);
    if (finding) findings.push(finding);
    index = hit.next;
  }
  const findAvoid = (key: string) => lookup(state.avoids, key);
  // A longer avoid entry that doesn't apply here must not hide a shorter one that does.
  const acceptAvoid = (hit: Hit<AvoidEntry>) =>
    avoidFinding(state, text, hit, kind) ? hit : undefined;
  for (let index = 0; index < tokens.length;) {
    // An avoid word may hold a period between words ("Approx. time").
    const hit = longest(text, tokens, index, state.avoidLimit, avoidGap, findAvoid, acceptAvoid);
    const finding = hit && avoidFinding(state, text, hit, kind);
    if (!hit || !finding) {
      index++;
      continue;
    }
    findings.push(finding);
    index = hit.next;
  }
  const label = labelFinding(state, text, kind, tokens, findings, accept);
  if (!label?.fix) return label ? [...findings, label] : findings;
  // The label's fix holds the autofixes inside it, so they report without one of their own.
  const inner = findings.map((finding) => {
    if (finding.fix?.kind !== "autofix") return finding;
    const { fix: _fix, ...rest } = finding;
    return rest;
  });
  return [...inner, label];
}

/**
 * With `wholeLabel`, a label or header in Title Case or ALL CAPS holding a context term is written in
 * that style as a whole, so fixing the term alone doesn't leave "Day Pass prices".
 */
function labelFinding(
  state: MatcherState,
  text: string,
  kind: TextKind,
  tokens: Word[],
  findings: readonly Finding[],
  accept: (hit: Hit<Entry>) => Hit<Entry> | undefined,
): Finding | undefined {
  if (!state.corpus.wholeLabel || (kind !== "label" && kind !== "header")) return undefined;
  let styled: { term: Term; style: CaseStyle } | undefined;
  for (let index = 0; index < tokens.length && !styled;) {
    const hit = longest(
      text,
      tokens,
      index,
      state.termLimit,
      textGap,
      (key) => findTerm(state, key),
      accept,
    );
    if (!hit) {
      index++;
      continue;
    }
    const style = styleOf(state, hit.value.term, kind);
    if (
      hit.value.mode === "context" &&
      !againstSlash(text, hit) &&
      (style === "title" || style === "upper")
    )
      styled = { term: hit.value.term, style };
    index = hit.next;
  }
  if (!styled) return undefined;
  // Read the label as it is once the autofixes are in; an avoid word waits for its suggestion.
  let fixed = text;
  let floor = Infinity;
  for (const finding of [...findings].sort((a, b) => b.start - a.start)) {
    if (finding.fix?.kind !== "autofix" || finding.end > floor) continue;
    fixed = fixed.slice(0, finding.start) + finding.fix.replace + fixed.slice(finding.end);
    floor = finding.start;
  }
  const lead = /^\s*/.exec(fixed)![0].length;
  const body = fixed.trim();
  const want = applyStyle(styled.style, body, true);
  // Text across lines, or with `{count}` placeholders or `|` plural forms, is a template, not one label.
  if (want === body || /[\r\n{}|]/.test(body)) return undefined;
  const start = /^\s*/.exec(text)![0].length;
  const end = text.trimEnd().length;
  const where = styled.style === "upper" ? "ALL CAPS" : "Title Case";
  return makeFinding(
    "GLOSSLINT_CASE",
    start,
    end,
    text.slice(start, end),
    styled.term,
    `"${body}" is written "${want}": ${kind}s are in ${where}.`,
    lead === start ? { kind: "autofix", replace: want } : undefined,
  );
}

function checkIdentifier(state: MatcherState, text: string): Finding[] {
  const words = identifierWords(text);
  const findings: Finding[] = [];
  const anyGap = () => true;
  // An identifier holds no symbols, so a term such as `C++` never matches one.
  const spelled = (key: string) => {
    const found = lookup(state.terms, key);
    return found && found.value.mode !== "exact" && !found.value.lead && !found.value.trail
      ? found
      : undefined;
  };
  for (let index = 0; index < words.length;) {
    const hit = longest(text, words, index, state.termLimit, anyGap, spelled);
    if (!hit) {
      index++;
      continue;
    }
    index = hit.next;
    const written = text.slice(hit.start, hit.end);
    const keys = splitWords(written.slice(0, written.length - hit.suffix.length)).map((word) =>
      word.toLowerCase(),
    );
    if (
      keys.join(" ") === hit.value.words.join(" ") ||
      (isAllCaps(written) && !/[_-]/.test(written))
    )
      continue;
    const separator = separatorOf(written, text, hit.start, hit.end);
    const replace = identifierStyle(hit.value.words, written, separator) + hit.suffix;
    findings.push(
      makeFinding(
        "GLOSSLINT_TERM",
        hit.start,
        hit.end,
        written,
        hit.value.term,
        `Rename "${written}" to "${replace}": the term is "${hit.value.term.term}".`,
        {
          kind: "rename",
          replace,
        },
      ),
    );
  }
  if (!state.options.identifierAvoid) return findings;
  for (let index = 0; index < words.length;) {
    const hit = longest(text, words, index, state.avoidLimit, anyGap, (key) =>
      lookup(state.avoids, key),
    );
    if (!hit) {
      index++;
      continue;
    }
    index = hit.next;
    const written = text.slice(hit.start, hit.end);
    const separator = separatorOf(written, text, hit.start, hit.end);
    const base = identifierStyle(hit.value.entry.words, written, separator);
    const replace = hit.suffix ? plural(base) : base;
    findings.push(
      makeFinding(
        "GLOSSLINT_AVOID",
        hit.start,
        hit.end,
        written,
        hit.value.term,
        `Rename "${written}" to "${replace}".`,
        { kind: "rename", replace },
        hit.value.why ?? hit.value.term.why,
      ),
    );
  }
  return findings;
}

function allowed(state: MatcherState, text: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  for (const pattern of state.allow)
    for (const match of text.matchAll(pattern))
      ranges.push([match.index, match.index + match[0].length]);
  return ranges;
}

/** Compiles a corpus for matching. Build it once and reuse it. */
export function createMatcher(corpus: Corpus, options: MatcherOptions = {}): Matcher {
  const state = compile(corpus, options);
  return {
    corpus,
    check(text: string, kind: TextKind = "unknown"): Finding[] {
      const findings =
        kind === "identifier" ? checkIdentifier(state, text) : checkText(state, text, kind);
      const ranges = findings.length > 0 ? allowed(state, text) : [];
      return findings
        .filter(
          (finding) => !ranges.some(([start, end]) => finding.start >= start && finding.end <= end),
        )
        .sort((a, b) => a.start - b.start || a.code.localeCompare(b.code));
    },
  };
}

/** Finds every problem in `text`, read as `kind` (default `unknown`). */
export function check(matcher: Matcher, text: string, kind?: TextKind): Finding[] {
  return matcher.check(text, kind);
}

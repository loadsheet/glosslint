// Turns a read glossary into its canonical text or into a corpus.
import { defineCorpus, isOneOf } from "../corpus.ts";
import type {
  Avoid,
  Casing,
  CasingKind,
  CaseStyle,
  Corpus,
  Link,
  Term,
  TranslationDecision,
} from "../types.ts";
import {
  type FieldSpec,
  CORPUS_FIELDS,
  TERM_FIELDS,
  PRESETS,
  CASE_MODES,
  CASING,
  LINK,
} from "./scan.ts";
import {
  type FieldNode,
  type TermNode,
  type Doc,
  splitCommas,
  parseAvoid,
  parseLocaleItem,
  parseDecision,
  formPattern,
  coveredFolder,
  isExactName,
  itemText,
  textOf,
} from "./nodes.ts";

export function trimEnd(line: string): string {
  return line.replace(/\s+$/, "");
}

/**
 * The canonical text of a glossary that has only fixable problems: one blank line between the title,
 * each introduction block, the corpus fields and each term, and none inside a term or the corpus fields.
 */
export function serialize(doc: Doc): string {
  const sections: string[] = ["# Glossary"];
  for (const block of doc.intro) sections.push(block.lines.map(trimEnd).join("\n"));
  const fields = (map: Map<string, FieldNode>, specs: readonly FieldSpec[]) =>
    specs.flatMap((spec) => {
      const node = map.get(spec.name);
      return node ? [renderField(node)] : [];
    });
  const corpus = fields(doc.corpus, CORPUS_FIELDS);
  if (corpus.length) sections.push(corpus.join("\n"));
  for (const term of doc.terms)
    sections.push(
      [
        `## ${term.name}${term.abbr.length ? ` (${term.abbr.join(", ")})` : ""}`,
        ...fields(term.fields, TERM_FIELDS),
      ].join("\n"),
    );
  return `${sections.join("\n\n")}\n`;
}

/** A field's lines; the paragraphs of a text field after its first are set off by blank lines. */
function renderField(node: FieldNode): string {
  const { name, kind } = node.spec;
  if (kind === "text") {
    const [first = [""], ...rest] = node.text;
    return [[`${name}:${first[0] ? ` ${first[0]}` : ""}`, ...first.slice(1)], ...rest]
      .map((paragraph) => paragraph.join("\n"))
      .join("\n\n");
  }
  if (kind === "value") return `${name}: ${node.value}`;
  const items = node.items.filter((item) => itemText(item) !== "");
  if (node.form === "inline") return `${name}: ${items.map(itemText).join(", ")}`;
  return [
    `${name}:`,
    ...items.flatMap((item) => [
      `- ${item.lines[0]}`,
      ...item.lines.slice(1).map((line) => `  ${line}`),
    ]),
  ].join("\n");
}

export function buildTerm(node: TermNode): Term {
  const term: Term = { term: node.name };
  const field = (name: string) => node.fields.get(name);
  const items = (name: string) => field(name)?.items.map(itemText).filter(Boolean) ?? [];
  const text = (name: string) => {
    const found = field(name);
    return found ? textOf(found) : "";
  };
  if (text("What")) term.description = text("What");
  if (text("How")) term.nuance = text("How");
  if (text("Why")) term.why = text("Why");
  if (node.abbr.length) term.abbr = node.abbr;
  const avoid: (string | Avoid)[] = items("Avoid").map((raw) => {
    const parsed = parseAvoid(raw);
    return parsed.why ? { word: parsed.word, why: parsed.why } : parsed.word;
  });
  if (avoid.length) term.avoid = avoid;
  const good = items("Good");
  const bad = items("Bad");
  if (good.length || bad.length)
    term.examples = { ...(good.length ? { good } : {}), ...(bad.length ? { bad } : {}) };
  const links: Link[] = items("Links").flatMap((raw) => {
    const match = LINK.exec(raw);
    return match ? [{ title: match[1]!.trim(), url: match[2]! }] : [];
  });
  if (links.length) term.links = links;
  const casing = parseCasing(items("Casing"));
  if (Object.keys(casing).length) term.casing = casing;
  const translations: [string, string][] = [];
  const decisions: [string, TranslationDecision][] = [];
  for (const [locale, value] of localeItems(items("Translations"))) {
    const decision = parseDecision(value);
    if (decision) decisions.push([locale, decision]);
    else translations.push([locale, value]);
  }
  if (translations.length) term.translations = Object.fromEntries(translations);
  if (decisions.length) term.decisions = Object.fromEntries(decisions);
  const forms: [string, string[]][] = [];
  const patterns: [string, string[]][] = [];
  for (const [locale, value] of localeItems(items("Forms"))) {
    const entries = splitCommas(value);
    const sources = entries.flatMap((form) => formPattern(form) ?? []);
    const plain = entries.filter((form) => formPattern(form) === undefined);
    if (plain.length) forms.push([locale, plain]);
    if (sources.length) patterns.push([locale, sources]);
  }
  if (forms.length) term.forms = Object.fromEntries(forms);
  if (patterns.length) term.patterns = Object.fromEntries(patterns);
  const hints = localeItems(items("Hints"));
  if (hints.length) term.hints = Object.fromEntries(hints);
  const mode = field("Case")?.value;
  if (isOneOf(CASE_MODES, mode)) term.case = mode;
  // Casing without Case makes the term `context`, as in defineCorpus, whatever its name.
  else if (!term.casing && isExactName(node.name)) term.case = "exact";
  return term;
}

/** `fr: route serveur` items as `[locale, value]` pairs, in file order. */
function localeItems(raw: readonly string[]): [string, string][] {
  return raw.map((text) => {
    const { locale, value } = parseLocaleItem(text)!;
    return [locale, value];
  });
}

/** `label sentence, sentence as-written` as a `Casing`. */
function parseCasing(pairs: readonly string[]): Casing {
  const casing: Casing = {};
  for (const pair of pairs) {
    const [, kind, style] = CASING.exec(pair)!;
    // CASING matched, so its groups hold one of their alternatives.
    casing[kind as CasingKind] = style as CaseStyle;
  }
  return casing;
}

/** What a glossary adds to the chain of glossaries above it, kept apart so the chain merges each part. */
export interface GlossaryLayer {
  /** The presets its `Presets` names, in order. */
  presets: Corpus[];
  /** Its own terms, `Allow` and `Casing`, without the presets. */
  own: Corpus;
  /** The folders its `Covers` names, relative to the root. */
  covers: string[];
  /** Whether it says `Parent: none`. */
  fresh: boolean;
  /** The line of each own term's heading. */
  lines: ReadonlyMap<Term, number>;
}

/** The corpus of a glossary, presets included, and its layer; `own` maps each term to the node it was built from. */
export function buildCorpus(
  doc: Doc,
  own: ReadonlyMap<Term, TermNode>,
): { corpus: Corpus; layer: GlossaryLayer } {
  const items = (name: string) => doc.corpus.get(name)?.items.map(itemText).filter(Boolean) ?? [];
  const casing = parseCasing(items("Casing"));
  const allow = items("Allow");
  const presets = items("Presets").map((name) => PRESETS[name]!);
  const mine = defineCorpus({
    terms: [...own.keys()],
    ...(allow.length ? { allow } : {}),
    ...(Object.keys(casing).length ? { casing } : {}),
  });
  return {
    corpus: defineCorpus({ extends: [...presets, mine] }),
    layer: {
      presets,
      own: mine,
      covers: items("Covers").map((text) => coveredFolder(text)!),
      fresh: doc.corpus.has("Parent"),
      lines: new Map([...own].map(([term, node]) => [term, node.line])),
    },
  };
}

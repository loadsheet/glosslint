// The glossary format without a file system, so a browser can read a glossary too. `glossary.ts` adds the file.
import { isOneOf, nearest, quoteList } from "./corpus.ts";
import { literalTarget, testCorpus } from "./tools.ts";
import type { Corpus, Term } from "./types.ts";
import { squash, termKey } from "./words.ts";
import {
  type FieldSpec,
  type Item,
  type Block,
  CORPUS_FIELDS,
  TERM_FIELDS,
  PRESETS,
  CASE_MODES,
  CASING,
  LOCALE,
  LOCALE_FIELDS,
  FIELD,
  LINK,
  BARE_URL,
  isFieldLine,
  scan,
} from "./glossary/scan.ts";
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
  isAbbr,
  itemText,
  textOf,
} from "./glossary/nodes.ts";
import {
  type GlossaryLayer,
  trimEnd,
  serialize,
  buildTerm,
  buildCorpus,
} from "./glossary/build.ts";

export type { GlossaryLayer } from "./glossary/build.ts";

/** One problem `readGlossary` found in a glossary file. */
export interface GlossaryProblem {
  /** A stable code, `GLOSSLINT_G001` to `GLOSSLINT_G010`. */
  code: string;
  /** The 1-based line the problem is on. */
  line: number;
  /** What is wrong. */
  why: string;
  /** What to change, or what `glosslint doctor --fix` changes. */
  fix: string;
  /** Whether `glosslint doctor --fix` rewrites it (`G001` to `G003`). */
  fixable: boolean;
  /** The term the problem is in, when it is in one. */
  term?: string;
}

/** The codes of `GlossaryProblem`. */
export const GLOSSARY_PROBLEMS = {
  title: "GLOSSLINT_G001",
  fieldName: "GLOSSLINT_G002",
  layout: "GLOSSLINT_G003",
  noPlace: "GLOSSLINT_G004",
  twice: "GLOSSLINT_G005",
  badValue: "GLOSSLINT_G006",
  badHeading: "GLOSSLINT_G007",
  avoidIsTerm: "GLOSSLINT_G008",
  failingExample: "GLOSSLINT_G009",
  sameDepth: "GLOSSLINT_G010",
} as const;

const P = GLOSSARY_PROBLEMS;
const FIELD_NAMES: ReadonlySet<string> = new Set(
  [...CORPUS_FIELDS, ...TERM_FIELDS].map((spec) => spec.name.toLowerCase()),
);
/** The field of `specs` that `resolve` reads `head` as, typos such as `Whatt:` included. */
const headSpec = (head: string, specs: readonly FieldSpec[]) => {
  const name = FIELD.exec(head)?.[1]?.toLowerCase();
  if (name === undefined) return undefined;
  const near = nearest(
    name,
    specs.map((spec) => spec.name.toLowerCase()),
  );
  return specs.find((spec) => spec.name.toLowerCase() === near);
};
const FIXABLE: ReadonlySet<string> = new Set([P.title, P.fieldName, P.layout]);
/** The problems that leave no corpus: `G004` to `G008`. */
export const BLOCKING: ReadonlySet<string> = new Set([
  P.noPlace,
  P.twice,
  P.badValue,
  P.badHeading,
  P.avoidIsTerm,
]);

/** Where `fromGlossary` looks when it is given no path. */
export const DEFAULT_GLOSSARY = ".agents/glossary.md";

class Reader {
  readonly problems: GlossaryProblem[] = [];
  private readonly blocks: Block[];

  constructor(lines: readonly string[]) {
    this.blocks = scan(lines);
    // Everything after an unclosed comment is inside it, so the glossary would read as empty.
    for (const block of this.blocks)
      if (block.unclosed)
        this.add(
          P.noPlace,
          block.start,
          "An HTML comment has no closing `-->`, so it hides the rest of the file.",
          "Close the comment with `-->`, or remove it.",
        );
  }

  add(code: string, line: number, why: string, fix: string, term?: string): void {
    this.problems.push({
      code,
      line,
      why,
      fix,
      fixable: FIXABLE.has(code),
      ...(term === undefined ? {} : { term }),
    });
  }

  read(): Doc {
    const { blocks } = this;
    let index = 0;
    const title = blocks[0];
    if (title?.kind === "h1") {
      index = 1;
      if (title.text !== "Glossary")
        this.add(
          P.title,
          title.start,
          `The title is "${title.text}", not "Glossary".`,
          `Retitle it "# Glossary".`,
        );
    } else
      this.add(
        P.title,
        title?.start ?? 1,
        "The file does not start with `# Glossary`.",
        "Add `# Glossary` as the first line.",
      );

    const intro: Block[] = [];
    while (index < blocks.length) {
      const block = blocks[index]!;
      if (block.kind === "h2" || (block.kind === "paragraph" && FIELD.test(block.lines[0]!))) break;
      if (block.kind === "h1") this.secondTitle(block);
      else intro.push(block);
      index++;
    }

    // One blank line sets off the title, the introduction, each term and each further paragraph of a
    // field. A term's heading and its fields sit on consecutive lines, as do the corpus fields.
    for (let i = 1; i < blocks.length; i++) {
      const block = blocks[i]!;
      const gap = block.start - blocks[i - 1]!.end - 1;
      const want =
        i <= index ||
        block.kind === "h1" ||
        block.kind === "h2" ||
        (block.kind === "paragraph" &&
          !isFieldLine(block.lines[0]!) &&
          blocks[i - 1]!.kind !== "h2")
          ? 1
          : 0;
      if (gap === want) continue;
      this.add(
        P.layout,
        block.start,
        want === 1
          ? gap === 0
            ? "No blank line before this line."
            : `${gap} blank lines before this line.`
          : gap === 1
            ? "A blank line before this line."
            : `${gap} blank lines before this line.`,
        want === 1
          ? "Leave one blank line before a heading, after the introduction and between the paragraphs of one field."
          : "Remove it: a term's heading and its fields go on consecutive lines.",
      );
    }

    let end = index;
    while (end < blocks.length && blocks[end]!.kind !== "h2") end++;
    const corpus = this.section(blocks.slice(index, end), CORPUS_FIELDS, undefined);

    const terms: TermNode[] = [];
    const seen = new Map<string, string>();
    for (index = end; index < blocks.length; index = end) {
      const heading = blocks[index]!;
      end = index + 1;
      while (end < blocks.length && blocks[end]!.kind !== "h2") end++;
      const parsed = this.heading(heading);
      const fields = this.section(blocks.slice(index + 1, end), TERM_FIELDS, parsed.name);
      const key = termKey(parsed.name);
      if (key !== "") {
        const previous = seen.get(key);
        if (previous !== undefined)
          this.add(
            P.twice,
            heading.start,
            `"${parsed.name}" is written twice: "${previous}" is the same term.`,
            "Merge the two sections into one.",
            parsed.name,
          );
        else seen.set(key, parsed.name);
      }
      terms.push({ line: heading.start, name: parsed.name, abbr: parsed.abbr, fields });
    }
    return { intro, corpus, terms };
  }

  private secondTitle(block: Block): void {
    this.add(
      P.noPlace,
      block.start,
      `A second H1, "${block.text}", has no place in a glossary.`,
      "Remove it, or make it a term with `##`.",
    );
  }

  private heading(block: Block): { name: string; abbr: string[] } {
    const text = block.text ?? "";
    const match = /^(.*?)\s*\(([^()]*)\)$/.exec(text);
    const name = (match ? match[1]! : text).trim();
    const abbr = match ? match[2]!.split(",").map((part) => part.trim()) : [];
    const fail = (why: string, fix: string) => this.add(P.badHeading, block.start, why, fix, name);
    if (termKey(name) === "")
      fail(`The term heading "## ${text}" has no words.`, "Write the term after `## `.");
    else if (/[()]/.test(name) || (match && !abbr.every(isAbbr)))
      fail(
        `The parentheses in "## ${text}" hold more than abbreviations.`,
        "Keep only abbreviations in parentheses, such as `## Day Pass (DP)`, and move the rest to `How`.",
      );
    return { name, abbr: abbr.filter(Boolean) };
  }

  /** Reads the fields of the corpus (`term` undefined) or of one term. */
  private section(
    blocks: readonly Block[],
    specs: readonly FieldSpec[],
    term: string | undefined,
  ): Map<string, FieldNode> {
    const fields = new Map<string, FieldNode>();
    const sink: FieldNode = {
      spec: { name: "", kind: "text" },
      line: 0,
      text: [],
      items: [],
      form: "inline",
      value: "",
      lists: 0,
    };
    let current: FieldNode | undefined;
    const noPlace = (line: number, what: string, fix?: string) =>
      this.add(
        P.noPlace,
        line,
        `${what} has no place in a glossary${term === undefined ? "" : " term"}.`,
        term === undefined
          ? "Move it to the introduction above the first field, or remove it."
          : (fix ?? "Write it as a field, such as `How:`, or remove it."),
        term,
      );

    for (const block of blocks) {
      if (block.kind === "list") {
        if (current === sink) continue;
        if (current?.spec.kind !== "list") {
          noPlace(
            block.start,
            current
              ? `A list after the ${current.spec.name} field`
              : "A list before the first field",
          );
          current = sink;
          continue;
        }
        if (current.lists > 0) {
          this.add(
            P.layout,
            block.start,
            `Blank lines split the list of ${current.spec.name}.`,
            "Write the list's items on consecutive lines.",
            term,
          );
        } else if (current.items.length > 0) {
          this.add(
            P.layout,
            current.line,
            `${current.spec.name} has entries on its line and a list below it.`,
            "Move every entry into the `-` list.",
            term,
          );
        }
        const bullet = block.items!.find((item) => item.bullet !== "-");
        if (bullet)
          this.add(
            P.layout,
            bullet.line,
            `A list item starts with "${bullet.bullet}".`,
            "Start each list item with `-`.",
            term,
          );
        current.form = "list";
        current.lists++;
        current.items.push(...block.items!);
        continue;
      }
      if (block.kind !== "paragraph") {
        if (block.kind === "h1") this.secondTitle(block);
        else if (block.kind === "comment") {
          if (!block.unclosed)
            noPlace(
              block.start,
              "An HTML comment among the fields",
              "Move it to the introduction, or remove it.",
            );
        } else
          noPlace(
            block.start,
            block.kind === "heading"
              ? `The heading "${block.lines[0]!.trim()}"`
              : block.kind === "table"
                ? "A table"
                : "A code block",
          );
        current = sink;
        continue;
      }

      for (const segment of this.segments(block, specs)) {
        const head = FIELD.exec(segment.lines[0]!);
        if (!head) {
          if (current === sink) continue;
          if (current?.spec.kind === "text") current.text.push(segment.lines.map(trimEnd));
          else {
            noPlace(
              segment.line,
              current
                ? `Text after the ${current.spec.name} field`
                : term === undefined
                  ? "Text after the corpus fields"
                  : `Text before the first field of "${term}"`,
            );
            current = sink;
          }
          continue;
        }
        const written = head[1]!;
        const spec = this.resolve(written, specs, segment.line, term);
        if (!spec) {
          current = sink;
          continue;
        }
        if (fields.has(spec.name)) {
          this.add(
            P.twice,
            segment.line,
            `${spec.name} is written twice${term === undefined ? "" : ` in "${term}"`}.`,
            "Merge the two into one field.",
            term,
          );
          current = sink;
          continue;
        }
        const order = specs.indexOf(spec);
        const later = [...fields.values()].find((field) => specs.indexOf(field.spec) > order);
        if (later)
          this.add(
            P.layout,
            segment.line,
            `${spec.name} comes after ${later.spec.name}.`,
            `Write the fields in this order: ${specs.map((field) => field.name).join(", ")}.`,
            term,
          );
        current = this.field(spec, segment.line, head[2] ?? "", segment.lines.slice(1), term);
        fields.set(spec.name, current);
      }
    }
    for (const field of fields.values()) this.check(field, term);
    return fields;
  }

  /**
   * A paragraph's fields: a new one starts at each line that names a field. After a field that is
   * not a text field, an unindented `Word:` line starts one too, so it is reported instead of
   * joining an inline list value. An indented line wraps the value, and so does any line but an
   * exact field name after a comma list line that ends with `,`, such as `de: Ständer`.
   */
  private segments(block: Block, specs: readonly FieldSpec[]): { line: number; lines: string[] }[] {
    const segments = [{ line: block.start, lines: [block.lines[0]!] }];
    for (let i = 1; i < block.lines.length; i++) {
      const line = block.lines[i]!;
      const current = segments.at(-1)!;
      const head = current.lines[0]!;
      const spec = headSpec(head, specs);
      const wraps = spec?.comma === true && current.lines.at(-1)!.trimEnd().endsWith(",");
      const prose = !FIELD.test(head) || spec?.kind === "text";
      const named = FIELD_NAMES.has(FIELD.exec(line)?.[1]?.toLowerCase() ?? "");
      if (
        named ||
        (!wraps && (isFieldLine(line) || (/^\S/.test(line) && FIELD.test(line) && !prose)))
      )
        segments.push({ line: block.start + i, lines: [line] });
      else current.lines.push(line);
    }
    return segments;
  }

  private resolve(
    written: string,
    specs: readonly FieldSpec[],
    line: number,
    term: string | undefined,
  ): FieldSpec | undefined {
    const lower = written.toLowerCase();
    const exact = specs.find((spec) => spec.name === written);
    if (exact) return exact;
    const byCase = specs.find((spec) => spec.name.toLowerCase() === lower);
    const other = term === undefined ? TERM_FIELDS : CORPUS_FIELDS;
    const elsewhere = other.find((spec) => spec.name.toLowerCase() === lower);
    const near = elsewhere
      ? undefined
      : nearest(
          written,
          specs.map((spec) => spec.name.toLowerCase()),
        );
    const spec =
      byCase ?? (near ? specs.find((field) => field.name.toLowerCase() === near) : undefined);
    if (spec) {
      this.add(
        P.fieldName,
        line,
        byCase
          ? `"${written}" is written "${spec.name}".`
          : `"${written}" is not a field; "${spec.name}" is.`,
        `Rename it to "${spec.name}".`,
        term,
      );
      return spec;
    }
    this.add(
      P.noPlace,
      line,
      elsewhere
        ? term === undefined
          ? `${elsewhere.name} is a term field, written before the first term.`
          : `${elsewhere.name} is a glossary field, written inside the term "${term}".`
        : `"${written}" is not a field.`,
      elsewhere
        ? term === undefined
          ? `Move it under the \`##\` heading of its term.`
          : "Move it above the first `##` term."
        : `Use ${quoteList(specs.map((spec) => spec.name))}, or reword the line so it does not start with "${written}:".`,
      term,
    );
    return undefined;
  }

  private field(
    spec: FieldSpec,
    line: number,
    rest: string,
    more: string[],
    term: string | undefined,
  ): FieldNode {
    const node: FieldNode = {
      spec,
      line,
      text: [],
      items: [],
      form: "inline",
      value: "",
      lists: 0,
    };
    if (spec.kind === "text") {
      node.text.push([rest.trim(), ...more.map(trimEnd)]);
      return node;
    }
    const inline = [rest, ...more]
      .map((part) => part.trim())
      .filter(Boolean)
      .join(" ");
    if (spec.kind === "value") {
      node.value = inline;
      return node;
    }
    if (!inline) return node;
    if (spec.comma) {
      // A gloss such as `keep (couche, calque)` holds commas, so Translations doesn't split inside parentheses.
      const parts = splitCommas(inline, { parens: spec.name === "Translations" });
      node.items = parts.map((part) => ({ line, bullet: "", lines: [part] }));
      return node;
    }
    this.add(
      P.layout,
      line,
      `${spec.name} has its entry on the field's line.`,
      `Write ${spec.name} as a \`-\` list.`,
      term,
    );
    node.form = "list";
    node.items = [{ line, bullet: "-", lines: [inline] }];
    return node;
  }

  /** Reports bad values and rewrites bare URLs under `Links` as Markdown links. */
  private check(node: FieldNode, term: string | undefined): void {
    const bad = (line: number, why: string, fix: string) =>
      this.add(P.badValue, line, why, fix, term);
    const { name } = node.spec;
    const empty =
      node.spec.kind === "text"
        ? textOf(node) === ""
        : node.spec.kind === "value"
          ? node.value === ""
          : node.items.every((item) => itemText(item) === "");
    if (empty) {
      bad(node.line, `${name} is empty.`, `Write a value after "${name}:", or remove the field.`);
      return;
    }
    if (name === "Case" && !isOneOf(CASE_MODES, node.value))
      bad(node.line, `Case is "${node.value}".`, `Use ${quoteList(CASE_MODES)}.`);
    if (name === "Parent" && node.value !== "none")
      bad(
        node.line,
        `Parent is "${node.value}".`,
        "Write `Parent: none` to start a fresh chain of glossaries here, or remove the field.",
      );
    const locales = new Map<string, string>();
    for (const item of node.items) {
      const text = itemText(item);
      if (text !== "" && LOCALE_FIELDS.has(name)) {
        this.checkLocaleItem(node, item, locales, term);
        continue;
      }
      if (text === "")
        bad(item.line, `An item of ${name} is empty.`, "Write the item, or remove its line.");
      else if (name === "Covers" && coveredFolder(text) === undefined)
        bad(
          item.line,
          `"${text}" in Covers is not a folder under the root.`,
          "Write a folder relative to the root, such as `docs/content/queue`, with no `..` and no glob.",
        );
      else if (name === "Presets" && !Object.hasOwn(PRESETS, text))
        bad(item.line, `"${text}" is not a preset.`, `Use ${quoteList(Object.keys(PRESETS))}.`);
      else if (name === "Casing" && !CASING.test(text))
        bad(
          item.line,
          `"${text}" is not a casing.`,
          "Write a kind (label, header or sentence) and a style (title, sentence, lower, upper or as-written), such as `label sentence`.",
        );
      else if (name === "Avoid" && termKey(parseAvoid(text).word) === "")
        bad(item.line, `"${text}" has no word to avoid.`, "Write it as `word` or `word: reason`.");
      else if (name === "Links" && !LINK.test(text)) {
        const url = BARE_URL.exec(text)?.[1];
        if (url) {
          this.add(
            P.layout,
            item.line,
            `The link ${url} has no title.`,
            `Write it as [${url}](${url}), or give it a title.`,
            term,
          );
          item.lines = [`[${url}](${url})`];
        } else
          bad(
            item.line,
            `"${text}" is not a link.`,
            "Write it as `[title](https://…)` with an http or https URL.",
          );
      }
    }
  }

  /** Reports a `Translations` or `Forms` item that is not `locale: value`, or whose locale is listed twice. */
  private checkLocaleItem(
    node: FieldNode,
    item: Item,
    seen: Map<string, string>,
    term: string | undefined,
  ): void {
    const { name } = node.spec;
    const text = itemText(item);
    const example = {
      Translations: "`fr: route serveur`",
      Forms: "`fr: routes serveur`",
      Hints: "`de: der Layer, die Layer`",
    }[name];
    const what = { Translations: "translation", Forms: "forms", Hints: "hint" }[name];
    const parsed = parseLocaleItem(text);
    if (!parsed || parsed.locale === "") {
      this.add(
        P.badValue,
        item.line,
        `"${text}" in ${name} has no locale.`,
        `Write it as ${example}: a locale, a colon, then the ${what}.`,
        term,
      );
      return;
    }
    if (!LOCALE.test(parsed.locale)) {
      this.add(
        P.badValue,
        item.line,
        `"${parsed.locale}" in ${name} is not a locale.`,
        "Use a BCP 47 tag such as `fr`, `de` or `pt-BR`.",
        term,
      );
      return;
    }
    if (
      parsed.value === "" ||
      (name === "Forms" && splitCommas(parsed.value).length === 0) ||
      (name === "Translations" && literalTarget(parsed.value) === "")
    ) {
      this.add(
        P.badValue,
        item.line,
        `${parsed.locale} in ${name} has no ${what}.`,
        `Write it after "${parsed.locale}:", or remove the line.`,
        term,
      );
      return;
    }
    if (name === "Translations") {
      const decision = parseDecision(parsed.value);
      if (decision?.decision === "keep-gloss" && decision.gloss === "") {
        this.add(
          P.badValue,
          item.line,
          `${parsed.locale} in Translations keeps the term with an empty gloss.`,
          "Write the gloss inside the parentheses, such as `keep (couche)`, or write `keep`.",
          term,
        );
        return;
      }
    }
    if (name === "Forms")
      for (const form of splitCommas(parsed.value)) {
        const source = formPattern(form);
        if (source === undefined) continue;
        const error = patternError(source);
        if (error === undefined) continue;
        this.add(
          P.badValue,
          item.line,
          `The pattern ${form} in Forms does not compile: ${error}`,
          "Fix the regular expression, which is compiled with the `u` flag.",
          term,
        );
        return;
      }
    const key = parsed.locale.toLowerCase();
    const previous = seen.get(key);
    if (previous !== undefined) {
      this.add(
        P.twice,
        item.line,
        `${name} lists ${parsed.locale} twice${term === undefined ? "" : ` in "${term}"`}.`,
        name === "Forms"
          ? `Merge the two into one \`${previous}:\` line, with the forms separated by commas.`
          : `Keep one \`${previous}:\` line.`,
        term,
      );
      return;
    }
    seen.set(key, parsed.locale);
  }
}

/** Why a pattern does not compile with the `u` flag, or `undefined` when it does. */
function patternError(source: string): string | undefined {
  if (source === "") return "it is empty.";
  try {
    new RegExp(source, "u");
    return undefined;
  } catch (error) {
    // `new RegExp` throws only a SyntaxError.
    return `${(error as SyntaxError).message}.`;
  }
}

/** Reports every avoid word that is a term of the file. */
function avoidTerms(reader: Reader, doc: Doc): void {
  const names = new Map(doc.terms.map((term) => [termKey(term.name), term.name]));
  for (const term of doc.terms) {
    for (const item of term.fields.get("Avoid")?.items ?? []) {
      const { word } = parseAvoid(itemText(item));
      // An avoid word with the term's own key, such as `check-out` for Checkout, is a spelling to report.
      const own = squash(word) === squash(term.name);
      const other = own ? term.name : names.get(termKey(word));
      if (other === undefined || (other === term.name && !own)) continue;
      reader.add(
        P.avoidIsTerm,
        item.line,
        other === term.name
          ? `"${word}" is both the term and one of its avoid words.`
          : `"${word}" is an avoid word of "${term.name}" and a term of its own.`,
        other === term.name
          ? "Remove it from Avoid. To require one casing, write `Case: exact`."
          : `Remove it from the Avoid list of "${term.name}", or remove the term "${other}".`,
        term.name,
      );
    }
  }
}

/** Reports every `Good` example that is reported and every `Bad` one that is not. */
function failingExamples(reader: Reader, doc: Doc, corpus: Corpus, own: Map<Term, TermNode>): void {
  for (const failure of testCorpus(corpus)) {
    const node = own.get(failure.term);
    if (!node) continue;
    const field = node.fields.get(failure.expected === "none" ? "Good" : "Bad");
    const line =
      field?.items.find((item) => itemText(item) === failure.example)?.line ??
      field?.line ??
      node.line;
    const about = failure.findings.find(
      (finding) => termKey(finding.term.term) === termKey(node.name),
    );
    reader.add(
      P.failingExample,
      line,
      failure.expected === "none"
        ? `The good example "${failure.example}" is reported: ${about?.message ?? "a finding"}`
        : `The bad example "${failure.example}" is not reported.`,
      failure.expected === "none"
        ? "Narrow the avoid word, or fix the example."
        : "Add the wording to Avoid, or fix the example.",
      node.name,
    );
  }
}

/** Reads a glossary's text, and with `examples` runs each term's examples too (`G009`). */
export function parseGlossary(
  text: string,
  examples: boolean,
): { problems: GlossaryProblem[]; corpus?: Corpus; fixed?: string; layer?: GlossaryLayer } {
  const lines = text.split(/\r?\n/);
  if (lines.at(-1) === "") lines.pop();
  const reader = new Reader(lines);
  const doc = reader.read();
  avoidTerms(reader, doc);
  const blocked = reader.problems.some((problem) => BLOCKING.has(problem.code));
  let corpus: Corpus | undefined;
  let layer: GlossaryLayer | undefined;
  let fixed: string | undefined;
  if (!blocked) {
    const own = new Map(doc.terms.map((node) => [buildTerm(node), node]));
    ({ corpus, layer } = buildCorpus(doc, own));
    const canonical = serialize(doc);
    if (canonical !== text) {
      fixed = canonical;
      if (!reader.problems.some((problem) => problem.fixable)) {
        const want = canonical.split("\n");
        const have = text.split("\n");
        let at = 0;
        while (at < want.length && want[at] === have[at]) at++;
        reader.add(
          P.layout,
          Math.min(at + 1, have.length),
          "The spacing, indentation or line endings differ from the canonical form.",
          "Use LF line endings, a blank line only before a heading, after the introduction and between the paragraphs of one field, no trailing spaces and one final newline.",
        );
      }
    }
    if (examples) failingExamples(reader, doc, corpus, own);
  }
  const problems = [...reader.problems].sort((a, b) => a.line - b.line);
  return {
    problems,
    ...(corpus ? { corpus } : {}),
    ...(fixed === undefined ? {} : { fixed }),
    ...(layer ? { layer } : {}),
  };
}

/**
 * Reads the text of a glossary file. `corpus` is set when no problem from `G004` to `G008` exists, and
 * `fixed`, the canonical text, when the file can be rewritten and differs from it.
 */
export function readGlossary(text: string): {
  problems: GlossaryProblem[];
  corpus?: Corpus;
  fixed?: string;
} {
  const { problems, corpus, fixed } = parseGlossary(text, true);
  return { problems, ...(corpus ? { corpus } : {}), ...(fixed === undefined ? {} : { fixed }) };
}

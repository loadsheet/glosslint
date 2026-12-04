// Splits a glossary's Markdown into blocks, and names the fields a block may hold.
import { distance } from "../corpus.ts";
import inclusive from "../presets/inclusive.ts";
import tech from "../presets/tech.ts";
import type { CaseMode, Corpus } from "../types.ts";

type FieldKind = "text" | "list" | "value";
export interface FieldSpec {
  name: string;
  kind: FieldKind;
  /** Whether the field also takes a comma list on its own line. */
  comma?: boolean;
}

export const CORPUS_FIELDS: readonly FieldSpec[] = [
  { name: "Presets", kind: "list", comma: true },
  { name: "Allow", kind: "list", comma: true },
  { name: "Casing", kind: "list", comma: true },
  { name: "Covers", kind: "list", comma: true },
  { name: "Parent", kind: "value" },
];
export const TERM_FIELDS: readonly FieldSpec[] = [
  { name: "What", kind: "text" },
  { name: "How", kind: "text" },
  { name: "Why", kind: "text" },
  { name: "Avoid", kind: "list", comma: true },
  { name: "Good", kind: "list" },
  { name: "Bad", kind: "list" },
  { name: "Links", kind: "list" },
  { name: "Case", kind: "value" },
  { name: "Casing", kind: "list", comma: true },
  { name: "Translations", kind: "list", comma: true },
  { name: "Forms", kind: "list" },
  { name: "Hints", kind: "list" },
];
export const ALIASES: Record<string, string> = {
  extends: "Presets",
  description: "What",
  meaning: "What",
  notes: "How",
  nuance: "How",
  see: "Links",
  related: "Links",
  "related links": "Links",
};
export const PRESETS: Record<string, Corpus> = { tech, inclusive };
const FIELD_NAMES = new Set([
  ...[...CORPUS_FIELDS, ...TERM_FIELDS].map((spec) => spec.name.toLowerCase()),
  ...Object.keys(ALIASES),
]);
export const CASE_MODES: readonly CaseMode[] = ["exact", "spelling", "context"];
export const CASING = /^(label|header|sentence)\s+(title|sentence|lower|upper|as-written)$/;
/** A BCP 47 tag such as `fr`, `de` or `pt-BR`. */
export const LOCALE = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;
/** The fields whose items are `locale: value`. */
export const LOCALE_FIELDS: ReadonlySet<string> = new Set(["Translations", "Forms", "Hints"]);
/** A `Translations` value that keeps the term and glosses it, such as `keep (couche)`. */
export const KEEP_GLOSS = /^keep\s*\((.*)\)$/;

const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const ITEM = /^ {0,3}([-*+])(?:[ \t]+(.*))?$/;
const TABLE = /^ {0,3}\|/;
const COMMENT = /^ {0,3}<!--/;
export const FIELD = /^ {0,3}([A-Za-z]+(?: [A-Za-z]+){0,2}):(?:[ \t]+(.*))?$/;
export const LINK = /^\[([^\]]*\S[^\]]*)\]\((https?:\/\/[^\s()]+)\)$/;
export const BARE_URL = /^<?(https?:\/\/[^\s<>()]+)>?$/;

/**
 * Whether a line starts a field: a field name or alias of the corpus or a term, in any case, then `:`.
 * A word of four or more letters one edit from a name, such as `Avod:`, starts one too, so a typo is
 * reported instead of joining the field above it.
 */
export function isFieldLine(line: string): boolean {
  const name = FIELD.exec(line)?.[1]?.toLowerCase();
  if (name === undefined) return false;
  if (FIELD_NAMES.has(name)) return true;
  return /^[a-z]{4,}$/.test(name) && [...FIELD_NAMES].some((field) => distance(name, field) <= 1);
}

export interface Item {
  line: number;
  bullet: string;
  /** The text after the bullet, then each continuation line, trimmed. */
  lines: string[];
}

export interface Block {
  kind: "h1" | "h2" | "heading" | "paragraph" | "list" | "table" | "fence" | "comment";
  /** 1-based first and last line. */
  start: number;
  end: number;
  lines: string[];
  /** A heading's text. */
  text?: string;
  items?: Item[];
  /** Whether an HTML comment runs to the end of the file with no `-->`. */
  unclosed?: boolean;
}

/** Splits the file into Markdown blocks. Blank lines end every block but a fence. */
export function scan(lines: readonly string[]): Block[] {
  const blocks: Block[] = [];
  let i = 0;
  const isBlank = (line: string | undefined) => line === undefined || line.trim() === "";
  const startsBlock = (line: string) =>
    HEADING.test(line) ||
    FENCE.test(line) ||
    ITEM.test(line) ||
    TABLE.test(line) ||
    COMMENT.test(line);
  while (i < lines.length) {
    const line = lines[i]!;
    if (isBlank(line)) {
      i++;
      continue;
    }
    const first = i;
    const fence = FENCE.exec(line)?.[1];
    if (fence) {
      i++;
      const close = new RegExp(`^ {0,3}${fence[0] === "`" ? "`" : "~"}{${fence.length},}[ \\t]*$`);
      while (i < lines.length && !close.test(lines[i]!)) i++;
      i = Math.min(i + 1, lines.length);
      blocks.push({ kind: "fence", start: first + 1, end: i, lines: lines.slice(first, i) });
      continue;
    }
    // An HTML comment is a block of its own, so one right above `Allow:` doesn't pull the field into
    // the introduction, and one right below doesn't join its last entry.
    if (COMMENT.test(line)) {
      while (
        i < lines.length &&
        !lines[i]!.slice(i === first ? line.indexOf("<!--") + 4 : 0).includes("-->")
      )
        i++;
      const unclosed = i === lines.length;
      i = Math.min(i + 1, lines.length);
      blocks.push({
        kind: "comment",
        start: first + 1,
        end: i,
        lines: lines.slice(first, i),
        ...(unclosed ? { unclosed } : {}),
      });
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      const level = heading[1]!.length;
      i++;
      blocks.push({
        kind: level === 1 ? "h1" : level === 2 ? "h2" : "heading",
        start: first + 1,
        end: first + 1,
        lines: [line],
        text: (heading[2] ?? "").trim(),
      });
      continue;
    }
    if (TABLE.test(line)) {
      while (i < lines.length && !isBlank(lines[i]) && TABLE.test(lines[i]!)) i++;
      blocks.push({ kind: "table", start: first + 1, end: i, lines: lines.slice(first, i) });
      continue;
    }
    if (ITEM.test(line)) {
      const items: Item[] = [];
      while (i < lines.length && !isBlank(lines[i])) {
        const current = lines[i]!;
        const item = ITEM.exec(current);
        if (item) items.push({ line: i + 1, bullet: item[1]!, lines: [(item[2] ?? "").trim()] });
        // A Markdown formatter indents a field line that follows a list as the last item's continuation.
        else if (/^[ \t]+\S/.test(current) && !startsBlock(current) && !isFieldLine(current))
          items.at(-1)!.lines.push(current.trim());
        else break;
        i++;
      }
      blocks.push({ kind: "list", start: first + 1, end: i, lines: lines.slice(first, i), items });
      continue;
    }
    while (i < lines.length && !isBlank(lines[i]) && (i === first || !startsBlock(lines[i]!))) i++;
    blocks.push({ kind: "paragraph", start: first + 1, end: i, lines: lines.slice(first, i) });
  }
  return blocks;
}

// A glossary read into fields and terms, and the parsers for one item of a field.
import type { TranslationDecision } from "../types.ts";
import { type FieldSpec, type Item, type Block, KEEP_GLOSS } from "./scan.ts";

export interface FieldNode {
  spec: FieldSpec;
  line: number;
  /** A text field's paragraphs; the first starts with the text on the field's line, which may be empty. */
  text: string[][];
  /** A list or value field's items; a comma list on the field's line gives one item per entry. */
  items: Item[];
  /** Whether a list field is written as a comma list on its line or as `-` items. */
  form: "inline" | "list";
  /** A value field's text. */
  value: string;
  /** How many `-` lists follow the field. */
  lists: number;
}

export interface TermNode {
  line: number;
  name: string;
  abbr: string[];
  fields: Map<string, FieldNode>;
}

export interface Doc {
  intro: Block[];
  corpus: Map<string, FieldNode>;
  terms: TermNode[];
}

/** Splits a comma list, keeping commas inside backticks and, with `parens`, inside parentheses. */
export function splitCommas(text: string, { parens = false } = {}): string[] {
  const parts: string[] = [];
  let current = "";
  let inCode = false;
  let depth = 0;
  for (const char of text) {
    if (char === "`") inCode = !inCode;
    else if (parens && !inCode && char === "(") depth++;
    else if (parens && !inCode && char === ")") depth = Math.max(0, depth - 1);
    if (char === "," && !inCode && depth === 0) {
      parts.push(current);
      current = "";
    } else current += char;
  }
  parts.push(current);
  return parts.map((part) => part.trim()).filter(Boolean);
}

/** `word` or `word: reason`, split at the first colon followed by a space; backticks around the word are dropped. */
export function parseAvoid(raw: string): { word: string; why?: string } {
  const ticked = /^`([^`]*)`(?::(?:\s+([\s\S]*))?)?$/.exec(raw);
  if (ticked) {
    const why = ticked[2]?.trim();
    return why ? { word: ticked[1]!.trim(), why } : { word: ticked[1]!.trim() };
  }
  const at = raw.search(/:(?:\s|$)/);
  if (at < 0) return { word: raw.trim() };
  const why = raw.slice(at + 1).trim();
  return why ? { word: raw.slice(0, at).trim(), why } : { word: raw.slice(0, at).trim() };
}

/** `fr: route serveur` as its locale and value, split at the first colon. */
export function parseLocaleItem(raw: string): { locale: string; value: string } | undefined {
  const at = raw.indexOf(":");
  if (at < 0) return undefined;
  return { locale: raw.slice(0, at).trim(), value: raw.slice(at + 1).trim() };
}

/**
 * A `Translations` value that is a decision rather than a translation: `keep`, `keep (gloss)` or
 * `translate`. Any other value, a backticked one included, is the translation.
 */
export function parseDecision(value: string): TranslationDecision | undefined {
  if (value === "keep") return { decision: "keep" };
  if (value === "translate") return { decision: "translate" };
  const gloss = KEEP_GLOSS.exec(value)?.[1];
  return gloss === undefined ? undefined : { decision: "keep-gloss", gloss: gloss.trim() };
}

/** The source of a `Forms` entry written as `` `/pattern/` ``; a bare `/api/` is a plain form. */
export function formPattern(form: string): string | undefined {
  return /^`\/(.*)\/`$/.exec(form)?.[1];
}

/**
 * A `Covers` item as a folder relative to the root with `/` separators, `""` for the root itself, or
 * `undefined` when it is rooted or names a drive, climbs out with `..`, or is a glob.
 */
export function coveredFolder(text: string): string | undefined {
  const path = text.replaceAll("\\", "/");
  if (path.startsWith("/") || /^[A-Za-z]:/.test(path)) return undefined;
  const parts = path.split("/").filter((part) => part !== "" && part !== ".");
  if (parts.some((part) => part === ".." || /[*?[\]{}]|[!+@]\([^)]*\)/.test(part)))
    return undefined;
  return parts.join("/");
}

/** A single word that is one capital or has a capital after its first letter, such as `DP`, `D` or `eB`. */
export function isAbbr(word: string): boolean {
  return /^(?:\p{Lu}|\S+\p{Lu}\S*)$/u.test(word);
}

/** A capital right after a letter, as in `eBike` or `SOS`, makes a term `exact`. */
export function isExactName(name: string): boolean {
  return /\p{L}\p{Lu}/u.test(name);
}

export const itemText = (item: Item): string => item.lines.join(" ").trim();
export const textOf = (node: FieldNode): string =>
  node.text
    .flat()
    .map((line) => line.trim())
    .filter(Boolean)
    .join(" ");

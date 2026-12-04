import type { Rule } from "eslint";
import { type Classified, classify } from "../kind.ts";
import type { Finding, KindOf, KindSite, TextKind } from "../types.ts";
import { escapeRegExp, isCodeShape } from "../words.ts";
import { isRecord } from "../corpus.ts";
import { identityMap, jsMap, yamlDoubleMap, yamlSingleMap } from "./offsets.ts";

/**
 * An AST node from any of the parsers: ESTree, vue-eslint-parser's template, yaml-eslint-parser or
 * jsonc-eslint-parser. No one type covers them, so other fields are read through `nodeAt`, `nodesAt` and `stringAt`.
 */
export interface Node {
  type: string;
  range: [number, number];
  parent?: Node | null;
  [field: string]: unknown;
}

export function isNode(value: unknown): value is Node {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    typeof value.type === "string" &&
    "range" in value &&
    Array.isArray(value.range)
  );
}

/** The node in `field`, when it holds one. */
export function nodeAt(node: Node, field: string): Node | undefined {
  const value = node[field];
  return isNode(value) ? value : undefined;
}

/** The nodes in the list in `field`; holes, such as those of `[, b] = list`, are left out. */
export function nodesAt(node: Node, field: string): Node[] {
  const value = node[field];
  return Array.isArray(value) ? value.filter(isNode) : [];
}

/** The string in `field`, when it holds one. */
export function stringAt(node: Node, field: string): string | undefined {
  const value = node[field];
  return typeof value === "string" ? value : undefined;
}

/** A piece of text to check, and how to find its findings in the source. */
export interface Site {
  /** The text as the matcher reads it: the cooked string value. */
  text: string;
  kind: TextKind;
  /** Whether only the text's shape decided `kind`, so a fix that depends on it needs a person. */
  guessed: boolean;
  /** Source offset of the raw text that `map` indexes. */
  base: number;
  /** Cooked offset to raw offset, or `undefined` when the source can't be read back exactly. */
  map?: number[];
  /** The source range the text came from, searched when there is no map. */
  within: [number, number];
  /** Whether `replace` can be written into the source as it is. */
  safe: (replace: string) => boolean;
}

/** Where a finding is in the source, and whether a fix may be offered there. */
export interface Placed {
  range: [number, number];
  fixable: boolean;
}

const ALWAYS_IGNORED = ["t", "$t", "te", "tm"];

/** The callees whose first argument `ignoreCallees` replaces by default. */
export const DEFAULT_IGNORE_CALLEES = ["endsWith", "startsWith", "includes", "querySelector*"];

const SKIPPED_ATTRIBUTES = new Set([
  "class",
  "style",
  "id",
  "key",
  "ref",
  "name",
  "to",
  "href",
  "src",
  "icon",
  "type",
  "variant",
  "color",
  "size",
  "slot",
  "is",
  "for",
  // vue-i18n's <i18n-t keypath="..."> names a message, it doesn't show one.
  "keypath",
  "aria-labelledby",
  "aria-describedby",
  "aria-controls",
  "aria-owns",
]);

const COMPARISONS = new Set(["==", "===", "!=", "!==", "<", ">", "<=", ">=", "in", "instanceof"]);

/** Nodes a string passes through without changing what it is. */
const WRAPPERS = new Set([
  "TSAsExpression",
  "TSSatisfiesExpression",
  "TSNonNullExpression",
  "TSTypeAssertion",
  "ParenthesizedExpression",
  "ChainExpression",
]);

/** Nodes a string passes through on its way to the name it is assigned to. */
const NAME_WRAPPERS = new Set([
  ...WRAPPERS,
  "ConditionalExpression",
  "LogicalExpression",
  "ArrayExpression",
  "TemplateLiteral",
  "BinaryExpression",
]);

export function isSkippedAttribute(name: string | undefined): boolean {
  if (name === undefined) return false;
  const lower = name.toLowerCase();
  return SKIPPED_ATTRIBUTES.has(lower) || lower.startsWith("data-");
}

function nameOf(node: Node | null | undefined): string | undefined {
  if (!node) return undefined;
  if (node.type === "Identifier" || node.type === "PrivateIdentifier")
    return stringAt(node, "name");
  if (node.type === "Literal") return stringAt(node, "value");
  if (node.type === "MemberExpression" && !node.computed) return nameOf(nodeAt(node, "property"));
  return undefined;
}

function calleeName(node: Node): string | undefined {
  const callee = nodeAt(node, "callee");
  if (callee?.type === "Identifier") return stringAt(callee, "name");
  if (callee?.type === "MemberExpression") return nameOf(nodeAt(callee, "property"));
  return undefined;
}

function matchesCallee(name: string, patterns: readonly string[]): boolean {
  return patterns.some((pattern) =>
    pattern.endsWith("*") ? name.startsWith(pattern.slice(0, -1)) : name === pattern,
  );
}

/** The attribute or directive argument name of a Vue attribute. */
export function attributeName(attribute: Node): string | undefined {
  const key = nodeAt(attribute, "key");
  if (!key) return undefined;
  if (!attribute.directive) return stringAt(key, "rawName") ?? stringAt(key, "name");
  const argument = nodeAt(key, "argument");
  return argument?.type === "VIdentifier"
    ? (stringAt(argument, "rawName") ?? stringAt(argument, "name"))
    : undefined;
}

/** Whether a string literal or template literal sits where decision 7 says it is code. */
export function isSkippedString(node: Node, ignoreCallees: readonly string[]): boolean {
  let child = node;
  let parent = node.parent;
  while (
    parent &&
    (WRAPPERS.has(parent.type) || (parent.type === "BinaryExpression" && parent.operator === "+"))
  ) {
    child = parent;
    parent = parent.parent;
  }
  if (!parent) return false;
  switch (parent.type) {
    case "ImportDeclaration":
    case "ExportAllDeclaration":
    case "ExportNamedDeclaration":
    case "ImportExpression":
    case "TSExternalModuleReference":
    case "TSImportType":
    case "ImportAttribute":
    case "ImportSpecifier":
    case "ExportSpecifier":
    case "TSLiteralType":
    case "TaggedTemplateExpression":
      return true;
    case "ExpressionStatement":
      return parent.directive !== undefined;
    case "Property":
    case "PropertyDefinition":
    case "MethodDefinition":
    case "AccessorProperty":
    case "TSPropertySignature":
    case "TSAbstractPropertyDefinition":
      // A quoted key with a space is text, such as an export's column header.
      return parent.key === child && !(parent.type === "Property" && isTextKey(child));
    case "TSEnumMember":
      return parent.id === child;
    case "MemberExpression":
      return parent.property === child;
    case "BinaryExpression":
      return COMPARISONS.has(stringAt(parent, "operator") ?? "");
    case "SwitchCase":
      return parent.test === child;
    case "CallExpression":
    case "NewExpression": {
      if (nodesAt(parent, "arguments")[0] !== child) return false;
      const name = calleeName(parent);
      return (
        name !== undefined && (ALWAYS_IGNORED.includes(name) || matchesCallee(name, ignoreCallees))
      );
    }
  }
  return false;
}

function isTextKey(node: Node): boolean {
  return node.type === "Literal" && /\s/.test(stringAt(node, "value") ?? "");
}

/** Decides the kind of a string from what the site builder knows about it. */
export type Decide = (site: KindSite) => Classified;

/** The name `kindOf` reads for a string: the key, variable, attribute or YAML key it belongs to. */
export function stringName(node: Node): string | undefined {
  let child = node;
  let parent = node.parent;
  while (parent && NAME_WRAPPERS.has(parent.type)) {
    if (parent.type === "BinaryExpression" && parent.operator !== "+") break;
    child = parent;
    parent = parent.parent;
  }
  if (!parent) return undefined;
  switch (parent.type) {
    case "Property":
    case "PropertyDefinition":
      return parent.value === child ? nameOf(nodeAt(parent, "key")) : undefined;
    case "VariableDeclarator":
      return nameOf(nodeAt(parent, "id"));
    case "AssignmentExpression":
    case "AssignmentPattern":
      return nameOf(nodeAt(parent, "left"));
    case "VExpressionContainer": {
      const holder = parent.parent;
      if (holder?.type === "VAttribute") return attributeName(holder);
      return "text";
    }
  }
  return undefined;
}

/** The Vue attribute a template expression belongs to, if any. */
function enclosingAttribute(node: Node): Node | undefined {
  for (let current = node.parent; current; current = current.parent) {
    if (current.type === "VAttribute") return current;
    if (current.type === "VElement") return undefined;
  }
  return undefined;
}

function noneOf(...forbidden: string[]): (replace: string) => boolean {
  return (replace) => !forbidden.some((text) => replace.includes(text));
}

const NEWLINES = ["\n", "\r"];
/** U+0000 to U+001F, which JSON allows in a string only escaped. */
const JSON_CONTROL = Array.from({ length: 0x20 }, (_, code) => String.fromCharCode(code));

/** Builds the sites of a JS string literal or template literal, or none when it is skipped. */
export function esSites(
  node: Node,
  source: string,
  ignoreCallees: readonly string[],
  inTemplate: boolean,
  decide: Decide,
): Site[] {
  if (isSkippedString(node, ignoreCallees)) return [];
  if (inTemplate && isSkippedAttribute(attributeNameOf(node))) return [];
  const name = stringName(node);
  if (node.type === "Literal") {
    const text = stringAt(node, "value");
    const literal = stringAt(node, "raw");
    if (text === undefined || literal === undefined || isCodeShape(text)) return [];
    const raw = literal.slice(1, -1);
    const quote = literal.charAt(0);
    // A quoted text key is reported, but renaming it would break every reader of that key.
    const isKey = node.parent?.type === "Property" && node.parent.key === node;
    return [
      {
        text,
        ...decide({ name, text }),
        base: node.range[0] + 1,
        map: jsMap(raw, text),
        within: node.range,
        safe: isKey ? () => false : noneOf(quote, "\\", ...NEWLINES),
      },
    ];
  }
  const quasis = nodesAt(node, "quasis");
  const cookedOf = (quasi: Node) => {
    const { value } = quasi;
    return isRecord(value) && typeof value.cooked === "string" ? value.cooked : null;
  };
  // A template is code when its text, read without the expressions, is: `item-${id}`.
  if (isCodeShape(quasis.map((quasi) => cookedOf(quasi) ?? "").join(""))) return [];
  // Every part of a template is the same kind of text: the kind of the whole, with each expression as a word.
  const { kind, guessed } = decide({
    name,
    text: quasis.map((quasi) => cookedOf(quasi) ?? "").join("x"),
  });
  const sites: Site[] = [];
  for (const quasi of quasis) {
    const cooked = cookedOf(quasi);
    const raw = isRecord(quasi.value) ? quasi.value.raw : undefined;
    if (cooked === null || cooked.trim() === "" || typeof raw !== "string") continue;
    const base = quasi.range[0] + 1;
    const exact = source.slice(base, base + raw.length) === raw;
    sites.push({
      text: cooked,
      kind,
      guessed,
      base,
      map: exact ? jsMap(raw, cooked) : undefined,
      within: quasi.range,
      safe: noneOf("`", "${", "\\"),
    });
  }
  return sites;
}

function attributeNameOf(node: Node): string | undefined {
  const attribute = enclosingAttribute(node);
  return attribute ? attributeName(attribute) : undefined;
}

/** The name a Vue text node's element gives it: the slot of a `<template #header>`, else the tag. */
function elementName(node: Node): string | undefined {
  const element = node.parent;
  if (element?.type !== "VElement") return undefined;
  const tag = stringAt(element, "rawName") ?? stringAt(element, "name") ?? "";
  if (tag !== "template") return tag;
  const startTag = nodeAt(element, "startTag");
  for (const attribute of startTag ? nodesAt(startTag, "attributes") : []) {
    const key = nodeAt(attribute, "key");
    const keyName = key && nodeAt(key, "name");
    if (!attribute.directive || !keyName || keyName.name !== "slot") continue;
    const argument = nodeAt(key, "argument");
    if (argument?.type === "VIdentifier")
      return stringAt(argument, "rawName") ?? stringAt(argument, "name");
  }
  return undefined;
}

/** Builds the site of a Vue template text node. */
export function textSite(node: Node, source: string, decide: Decide): Site | undefined {
  const text = stringAt(node, "value");
  if (text === undefined || text.trim() === "") return undefined;
  const raw = source.slice(node.range[0], node.range[1]);
  return {
    text,
    ...decide({ name: elementName(node), text, shown: true }),
    base: node.range[0],
    map: identityMap(raw, text),
    within: node.range,
    safe: noneOf("<", "&", "{{", "}}"),
  };
}

/** Builds the site of a static Vue attribute value. */
export function attributeSite(attribute: Node, source: string, decide: Decide): Site | undefined {
  const value = nodeAt(attribute, "value");
  if (attribute.directive || !value || value.type !== "VLiteral") return undefined;
  const name = attributeName(attribute);
  const text = stringAt(value, "value");
  if (text === undefined || isSkippedAttribute(name) || text.trim() === "" || isCodeShape(text))
    return undefined;
  let raw = source.slice(value.range[0], value.range[1]);
  let base = value.range[0];
  const quote = /^["']/.test(raw) ? raw.charAt(0) : "";
  if (quote) {
    raw = raw.slice(1, -1);
    base++;
  }
  return {
    text,
    ...decide({ name, text }),
    base,
    map: identityMap(raw, text),
    within: value.range,
    safe: quote
      ? noneOf("&", '"', "'", "<", ...NEWLINES)
      : noneOf("&", '"', "'", "<", ">", "=", "`", " ", "\t", ...NEWLINES),
  };
}

function yamlKeyName(node: Node): string | undefined {
  for (let current = node.parent; current; current = current.parent) {
    if (current.type !== "YAMLPair") continue;
    const key = nodeAt(current, "key");
    const value = key?.type === "YAMLScalar" ? key.value : undefined;
    // A key such as `404:` or `true:` is a number or boolean scalar, still named by its text.
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean")
      return String(value);
    return undefined;
  }
  return undefined;
}

/** Builds the site of a YAML string value; keys are never checked. */
export function yamlSite(node: Node, decide: Decide): Site | undefined {
  const text = stringAt(node, "value");
  if (text === undefined || text.trim() === "") return undefined;
  const parent = node.parent;
  if (parent?.type === "YAMLPair" && parent.key === node) return undefined;
  const name = yamlKeyName(node);
  const raw = stringAt(node, "raw") ?? "";
  const site = { text, ...decide({ name, text, shown: true }), within: node.range };
  switch (node.style) {
    case "plain":
      return {
        ...site,
        base: node.range[0],
        map: /[\r\n]/.test(raw) ? undefined : identityMap(raw, text),
        safe: noneOf("#", ":", ",", "[", "]", "{", "}", ...NEWLINES),
      };
    case "single-quoted":
      return {
        ...site,
        base: node.range[0] + 1,
        map: yamlSingleMap(raw.slice(1, -1), text),
        safe: noneOf("'", ...NEWLINES),
      };
    case "double-quoted":
      return {
        ...site,
        base: node.range[0] + 1,
        map: yamlDoubleMap(raw.slice(1, -1), text),
        safe: noneOf('"', "\\", ...NEWLINES),
      };
    default:
      // Block scalars fold and indent their lines, so a finding is placed but never fixed.
      return { ...site, base: node.range[0], safe: () => false };
  }
}

function jsonKeyName(node: Node): string | undefined {
  for (let current = node.parent; current; current = current.parent) {
    if (current.type !== "JSONProperty") continue;
    const key = nodeAt(current, "key");
    if (key?.type === "JSONIdentifier") return stringAt(key, "name");
    return key && stringAt(key, "value");
  }
  return undefined;
}

/** Builds the site of a JSON string value; keys are never checked. */
export function jsonSite(node: Node, decide: Decide): Site | undefined {
  const text = stringAt(node, "value");
  const raw = stringAt(node, "raw");
  if (text === undefined || raw === undefined || text.trim() === "") return undefined;
  const parent = node.parent;
  if (parent?.type === "JSONProperty" && parent.key === node) return undefined;
  return {
    text,
    ...decide({ name: jsonKeyName(node), text, shown: true }),
    base: node.range[0] + 1,
    map: jsMap(raw.slice(1, -1), text),
    within: node.range,
    safe: noneOf(raw.charAt(0), "\\", ...JSON_CONTROL),
  };
}

/**
 * Places a site's findings in the source. With a map each offset is exact; without one each finding's
 * text is searched for in the site's source, in order, and no fix is offered.
 */
export function place(site: Site, source: string, findings: readonly Finding[]): Placed[] {
  let cursor = site.within[0];
  return findings.map((finding) => {
    const map = site.map;
    if (map) {
      const start = site.base + map[finding.start]!;
      const end = site.base + map[finding.end]!;
      return { range: [start, end], fixable: !finding.fix || site.safe(finding.fix.replace) };
    }
    const pattern = new RegExp(escapeRegExp(finding.text.trim()).replace(/\s+/g, "\\s+"), "gu");
    pattern.lastIndex = cursor;
    const area = source.slice(0, site.within[1]);
    const match = pattern.exec(area);
    if (!match) return { range: site.within, fixable: false };
    cursor = match.index + match[0].length;
    return { range: [match.index, cursor], fixable: false };
  });
}

/** Builds the listener that hands every checkable string of a file to `onSite`. */
export function stringListener(
  context: Rule.RuleContext,
  ignoreCallees: readonly string[],
  kindOf: KindOf | undefined,
  onSite: (site: Site) => void,
): Rule.RuleListener {
  const source = context.sourceCode.text;
  const file = context.filename;
  const decide: Decide = (site) => classify({ ...site, file }, kindOf);
  // Every parser's node passes `isNode`; the check only turns the listener's ESTree type into `Node`.
  const on = (build: (node: Node) => Site | Site[] | undefined) => (node: unknown) => {
    if (isNode(node)) for (const site of [build(node) ?? []].flat()) onSite(site);
  };
  const es = (inTemplate: boolean) =>
    on((node) =>
      node.type === "Literal" && typeof node.value !== "string"
        ? undefined
        : esSites(node, source, ignoreCallees, inTemplate, decide),
    );
  const script: Rule.RuleListener = {
    Literal: es(false),
    TemplateLiteral: es(false),
    YAMLScalar: on((node) => yamlSite(node, decide)),
    JSONLiteral: on((node) => jsonSite(node, decide)),
  };
  // `parserServices` is typed `any`: vue-eslint-parser adds `defineTemplateBodyVisitor`, other parsers don't.
  const services: {
    defineTemplateBodyVisitor?: (template: object, script: object) => Rule.RuleListener;
  } = context.sourceCode.parserServices ?? {};
  if (!services.defineTemplateBodyVisitor) return script;
  return services.defineTemplateBodyVisitor(
    {
      VText: on((node) => textSite(node, source, decide)),
      VAttribute: on((node) => attributeSite(node, source, decide)),
      Literal: es(true),
      TemplateLiteral: es(true),
    },
    script,
  );
}

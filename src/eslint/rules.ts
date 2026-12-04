import type { Rule } from "eslint";
import { caseModeOf } from "../kind.ts";
import { createMatcher } from "../matcher.ts";
import type { Corpus, Finding, FindingCode, KindOf, Matcher } from "../types.ts";
import { splitWords } from "../words.ts";
import {
  isNode,
  type Node,
  nodeAt,
  nodesAt,
  place,
  type Site,
  stringAt,
  stringListener,
} from "./sites.ts";

/** What the rules need besides the corpus. */
export interface RuleSettings {
  /** Callees whose first argument is skipped, besides `t`, `$t`, `te` and `tm`. */
  ignoreCallees: readonly string[];
  /** Whether `identifier` reports avoid words too. */
  identifierAvoid: boolean;
  /** Decides a string's kind before glosslint's own `kindOf`. */
  kindOf?: KindOf;
}

export type RuleName = "term" | "avoid" | "comment" | "identifier";

/** The corpus and settings a rule uses on one file. */
export interface Binding {
  corpus: Corpus;
  settings: RuleSettings;
}

/**
 * Gives the rules their corpus and settings when they start on a file. ESLint binds them once, when the
 * config is built; Oxlint has no config hook, so its binding reads the glossary from the first file's context.
 */
export type Bind = (context: Rule.RuleContext) => Binding;

const matchers = new WeakMap<Corpus, Matcher>();
const identifierMatchers = new WeakMap<Corpus, Matcher>();

/** One matcher per corpus, and a second one per corpus for identifiers when avoid words count there. */
function matcherFor(corpus: Corpus, identifierAvoid = false): Matcher {
  const cache = identifierAvoid ? identifierMatchers : matchers;
  let matcher = cache.get(corpus);
  if (!matcher) {
    matcher = createMatcher(corpus, { identifierAvoid });
    cache.set(corpus, matcher);
  }
  return matcher;
}

const messages: Record<FindingCode | "suggest", string> = {
  GLOSSLINT_TERM: "{{message}}",
  GLOSSLINT_AVOID: "{{message}}",
  GLOSSLINT_CASE: "{{message}}",
  suggest: 'Change to "{{replace}}".',
};

const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();

function docs(description: string): Rule.RuleMetaData["docs"] {
  return { description, url: "https://glosslint.loadsheet.dev/integrations/eslint" };
}

/**
 * Reports findings of a site, with an autofix for TERM and CASE and a suggestion for AVOID. Where only the
 * text's shape decided its kind, a `context` term's fix is a suggestion too, since the guess may be wrong.
 */
function report(
  context: Rule.RuleContext,
  site: Site,
  findings: readonly Finding[],
  codes: ReadonlySet<FindingCode>,
): void {
  const wanted = findings.filter((finding) => codes.has(finding.code));
  if (wanted.length === 0) return;
  const { sourceCode } = context;
  const placed = place(site, sourceCode.text, wanted);
  for (const [index, finding] of wanted.entries()) {
    const { range, fixable } = placed[index]!;
    const loc = {
      start: sourceCode.getLocFromIndex(range[0]),
      end: sourceCode.getLocFromIndex(range[1]),
    };
    const replace = finding.fix?.replace;
    const fix =
      fixable && replace !== undefined
        ? (fixer: Rule.RuleFixer) => fixer.replaceTextRange(range, replace)
        : undefined;
    const base = { loc, messageId: finding.code, data: { message: oneLine(finding.message) } };
    const auto =
      finding.fix?.kind === "autofix" && !(site.guessed && caseModeOf(finding.term) === "context");
    if (auto) context.report({ ...base, fix: fix ?? null });
    else
      context.report({
        ...base,
        suggest: fix ? [{ messageId: "suggest", data: { replace: replace! }, fix }] : [],
      });
  }
}

const STRING_CODES = new Set<FindingCode>(["GLOSSLINT_TERM", "GLOSSLINT_CASE"]);
const AVOID_CODES = new Set<FindingCode>(["GLOSSLINT_AVOID"]);
const ALL_CODES = new Set<FindingCode>(["GLOSSLINT_TERM", "GLOSSLINT_AVOID", "GLOSSLINT_CASE"]);

function stringRule(
  bind: Bind,
  codes: ReadonlySet<FindingCode>,
  meta: Rule.RuleMetaData,
): Rule.RuleModule {
  return {
    meta: { schema: [], messages, ...meta },
    create(context) {
      const { corpus, settings } = bind(context);
      const matcher = matcherFor(corpus);
      return stringListener(context, settings.ignoreCallees, settings.kindOf, (site) =>
        report(context, site, matcher.check(site.text, site.kind), codes),
      );
    },
  };
}

/** Comments that configure a tool rather than say something. */
const DIRECTIVE =
  /^\s*(?:eslint|global|globals|exported|jshint|istanbul|c8|v8|prettier-ignore|oxlint|biome|@ts-|ts-|#?(?:end)?region\b|\/\s*<reference)/;

function commentRule(bind: Bind): Rule.RuleModule {
  return {
    meta: {
      type: "suggestion",
      docs: docs("Check comments against the corpus: spellings, avoid words and exact casing."),
      fixable: "code",
      hasSuggestions: true,
      schema: [],
      messages,
    },
    create(context) {
      const matcher = matcherFor(bind(context).corpus);
      const { sourceCode } = context;
      const source = sourceCode.text;
      const check = (comment: {
        value: string;
        range?: [number, number] | undefined;
        type: string;
      }) => {
        if (!comment.range || DIRECTIVE.test(comment.value)) return;
        const base = source.indexOf(comment.value, comment.range[0]);
        if (base === -1) return;
        const text = comment.value;
        const site: Site = {
          text,
          kind: "comment",
          guessed: false,
          base,
          map: Array.from({ length: text.length + 1 }, (_, index) => index),
          within: comment.range,
          safe: (replace) =>
            comment.type === "Line" || comment.type === "YAMLComment"
              ? !/[\r\n]/.test(replace)
              : !replace.includes("*/") && !replace.includes("-->"),
        };
        report(context, site, matcher.check(text, "comment"), ALL_CODES);
      };
      return {
        Program() {
          for (const comment of sourceCode.getAllComments()) check(comment);
          // vue-eslint-parser puts the template's comments on `templateBody`, which ESTree's Program lacks.
          const { ast } = sourceCode;
          const template =
            "templateBody" in ast && isNode(ast.templateBody) ? ast.templateBody : undefined;
          for (const comment of template ? nodesAt(template, "comments") : []) {
            const value = stringAt(comment, "value");
            if (value !== undefined) check({ value, range: comment.range, type: comment.type });
          }
        },
      };
    },
  };
}

/** The identifiers a declaration introduces: variables, functions, params, classes and properties. */
function declaredNames(node: Node): Node[] {
  const names: Node[] = [];
  const binding = (target: Node | undefined) => {
    if (!target) return;
    if (target.type === "Identifier") names.push(target);
    else if (target.type === "AssignmentPattern") binding(nodeAt(target, "left"));
    else if (target.type === "RestElement") binding(nodeAt(target, "argument"));
    else if (target.type === "TSParameterProperty") binding(nodeAt(target, "parameter"));
    else if (target.type === "ArrayPattern")
      for (const element of nodesAt(target, "elements")) binding(element);
    else if (target.type === "ObjectPattern")
      for (const property of nodesAt(target, "properties")) {
        if (property.type === "RestElement") binding(property);
        // `{ apiField }` keeps a name it was given; only an alias is the writer's own name.
        else if (!property.shorthand) binding(nodeAt(property, "value"));
      }
  };
  const key = nodeAt(node, "key");
  switch (node.type) {
    case "VariableDeclarator":
      binding(nodeAt(node, "id"));
      break;
    case "FunctionDeclaration":
    case "FunctionExpression":
    case "ArrowFunctionExpression":
      binding(nodeAt(node, "id"));
      for (const param of nodesAt(node, "params")) binding(param);
      break;
    case "ClassDeclaration":
    case "ClassExpression":
      binding(nodeAt(node, "id"));
      break;
    case "Property":
      if (node.parent?.type === "ObjectExpression" && !node.computed && !node.shorthand)
        if (key?.type === "Identifier") names.push(key);
      break;
    case "PropertyDefinition":
    case "MethodDefinition":
    case "AccessorProperty":
      if (!node.computed && node.kind !== "constructor")
        if (key?.type === "Identifier" || key?.type === "PrivateIdentifier") names.push(key);
      break;
  }
  return names;
}

function identifierRule(bind: Bind): Rule.RuleModule {
  return {
    meta: {
      type: "suggestion",
      docs: docs("Check how declared names split into words. Suggests a rename, never fixes."),
      schema: [],
      messages,
    },
    create(context) {
      const { corpus, settings } = bind(context);
      const matcher = matcherFor(corpus, settings.identifierAvoid);
      const { sourceCode } = context;
      const seen = new Set<Node>();
      const check = (node: unknown) => {
        if (!isNode(node)) return;
        for (const id of declaredNames(node)) {
          const name = stringAt(id, "name");
          if (seen.has(id) || name === undefined) continue;
          seen.add(id);
          // A name written with escapes, such as `re\u0043hargePoint`, has no offsets to report at.
          const start = id.range[0] + (id.type === "PrivateIdentifier" ? 1 : 0);
          if (!sourceCode.text.startsWith(name, start)) continue;
          // A one-word term says nothing about how a name splits: `allowList` is fine for "allowlist".
          const findings = matcher
            .check(name, "identifier")
            .filter(
              (finding) =>
                finding.code !== "GLOSSLINT_TERM" || splitWords(finding.term.term).length > 1,
            );
          for (const finding of findings)
            context.report({
              loc: {
                start: sourceCode.getLocFromIndex(start + finding.start),
                end: sourceCode.getLocFromIndex(start + finding.end),
              },
              messageId: finding.code,
              data: { message: oneLine(finding.message) },
            });
        }
      };
      return {
        VariableDeclarator: check,
        FunctionDeclaration: check,
        FunctionExpression: check,
        ArrowFunctionExpression: check,
        ClassDeclaration: check,
        ClassExpression: check,
        Property: check,
        PropertyDefinition: check,
        MethodDefinition: check,
        AccessorProperty: check,
      };
    },
  };
}

/** The four rules, with the corpus and settings `bind` gives them on each file. */
export function createRules(bind: Bind): Record<RuleName, Rule.RuleModule> {
  return {
    term: stringRule(bind, STRING_CODES, {
      type: "suggestion",
      docs: docs("Spell terms as the corpus does, with the casing it asks for."),
      fixable: "code",
      hasSuggestions: true,
    }),
    avoid: stringRule(bind, AVOID_CODES, {
      type: "suggestion",
      docs: docs("Report words the corpus says to avoid, and suggest the term."),
      hasSuggestions: true,
    }),
    comment: commentRule(bind),
    identifier: identifierRule(bind),
  };
}

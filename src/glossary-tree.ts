// A glossary per folder: each `.agents/glossary.md` applies to its folder's subtree and the folders its
// `Covers` names, and a file's corpus merges the glossaries that reach it, from the root to the nearest.
import { readFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { globSync } from "tinyglobby";
import { defineCorpus } from "./corpus.ts";
import { glossaryPath, loadGlossary } from "./glossary.ts";
import {
  DEFAULT_GLOSSARY,
  GLOSSARY_PROBLEMS,
  type GlossaryLayer,
  type GlossaryProblem,
  parseGlossary,
} from "./glossary-text.ts";
import { toPosix } from "./posix.ts";
import type { Corpus, Term } from "./types.ts";
import { termKey } from "./words.ts";

/** The folders no scan walks into. */
export const IGNORED_FOLDERS = ["**/node_modules/**", "**/.git/**"];

/** The glossaries under a root, and the corpus each file gets from them. */
export interface GlossaryTree {
  /** Every glossary found, as absolute paths, sorted. */
  readonly files: readonly string[];
  /** The glossaries that apply to `file`, from the root to the nearest. */
  chainFor(file: string): readonly string[];
  /** The merged corpus of `file`'s chain: the same object for every file with the same chain. */
  corpusFor(file: string): Corpus;
}

/** One term of a glossary that changes what a glossary above it says, as `doctorGlossaries` lists it. */
export interface GlossaryOverride {
  /**
   * `term`: the term replaces the one above with its words. `drop`: an avoid word of the term is a term
   * above, which no longer applies here. `unavoid`: the term is an avoid word above, which is no longer reported.
   */
  kind: "term" | "drop" | "unavoid";
  /** The glossary and the line of the term's heading. */
  file: string;
  line: number;
  term: string;
  /** The glossary above, and its term that is replaced, dropped or whose avoid word is lifted. */
  over: { file: string; line: number; term: string };
}

/** One glossary's problems, as `readGlossary` gives them, plus `G010`. */
export interface GlossaryReport {
  file: string;
  problems: GlossaryProblem[];
  fixed?: string;
}

interface Node {
  file: string;
  layer: GlossaryLayer;
  /** The folders the glossary applies to: its own, then each one `Covers` names. */
  scopes: { folder: string; depth: number }[];
}

function discover(root: string): string[] {
  // `**/` skips the root's own `.agents` folder unless hidden folders are walked, which would walk `.git` too.
  return globSync([DEFAULT_GLOSSARY, `**/${DEFAULT_GLOSSARY}`], {
    cwd: root,
    absolute: true,
    ignore: IGNORED_FOLDERS,
  })
    .map((file) => resolve(file))
    .sort();
}

function isInside(folder: string, path: string): boolean {
  const rest = relative(folder, path);
  return rest === "" || (rest !== ".." && !rest.startsWith(`..${sep}`) && !isAbsolute(rest));
}

function nodeOf(root: string, file: string, layer: GlossaryLayer): Node {
  const own = dirname(dirname(file));
  const folders = [own, ...layer.covers.map((folder) => join(root, folder))];
  return {
    file,
    layer,
    scopes: folders.map((folder) => {
      const path = relative(root, folder);
      return { folder, depth: path === "" ? 0 : path.split(sep).length };
    }),
  };
}

/**
 * The glossaries that reach `path`, each at the depth of the deepest of its folders that holds it, from
 * the shallowest; glossaries above the deepest `Parent: none` are cut.
 */
function reach(nodes: readonly Node[], path: string): { node: Node; depth: number }[] {
  const reached = nodes
    .flatMap((node) => {
      const depths = node.scopes
        .filter((scope) => isInside(scope.folder, path))
        .map((scope) => scope.depth);
      return depths.length > 0 ? [{ node, depth: Math.max(...depths) }] : [];
    })
    .sort((a, b) => a.depth - b.depth);
  const cut = reached.findLast((entry) => entry.node.layer.fresh)?.depth ?? 0;
  return reached.filter((entry) => entry.depth >= cut);
}

const avoidWords = (term: Term): string[] =>
  (term.avoid ?? []).map((avoid) => (typeof avoid === "string" ? avoid : avoid.word));

/**
 * Folds a chain as `defineCorpus({ extends })` does, with two steps more: a preset a glossary above
 * loaded is not loaded again, and an avoid word that is a term above drops that term.
 */
function merge(layers: readonly GlossaryLayer[]): Corpus {
  let parts: Corpus[] = [];
  const loaded = new Set<Corpus>();
  for (const layer of layers) {
    const drops = new Set(layer.own.terms.flatMap(avoidWords).map(termKey));
    if (parts.length > 0 && drops.size > 0) {
      const above = defineCorpus({ extends: parts });
      parts = [{ ...above, terms: above.terms.filter((term) => !drops.has(termKey(term.term))) }];
    }
    parts.push(...layer.presets.filter((preset) => !loaded.has(preset)), layer.own);
    for (const preset of layer.presets) loaded.add(preset);
  }
  return defineCorpus({ extends: parts });
}

/**
 * Reads every `.agents/glossary.md` under `root` (the current folder by default), skipping
 * `node_modules`, `.git` and hidden folders. Throws a `GlosslintConfigError` as `fromGlossary` does when a
 * glossary cannot be read, or `GLOSSLINT_C009` for `<root>/.agents/glossary.md` when there is none.
 */
export function fromGlossaries(options: { root?: string | URL } = {}): GlossaryTree {
  const root = glossaryPath(options.root ?? ".");
  const found = discover(root);
  const files = found.length > 0 ? found : [join(root, DEFAULT_GLOSSARY)];
  const nodes = files.map((file) => nodeOf(root, file, loadGlossary(file).layer));
  const corpora = new Map<string, Corpus>();
  const chainOf = (file: string) => reach(nodes, resolve(file)).map((entry) => entry.node);
  return {
    files,
    chainFor: (file) => chainOf(file).map((node) => node.file),
    corpusFor(file) {
      const chain = chainOf(file);
      const key = chain.map((node) => node.file).join("\n");
      let corpus = corpora.get(key);
      if (!corpus) {
        corpus = merge(chain.map((node) => node.layer));
        corpora.set(key, corpus);
      }
      return corpus;
    },
  };
}

/**
 * Reads every glossary under `root` as `glosslint doctor` does, never throwing: each file's problems,
 * `G010` for a term two glossaries define for one folder at the same depth, and every override.
 */
export function doctorGlossaries(options: { root?: string | URL } = {}): {
  reports: GlossaryReport[];
  overrides: GlossaryOverride[];
} {
  const root = glossaryPath(options.root ?? ".");
  const shown = (file: string) => toPosix(relative(root, file));
  const nodes: Node[] = [];
  const reports = discover(root).map((file) => {
    const { problems, fixed, layer } = parseGlossary(readFileSync(file, "utf8"), true);
    if (layer) nodes.push(nodeOf(root, file, layer));
    return { file, problems, ...(fixed === undefined ? {} : { fixed }) };
  });
  const overrides: GlossaryOverride[] = [];
  const seen = new Set<string>();
  for (const node of nodes) {
    const report = reports.find((entry) => entry.file === node.file)!;
    const line = (term: Term) => node.layer.lines.get(term)!;
    for (const scope of node.scopes) {
      for (const { node: other, depth } of reach(nodes, scope.folder)) {
        if (other === node) continue;
        const theirs = new Map(other.layer.own.terms.map((term) => [termKey(term.term), term]));
        const at = (term: Term) => ({
          file: other.file,
          line: other.layer.lines.get(term)!,
          term: term.term,
        });
        for (const term of node.layer.own.terms) {
          const same = theirs.get(termKey(term.term));
          if (depth === scope.depth) {
            const key = `${other.file}\n${node.file}\n${termKey(term.term)}`;
            if (!same || other.file > node.file || seen.has(key)) continue;
            seen.add(key);
            report.problems.push({
              code: GLOSSARY_PROBLEMS.sameDepth,
              line: line(term),
              why: `"${term.term}" is also a term of ${shown(other.file)}, and both glossaries reach ${shown(scope.folder) || "the root"} at the same depth, so neither is nearer.`,
              fix: "Define the term in one of the two glossaries, or remove the `Covers` entry that makes them meet.",
              fixable: false,
              term: term.term,
            });
            continue;
          }
          const found: [GlossaryOverride["kind"], Term][] = [];
          if (same) found.push(["term", same]);
          for (const word of avoidWords(term)) {
            const dropped = theirs.get(termKey(word));
            if (dropped) found.push(["drop", dropped]);
          }
          for (const above of other.layer.own.terms)
            if (avoidWords(above).some((word) => termKey(word) === termKey(term.term)))
              found.push(["unavoid", above]);
          for (const [kind, above] of found) {
            const override = {
              kind,
              file: node.file,
              line: line(term),
              term: term.term,
              over: at(above),
            };
            const key = JSON.stringify(override);
            if (seen.has(key)) continue;
            seen.add(key);
            overrides.push(override);
          }
        }
      }
    }
    report.problems.sort((a, b) => a.line - b.line);
  }
  return { reports, overrides };
}

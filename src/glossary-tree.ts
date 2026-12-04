// A glossary per folder: each `.agents/glossary.md` applies to its folder's subtree and the folders its
// `Covers` names, and a file's corpus merges the glossaries that reach it, from the root to the nearest.
import { readFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { globSync } from "tinyglobby";
import { defineCorpus } from "./corpus.ts";
import { glossaryPath, loadGlossary, noGlossary } from "./glossary.ts";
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
const IGNORED_FOLDERS = ["**/node_modules/**", "**/.git/**"];

/** The glossaries under a root, and the corpus each file gets from them. */
export interface GlossaryTree {
  /** Every glossary found, as absolute paths, sorted. */
  readonly files: readonly string[];
  /** The glossaries that apply to `file`, from the root to the nearest. A relative `file` resolves from the root. */
  chainFor(file: string): readonly string[];
  /**
   * The merged corpus of `file`'s chain, resolved from the root as in `chainFor`: the same object for
   * every file with the same chain.
   */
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
    followSymbolicLinks: false,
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

function dropKeys(term: Term, ownKeys: ReadonlySet<string>): string[] {
  return avoidWords(term)
    .map(termKey)
    .filter((key) => !ownKeys.has(key));
}

/**
 * Folds a chain as `defineCorpus({ extends })` does, with two steps more: a preset a glossary above
 * loaded is not loaded again, and an avoid word that is a term above drops that term for the rest of
 * the chain, presets included, until a nearer glossary defines the term itself.
 */
function merge(layers: readonly GlossaryLayer[]): Corpus {
  let parts: Corpus[] = [];
  const loaded = new Set<Corpus>();
  const dropped = new Set<string>();
  for (const layer of layers) {
    const inherited = new Set(
      defineCorpus({ extends: parts }).terms.map((term) => termKey(term.term)),
    );
    const ownKeys = new Set(layer.own.terms.map((term) => termKey(term.term)));
    for (const key of layer.own.terms.flatMap((term) => dropKeys(term, ownKeys)))
      if (inherited.has(key)) dropped.add(key);
    for (const key of ownKeys) dropped.delete(key);
    parts.push(...layer.presets.filter((preset) => !loaded.has(preset)));
    for (const preset of layer.presets) loaded.add(preset);
    if (dropped.size > 0) {
      const above = defineCorpus({ extends: parts });
      parts = [{ ...above, terms: above.terms.filter((term) => !dropped.has(termKey(term.term))) }];
    }
    parts.push(layer.own);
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
  const files = discover(root);
  if (files.length === 0) throw noGlossary(join(root, DEFAULT_GLOSSARY));
  const nodes = files.map((file) => nodeOf(root, file, loadGlossary(file).layer));
  const corpora = new Map<string, Corpus>();
  const chainOf = (file: string) => reach(nodes, resolve(root, file)).map((entry) => entry.node);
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

/** The own terms a chain leaves in effect, by key, with the glossary that defines each. */
function inherited(chain: readonly { node: Node }[]): Map<string, { node: Node; term: Term }> {
  const terms = new Map<string, { node: Node; term: Term }>();
  for (const { node } of chain) {
    for (const word of node.layer.own.terms.flatMap(avoidWords)) terms.delete(termKey(word));
    for (const term of node.layer.own.terms) terms.set(termKey(term.term), { node, term });
  }
  return terms;
}

/**
 * Reads every glossary under `root` as `glosslint doctor` does: each file's problems, `G010` for a
 * term two glossaries define for one folder at the same depth, and every override. Filesystem errors
 * such as a discovered glossary being unreadable propagate to the caller.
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
    const ownKeys = new Set(node.layer.own.terms.map((term) => termKey(term.term)));
    for (const scope of node.scopes) {
      const reached = reach(nodes, scope.folder);
      const before = reached.slice(
        0,
        reached.findIndex((entry) => entry.node === node),
      );
      for (const { node: other, depth } of before) {
        if (depth !== scope.depth) continue;
        const theirs = new Set(other.layer.own.terms.map((term) => termKey(term.term)));
        for (const term of node.layer.own.terms) {
          const key = `${other.file}\n${node.file}\n${termKey(term.term)}`;
          if (!theirs.has(termKey(term.term)) || seen.has(key)) continue;
          seen.add(key);
          report.problems.push({
            code: GLOSSARY_PROBLEMS.sameDepth,
            line: line(term),
            why: `"${term.term}" is also a term of ${shown(other.file)}, and both glossaries reach ${shown(scope.folder) || "the root"} at the same depth, so neither is nearer.`,
            fix: "Define the term in one of the two glossaries, or remove the `Covers` entry that makes them meet.",
            fixable: false,
            term: term.term,
          });
        }
      }
      const terms = inherited(before);
      for (const term of node.layer.own.terms) {
        const found: [GlossaryOverride["kind"], { node: Node; term: Term } | undefined][] = [
          ["term", terms.get(termKey(term.term))],
          ...dropKeys(term, ownKeys).map(
            (key): [GlossaryOverride["kind"], { node: Node; term: Term } | undefined] => [
              "drop",
              terms.get(key),
            ],
          ),
        ];
        if (!terms.has(termKey(term.term)))
          for (const above of terms.values())
            if (avoidWords(above.term).some((word) => termKey(word) === termKey(term.term)))
              found.push(["unavoid", above]);
        for (const [kind, above] of found) {
          if (!above) continue;
          const override = {
            kind,
            file: node.file,
            line: line(term),
            term: term.term,
            over: {
              file: above.node.file,
              line: above.node.layer.lines.get(above.term)!,
              term: above.term.term,
            },
          };
          const key = JSON.stringify(override);
          if (seen.has(key)) continue;
          seen.add(key);
          overrides.push(override);
        }
      }
    }
    report.problems.sort((a, b) => a.line - b.line);
  }
  return { reports, overrides };
}

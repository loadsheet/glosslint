import { existsSync, readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isCorpus } from "./corpus.ts";
import { isBareSpecifier, resolveCorpusModule } from "./corpus-module.ts";
import { DEFAULT_GLOSSARY, GLOSSARY_PROBLEMS, readGlossary } from "./glossary.ts";
import type { GlossaryProblem } from "./glossary.ts";
import { toPosix } from "./posix.ts";
import type { Corpus } from "./types.ts";

/** Where a command reads and writes, so tests can run commands without a process. */
export interface CliIo {
  /** The folder paths and the corpus module are resolved from. */
  cwd: string;
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  /** The automatic color default, used when neither color flag is given. */
  color?: boolean;
}

/** Options every command takes. */
export interface CommandOptions {
  /**
   * A module whose default export is a corpus, such as one that calls `defineCorpus`: a path, or a
   * package specifier such as `glosslint/presets/tech`, resolved from `cwd` and then from glosslint.
   */
  corpus?: string;
  /** The glossary file, read when there is no `corpus`. Default: `.agents/glossary.md` in `cwd`. */
  glossary?: string;
  /** Color the output. Default: `io.color`. */
  color?: boolean;
}

/** Codes of the errors the CLI prints itself, next to the corpus's `GLOSSLINT_C00x`. */
export const CLI_ERRORS = {
  noCorpus: "GLOSSLINT_C009",
  loadModule: "GLOSSLINT_C010",
  notCorpus: "GLOSSLINT_C008",
  usage: "GLOSSLINT_USAGE",
  failed: "GLOSSLINT_ERROR",
} as const;

/** An error the CLI prints as a tree and exits 2 on: a bad corpus or a bad command line. */
export class CliError extends Error {
  readonly code: string;
  readonly why: string;
  readonly fix: string;
  readonly term?: string;
  readonly corpus?: string;

  constructor(options: { code: string; why: string; fix: string; term?: string; corpus?: string }) {
    super(options.why);
    this.code = options.code;
    this.why = options.why;
    this.fix = options.fix;
    if (options.term !== undefined) this.term = options.term;
    if (options.corpus !== undefined) this.corpus = options.corpus;
  }
}

export interface ConfigErrorLike {
  code: string;
  why: string;
  fix: string;
  term?: string;
}

// Matched by shape: a corpus module that imports another copy of glosslint throws that copy's class.
export function isConfigError(error: unknown): error is Error & ConfigErrorLike {
  return (
    error instanceof Error &&
    error.name === "GlosslintConfigError" &&
    "code" in error &&
    typeof error.code === "string" &&
    "fix" in error &&
    typeof error.fix === "string"
  );
}

export function displayPath(cwd: string, file: string): string {
  return toPosix(relative(cwd, file)) || ".";
}

/** What `loadCorpus` read: a corpus module, or a glossary file it then never checks. */
export interface LoadedCorpus {
  corpus: Corpus;
  /** The absolute path of the file read. */
  file: string;
  from: "module" | "glossary";
}

/** Finds the corpus: the `corpus` module, else the `glossary` file, else `.agents/glossary.md` in `cwd`. */
export async function loadCorpus(
  cwd: string,
  options: { corpus?: string; glossary?: string } = {},
): Promise<LoadedCorpus> {
  const { corpus, glossary } = options;
  if (corpus !== undefined && glossary !== undefined)
    throw usage(
      "--corpus and --glossary both name the corpus.",
      "Pass one of them: --glossary for a glossary file, --corpus for a module that exports a corpus.",
    );
  if (corpus !== undefined) return importCorpus(cwd, corpus);
  return loadGlossary(cwd, glossary ?? DEFAULT_GLOSSARY, glossary !== undefined);
}

/** `G004` to `G008`: the problems only a person can fix, which leave no corpus. */
function leavesNoCorpus(problem: GlossaryProblem): boolean {
  return !problem.fixable && problem.code !== GLOSSARY_PROBLEMS.failingExample;
}

/** `takesCorpus`: whether the command also takes `--corpus`, which `doctor` does not. */
export function missingGlossary(
  cwd: string,
  file: string,
  given: boolean,
  takesCorpus: boolean,
): CliError {
  const shown = displayPath(cwd, file);
  const pass = takesCorpus ? "--glossary <path> or --corpus <module>" : "--glossary <path>";
  return new CliError({
    code: CLI_ERRORS.noCorpus,
    why: given ? `The glossary "${shown}" does not exist.` : `No glossary at ${shown}.`,
    fix: given
      ? "Check the path given to --glossary."
      : `Create ${shown} with \`# Glossary\` and a \`## Term\` section per term, or pass ${pass}.`,
  });
}

/** Reads a glossary file as a corpus, or throws its first problem that leaves no corpus. */
function loadGlossary(cwd: string, path: string, given: boolean): LoadedCorpus {
  const file = resolve(cwd, path);
  if (!existsSync(file)) throw missingGlossary(cwd, file, given, true);
  const { problems, corpus } = readGlossary(readFileSync(file, "utf8"));
  if (corpus) return { corpus, file, from: "glossary" };
  const blocking = problems.filter(leavesNoCorpus);
  const first = blocking[0]!;
  const doctor = given ? `glosslint doctor --glossary ${path}` : "glosslint doctor";
  const more =
    blocking.length > 1
      ? ` ${count(blocking.length - 1, "more problem")}: run \`${doctor}\` to list them.`
      : "";
  throw new CliError({
    code: first.code,
    why: `${displayPath(cwd, file)}:${first.line}: ${first.why}`,
    fix: `${first.fix}${more}`,
    ...(first.term === undefined ? {} : { term: first.term }),
  });
}

/** Imports the module given to `--corpus` and returns its default export, which must be a corpus. */
async function importCorpus(cwd: string, given: string): Promise<LoadedCorpus> {
  const path = resolve(cwd, given);
  const file = resolveCorpusModule(cwd, given);
  if (file === undefined)
    throw new CliError({
      code: CLI_ERRORS.noCorpus,
      why: `The corpus module "${given}" does not exist.`,
      fix: isBareSpecifier(given)
        ? "Check the path given to --corpus, or install the package that exports it."
        : "Check the path given to --corpus.",
    });
  const shown = file === path ? displayPath(cwd, file) : given;
  let loaded: { default?: unknown };
  try {
    loaded = await import(pathToFileURL(file).href);
  } catch (error) {
    if (isConfigError(error)) throw Object.assign(error, { corpus: shown });
    throw new CliError({
      code: CLI_ERRORS.loadModule,
      why: `Could not load ${shown}: ${error instanceof Error ? error.message : String(error)}`,
      fix: "Fix the error in the module, then run glosslint again.",
      corpus: shown,
    });
  }
  if (!isCorpus(loaded.default))
    throw new CliError({
      code: CLI_ERRORS.notCorpus,
      why: `${shown} does not export a corpus as its default export.`,
      fix: "End the module with `export default defineCorpus({ … })`.",
      corpus: shown,
    });
  return { corpus: loaded.default, file, from: "module" };
}

export function usage(why: string, fix: string): CliError {
  return new CliError({ code: CLI_ERRORS.usage, why, fix });
}

export function useColor(options: CommandOptions, io: CliIo): boolean {
  return options.color ?? io.color ?? false;
}

export const count = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

#!/usr/bin/env node
import { realpathSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";
import { cac } from "cac";
import { tree } from "readerly/tree";
import pkg from "../package.json" with { type: "json" };
import { runCheck, DEFAULT_BASELINE } from "./cli-check.ts";
import type { CheckOptions } from "./cli-check.ts";
import { runExport } from "./cli-export.ts";
import type { ExportOptions } from "./cli-export.ts";
import {
  CLI_ERRORS,
  CliError,
  count,
  displayPath,
  isConfigError,
  loadCorpus,
  missingGlossary,
  usage,
  useColor,
} from "./cli-corpus.ts";
import type { CliIo, CommandOptions, ConfigErrorLike } from "./cli-corpus.ts";
import { formatDoctor } from "./format.ts";
import { DEFAULT_GLOSSARY, readGlossary } from "./glossary.ts";
import type { GlossaryProblem } from "./glossary.ts";
import { createStyle } from "./style.ts";
import { explain, explainMatches, printCorpus, testCorpus } from "./tools.ts";
import type { CorpusTestFailure, Finding } from "./types.ts";

export { checkFileText, maskMarkdown } from "./check-text.ts";

/** Options of `glosslint print`. */
export interface PrintOptions extends CommandOptions {
  /** `md` (default) or `json`. */
  format?: string;
}

/** Options of `glosslint doctor`. */
export interface DoctorOptions {
  /** The glossary file. Default: `.agents/glossary.md` in `cwd`. */
  glossary?: string;
  /** Rewrite the file in canonical form when that drops no text. */
  fix?: boolean;
  /** `text` (default) or `json`. */
  format?: string;
  /** Color the output. Default: `io.color`. */
  color?: boolean;
}

/** One problem of the glossary, as `glosslint doctor --format json` prints it. */
export interface DoctorProblem extends GlossaryProblem {
  /** The glossary, relative to `cwd`. */
  file: string;
}

/** The JSON `glosslint doctor` prints: the problems left, and how many `--fix` fixed. */
export interface DoctorReport {
  problems: DoctorProblem[];
  summary: { file: string; problems: number; fixable: number; fixed: number };
}

function describe(finding: Finding): string {
  if (finding.code === "GLOSSLINT_AVOID")
    return `"${finding.text}" is an avoid word for ${finding.term.term}.`;
  const replace = finding.fix?.replace ?? finding.term.term;
  return finding.code === "GLOSSLINT_CASE"
    ? `"${finding.text}" is written "${replace}".`
    : `"${finding.text}" is spelled "${replace}".`;
}

function failureLines(failure: CorpusTestFailure): string[] {
  const key = failure.term.term;
  if (failure.expected === "none") {
    const about = failure.findings.filter((finding) => finding.term.term === key);
    const avoid = about.some((finding) => finding.code === "GLOSSLINT_AVOID");
    return [
      `good example "${failure.example}" was flagged:`,
      ...about.map(describe),
      avoid
        ? "└ narrow the avoid word or move the example"
        : "└ fix the example or the term's spelling",
    ];
  }
  if (failure.findings.length === 0)
    return [
      `bad example "${failure.example}" was not flagged.`,
      '└ add the wording to "avoid" or fix the example',
    ];
  return [
    `bad example "${failure.example}" was flagged only for other terms:`,
    ...failure.findings.map(describe),
    '└ add the wording to "avoid" or fix the example',
  ];
}

/** `glosslint test`: checks every term's good and bad examples. Exits 1 when one fails. */
export async function runTest(options: CommandOptions, io: CliIo): Promise<number> {
  const { corpus } = await loadCorpus(io.cwd, options);
  const style = createStyle(useColor(options, io));
  const tested = corpus.terms.filter(
    (term) => (term.examples?.good?.length ?? 0) + (term.examples?.bad?.length ?? 0) > 0,
  );
  if (tested.length === 0) {
    io.stdout("No term has examples.\n");
    return 0;
  }
  const failures = testCorpus(corpus);
  const width = Math.max(...tested.map((term) => term.term.length)) + 2;
  const indent = " ".repeat(width + 2);
  const lines: string[] = [];
  let failing = 0;
  for (const term of tested) {
    const own = failures.filter((failure) => failure.term === term);
    const name = term.term.padEnd(width);
    if (own.length === 0) {
      const good = term.examples?.good?.length ?? 0;
      const bad = term.examples?.bad?.length ?? 0;
      lines.push(`${style("green", "✓")} ${name}${good} good, ${bad} bad`);
      continue;
    }
    failing++;
    const details = own.flatMap(failureLines);
    lines.push(`${style("red", "✗")} ${name}${details[0]}`);
    for (const detail of details.slice(1)) lines.push(`${indent}${detail}`);
  }
  io.stdout(`${lines.join("\n")}\n\n${count(tested.length, "term")}, ${failing} failing.\n`);
  return failing > 0 ? 1 : 0;
}

/** `glosslint print`: writes the corpus as a Markdown glossary or as JSON. */
export async function runPrint(options: PrintOptions, io: CliIo): Promise<number> {
  const format = options.format ?? "md";
  if (format !== "md" && format !== "json")
    throw usage(`--format is "${format}".`, "Use --format md or --format json.");
  const { corpus } = await loadCorpus(io.cwd, options);
  io.stdout(printCorpus(corpus, format));
  return 0;
}

/** `glosslint explain`: what the corpus says about a word or phrase. Exits 1 when no term matches. */
export async function runExplain(
  query: string,
  options: CommandOptions,
  io: CliIo,
): Promise<number> {
  const { corpus } = await loadCorpus(io.cwd, options);
  io.stdout(`${explain(corpus, query)}\n`);
  return explainMatches(corpus, query).length > 0 ? 0 : 1;
}

/**
 * `glosslint doctor`: reports the problems of the glossary file, and with `fix` rewrites it in canonical
 * form when no problem would drop text. Exits 0 with no problems left, 1 with problems, 2 with no file.
 */
export async function runDoctor(options: DoctorOptions, io: CliIo): Promise<number> {
  const format = options.format ?? "text";
  if (format !== "text" && format !== "json")
    throw usage(`--format is "${format}".`, "Use --format text or --format json.");
  const file = resolve(io.cwd, options.glossary ?? DEFAULT_GLOSSARY);
  if (!existsSync(file)) throw missingGlossary(io.cwd, file, options.glossary !== undefined, false);
  const shown = displayPath(io.cwd, file);
  let result = readGlossary(readFileSync(file, "utf8"));
  let fixed = 0;
  if (options.fix && result.fixed !== undefined) {
    fixed = result.problems.filter((problem) => problem.fixable).length;
    writeFileSync(file, result.fixed);
    result = readGlossary(result.fixed);
  }
  const problems = result.problems.map((problem) => ({ file: shown, ...problem }));
  const fixable = problems.filter((problem) => problem.fixable).length;
  if (format === "json") {
    const report: DoctorReport = {
      problems,
      summary: { file: shown, problems: problems.length, fixable, fixed },
    };
    io.stdout(`${JSON.stringify(report, null, 2)}\n`);
    return problems.length > 0 ? 1 : 0;
  }
  const text = formatDoctor(
    { file: shown, problems: result.problems, fixed, rewritable: result.fixed !== undefined },
    { color: useColor(options, io), fix: options.fix ?? false },
  );
  io.stdout(`${text}\n`);
  return problems.length > 0 ? 1 : 0;
}

/** Prints a corpus or usage error as a tree on stderr. */
function printError(error: ConfigErrorLike & { corpus?: string }, io: CliIo, color: boolean): void {
  const branches: Array<[string, string]> = [];
  if (error.term && !error.why.includes(`"${error.term}"`)) branches.push(["term", error.term]);
  branches.push(["fix", error.fix]);
  if (error.corpus) branches.push(["corpus", error.corpus]);
  const style = createStyle(color);
  io.stderr(`${tree(`${style("red", `[${error.code}]`)} ${error.why}`, branches, style)}\n`);
}

function automaticColor(): boolean {
  if (process.env.NO_COLOR) return false;
  const force = process.env.FORCE_COLOR;
  if (force !== undefined) return force !== "0" && force !== "false";
  return process.stdout.isTTY === true && process.env.TERM !== "dumb";
}

function defaultIo(): CliIo {
  return {
    cwd: process.cwd(),
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
    color: automaticColor(),
  };
}

/** Runs the CLI on `argv` (the arguments after the program name) and resolves to the exit code. */
export async function main(argv: readonly string[], io: CliIo = defaultIo()): Promise<number> {
  const cli = cac("glosslint");
  let run: (() => Promise<number>) | undefined;
  let color = io.color ?? false;
  const corpusOption =
    "Module or package whose default export is a corpus, instead of a glossary file";
  const glossaryOption = `Glossary file (default: ${DEFAULT_GLOSSARY})`;
  const colorOption = "Color the output (default: when writing to a terminal)";

  cli
    .command("[...paths]", "Check Markdown and text files against the corpus")
    .alias("check")
    .option("--glossary <path>", glossaryOption)
    .option("--corpus <module>", corpusOption)
    .option("--format <format>", "Output format: text or json", { default: "text" })
    .option("--ext <list>", "Extensions read in folders, comma-separated (default: md,mdx,txt)")
    .option("--fix", "Write every finding with one replacement into the files")
    .option(
      "--baseline [file]",
      `Report only findings the baseline lacks (default: ${DEFAULT_BASELINE})`,
    )
    .option("--update-baseline [file]", "Write the findings to the baseline and exit 0")
    .option("--color", colorOption)
    .action((paths: string[], options: CheckOptions) => {
      run = () => runCheck(paths, options, io);
    });

  cli
    .command("test", "Check every term's good and bad examples")
    .option("--glossary <path>", glossaryOption)
    .option("--corpus <module>", corpusOption)
    .option("--color", colorOption)
    .action((options: CommandOptions) => {
      run = () => runTest(options, io);
    });

  cli
    .command("print", "Print the corpus as a Markdown glossary or JSON")
    .option("--glossary <path>", glossaryOption)
    .option("--corpus <module>", corpusOption)
    .option("--format <format>", "Output format: md or json", { default: "md" })
    .action((options: PrintOptions) => {
      run = () => runPrint(options, io);
    });

  cli
    .command("explain <query>", "Show what the corpus says about a word or phrase")
    .option("--glossary <path>", glossaryOption)
    .option("--corpus <module>", corpusOption)
    .action((query: string, options: CommandOptions) => {
      run = () => runExplain(String(query), options, io);
    });

  cli
    .command(
      "export",
      "Print the corpus as an x18n or diglot glossary in YAML, or merge it into one",
    )
    .option("--glossary <path>", glossaryOption)
    .option("--corpus <module>", corpusOption)
    .option("--diglot <locale>", "Export the locale's diglot glossary instead of the x18n one")
    .option("--merge <file>", "Glossary YAML to merge into, keeping its entries and comments")
    .option("--note <length>", "Note per term: full (What and How) or short (What)", {
      default: "full",
    })
    .option(
      "--source-locale <locale>",
      "Locale whose forms spell the term, matching entries in --merge (default: en)",
    )
    .action((options: ExportOptions) => {
      run = () => runExport(options, io);
    });

  cli
    .command("doctor", "Report the glossary file's problems, and fix the ones it can with --fix")
    .option("--glossary <path>", `Glossary file (default: ${DEFAULT_GLOSSARY})`)
    .option("--fix", "Rewrite the file in canonical form, unless that would drop text")
    .option("--format <format>", "Output format: text or json", { default: "text" })
    .option("--color", colorOption)
    .action((options: DoctorOptions) => {
      run = () => runDoctor(options, io);
    });

  cli.help();
  cli.version(pkg.version);

  try {
    const parsed = cli.parse(["node", "glosslint", ...argv], { run: false });
    if (typeof parsed.options.color === "boolean") color = parsed.options.color;
    if (!cli.matchedCommand) return 0;
    cli.runMatchedCommand();
    return run ? await run() : 0;
  } catch (error) {
    if (error instanceof CliError || isConfigError(error)) {
      printError(error, io, color);
      return 2;
    }
    if (error instanceof Error && error.name === "CACError") {
      printError(
        {
          code: CLI_ERRORS.usage,
          why: `${error.message}.`,
          fix: "Run glosslint --help for the commands and options.",
        },
        io,
        color,
      );
      return 2;
    }
    // Anything else, such as a file it may not read, is one line on stderr, not a stack trace.
    const message = error instanceof Error ? error.message : String(error);
    const failed = createStyle(color)(["bold", "red"], `[${CLI_ERRORS.failed}]`);
    io.stderr(`${failed} ${message.split("\n")[0]}\n`);
    return 2;
  }
}

function isBin(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return import.meta.url === pathToFileURL(realpathSync(entry)).href;
  } catch {
    return false;
  }
}

if (isBin()) process.exitCode = await main(process.argv.slice(2));

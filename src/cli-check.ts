import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, relative, resolve } from "node:path";
import { escapePath, glob, isDynamicPattern } from "tinyglobby";
import { applyBaseline, parseBaseline, stringifyBaseline, toBaseline } from "./baseline.ts";
import type { Baseline } from "./baseline.ts";
import { checkFileText, fixFileText } from "./check-text.ts";
import { count, displayPath, loadCorpus, usage, useColor } from "./cli-corpus.ts";
import type { CliIo, CommandOptions, LoadedCorpus } from "./cli-corpus.ts";
import { formatFindings, formatFixed, toJson } from "./format.ts";
import { createMatcher } from "./matcher.ts";
import { toPosix } from "./posix.ts";
import type { CliFinding } from "./types.ts";

const DEFAULT_EXTENSIONS = ["md", "mdx", "txt"];
/** Not `glossary.md`, so no folder's glossary lookup can read it. */
export const DEFAULT_BASELINE = ".agents/glossary-baseline.json";
const MARKDOWN = new Set([".md", ".mdx", ".markdown"]);

/** Options of `glosslint check`. */
export interface CheckOptions extends CommandOptions {
  /** `text` (default) or `json`. */
  format?: string;
  /** File extensions read in folders, comma-separated. Default: `md,mdx,txt`. */
  ext?: string;
  /** Write every autofix into the files, then report what is left. */
  fix?: boolean;
  /** Report only findings the baseline file does not list. A bare flag reads the default file. */
  baseline?: string | boolean;
  /** Write the findings to the baseline file and exit 0. A bare flag writes the default file. */
  updateBaseline?: string | boolean;
}

/** The files `check` reads: named files as they are, folders by extension, and glob patterns. */
async function collectFiles(
  paths: readonly string[],
  cwd: string,
  extensions: readonly string[] = DEFAULT_EXTENSIONS,
): Promise<string[]> {
  const files = new Set<string>();
  const patterns: string[] = [];
  const ext = extensions.length === 1 ? extensions[0]! : `{${extensions.join(",")}}`;
  for (const path of paths.length > 0 ? paths : ["."]) {
    if (isDynamicPattern(path)) {
      patterns.push(path);
      continue;
    }
    const absolute = resolve(cwd, path);
    if (!existsSync(absolute))
      throw usage(`"${path}" does not exist.`, "Pass files, folders or glob patterns that exist.");
    if (statSync(absolute).isDirectory()) {
      const folder = toPosix(relative(cwd, absolute));
      patterns.push(folder ? `${escapePath(folder)}/**/*.${ext}` : `**/*.${ext}`);
    } else files.add(absolute);
  }
  if (patterns.length > 0)
    for (const file of await glob(patterns, {
      cwd,
      absolute: true,
      ignore: ["**/node_modules/**", "**/.git/**"],
    }))
      files.add(resolve(file));
  return [...files].sort((a, b) => displayPath(cwd, a).localeCompare(displayPath(cwd, b)));
}

const baselinePath = (given: string | boolean): string =>
  typeof given === "string" ? given : DEFAULT_BASELINE;

function readBaseline(path: string, shown: string): Baseline {
  const baseline = parseBaseline(readFileSync(path, "utf8"));
  if (!baseline)
    throw usage(
      `"${shown}" is not a valid baseline.`,
      "Move the file aside and rerun glosslint check with the full original paths and --update-baseline for that file.",
    );
  return baseline;
}

function baselineOutput(
  cwd: string,
  given: string,
  loaded: LoadedCorpus,
  files: readonly string[],
) {
  const path = resolve(cwd, given);
  const output = statSync(path, { bigint: true, throwIfNoEntry: false });
  const aliases = (input: string) => {
    if (path === input) return true;
    if (!output) return false;
    const source = statSync(input, { bigint: true });
    return source.dev === output.dev && source.ino === output.ino;
  };
  const fix = `Write it to another file, such as ${DEFAULT_BASELINE}.`;
  if (basename(path) === "glossary.md" || aliases(loaded.file))
    throw usage(`The baseline "${given}" would overwrite the glossary or corpus.`, fix);
  if (files.some(aliases)) throw usage(`The baseline "${given}" is a checked input.`, fix);
  if (output) {
    if (!output.isFile()) throw usage(`The baseline "${given}" is not a regular file.`, fix);
    readBaseline(path, given);
  }
  return { path, given };
}

function parseExtensions(ext: string | undefined): string[] {
  if (ext === undefined) return DEFAULT_EXTENSIONS;
  const list = String(ext)
    .split(",")
    .map((item) => item.trim().replace(/^\./, ""))
    .filter(Boolean);
  if (list.length === 0) throw usage(`--ext is empty.`, "Pass extensions such as --ext md,mdx.");
  return list;
}

/**
 * `glosslint check`: reports every finding in the files, as text or JSON, and with `fix` first writes
 * every autofix into them. Exits 1 on findings left.
 */
export async function runCheck(
  paths: readonly string[],
  options: CheckOptions,
  io: CliIo,
): Promise<number> {
  const format = options.format ?? "text";
  if (format !== "text" && format !== "json")
    throw usage(`--format is "${format}".`, "Use --format text or --format json.");
  const extensions = parseExtensions(options.ext);
  const loaded = await loadCorpus(io.cwd, options);
  const matcher = createMatcher(loaded.corpus);
  const updateTo =
    options.updateBaseline === undefined || options.updateBaseline === false
      ? undefined
      : baselinePath(options.updateBaseline);
  let baseline: Baseline | undefined;
  if (updateTo === undefined && options.baseline !== undefined && options.baseline !== false) {
    const file = baselinePath(options.baseline);
    if (!existsSync(resolve(io.cwd, file)))
      throw usage(
        `The baseline "${file}" does not exist.`,
        "Write it with glosslint check and --update-baseline for that file.",
      );
    baseline = readBaseline(resolve(io.cwd, file), file);
  }
  // The glossary names every avoid word, so checking it would only report the glossary itself.
  const files = (await collectFiles(paths, io.cwd, extensions)).filter(
    (file) => loaded.from !== "glossary" || file !== loaded.file,
  );
  const output =
    updateTo === undefined ? undefined : baselineOutput(io.cwd, updateTo, loaded, files);
  let findings: CliFinding[] = [];
  let fixed = 0;
  let fixedFiles = 0;
  for (const file of files) {
    const extension = extname(file).toLowerCase();
    const text = readFileSync(file, "utf8");
    const shown = displayPath(io.cwd, file);
    const as = { markdown: MARKDOWN.has(extension), mdx: extension === ".mdx" };
    if (!options.fix) {
      findings.push(...checkFileText(matcher, text, shown, as));
      continue;
    }
    const result = fixFileText(matcher, text, shown, as);
    if (result.fixed > 0) {
      writeFileSync(file, result.text);
      fixed += result.fixed;
      fixedFiles++;
    }
    findings.push(...result.findings);
  }
  if (output !== undefined) {
    const entries = toBaseline(findings);
    mkdirSync(dirname(output.path), { recursive: true });
    writeFileSync(output.path, stringifyBaseline(entries));
    if (format === "json")
      io.stdout(
        `${JSON.stringify(toJson(findings, files.length, options.fix ? fixed : undefined), null, 2)}\n`,
      );
    else
      io.stdout(
        `Wrote ${count(findings.length, "finding")} in ${entries.entries.length} ${entries.entries.length === 1 ? "entry" : "entries"} to ${toPosix(output.given)}.\n`,
      );
    return 0;
  }
  let baselined: { suppressed: number; stale: number } | undefined;
  if (baseline) {
    const shown = new Set(files.map((path) => displayPath(io.cwd, path)));
    const result = applyBaseline(findings, baseline, shown);
    findings = result.findings;
    baselined = { suppressed: result.suppressed, stale: result.stale };
  }
  if (format === "json") {
    const report = toJson(findings, files.length, options.fix ? fixed : undefined);
    if (baselined) report.summary.baseline = baselined;
    io.stdout(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    const color = useColor(options, io);
    io.stdout(
      `${
        fixed > 0
          ? formatFixed(findings, { color, files: files.length, fixed, fixedFiles })
          : formatFindings(findings, { color, files: files.length })
      }\n`,
    );
    if (baselined)
      io.stdout(
        `Baseline: ${count(baselined.suppressed, "finding")} suppressed, ${baselined.stale} no longer occur${baselined.stale > 0 ? " (run --update-baseline with the full original paths and the same baseline file to shrink it)" : ""}.\n`,
      );
  }
  return findings.length > 0 ? 1 : 0;
}

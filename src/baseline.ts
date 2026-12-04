import { isRecord } from "./corpus.ts";
import type { CliFinding } from "./types.ts";

/** One baselined group: how many findings of `code` match `text` in `file`. */
interface BaselineEntry {
  /** The file's path, relative to the current folder, with `/` separators. */
  file: string;
  code: string;
  /** The matched text. */
  text: string;
  count: number;
}

/** The file `glosslint check --update-baseline` writes. */
export interface Baseline {
  version: 1;
  entries: BaselineEntry[];
}

const keyOf = (entry: Pick<BaselineEntry, "file" | "code" | "text">): string =>
  JSON.stringify([entry.file, entry.code, entry.text]);

function isBaselineEntry(value: unknown): value is BaselineEntry {
  return (
    isRecord(value) &&
    typeof value.file === "string" &&
    typeof value.code === "string" &&
    typeof value.text === "string" &&
    typeof value.count === "number" &&
    Number.isSafeInteger(value.count) &&
    value.count > 0
  );
}

export function parseBaseline(text: string): Baseline | undefined {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    // Let the caller report the invalid snapshot with its path and how to regenerate it.
    return undefined;
  }
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.entries)) return undefined;
  const entries: readonly unknown[] = value.entries;
  if (!entries.every(isBaselineEntry)) return undefined;
  if (new Set(entries.map(keyOf)).size !== entries.length) return undefined;
  return { version: 1, entries: [...entries] };
}

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Groups findings by file, code and matched text, sorted so a rewrite changes only what changed. */
export function toBaseline(findings: readonly CliFinding[]): Baseline {
  const groups = new Map<string, BaselineEntry>();
  for (const { file, code, text } of findings) {
    const key = keyOf({ file, code, text });
    const entry = groups.get(key);
    if (entry) entry.count++;
    else groups.set(key, { file, code, text, count: 1 });
  }
  const entries = [...groups.values()].sort(
    (a, b) => compare(a.file, b.file) || compare(a.code, b.code) || compare(a.text, b.text),
  );
  return { version: 1, entries };
}

/** What a baseline leaves of the findings: the new ones, how many it hid, and how many it no longer needs. */
export interface BaselineResult {
  findings: CliFinding[];
  suppressed: number;
  stale: number;
}

/**
 * Drops from `findings` as many per group as `baseline` lists, in file order, so a group that grew
 * reports its last findings. `stale` counts baselined findings that no longer occur in `files`.
 */
export function applyBaseline(
  findings: readonly CliFinding[],
  baseline: Baseline,
  files: ReadonlySet<string>,
): BaselineResult {
  const left = new Map<string, number>();
  for (const entry of baseline.entries) left.set(keyOf(entry), entry.count);
  const kept: CliFinding[] = [];
  let suppressed = 0;
  for (const finding of findings) {
    const key = keyOf(finding);
    const room = left.get(key) ?? 0;
    if (room > 0) {
      left.set(key, room - 1);
      suppressed++;
    } else kept.push(finding);
  }
  let stale = 0;
  for (const entry of baseline.entries)
    if (files.has(entry.file)) stale += left.get(keyOf(entry)) ?? 0;
  return { findings: kept, suppressed, stale };
}

export function stringifyBaseline(baseline: Baseline): string {
  return `${JSON.stringify(baseline, null, 2)}\n`;
}

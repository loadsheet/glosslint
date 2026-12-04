import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { isAbsolute, join, resolve } from "node:path";

/** A package specifier such as `glosslint/presets/tech`, not a path such as `./glossary.ts`. */
export function isBareSpecifier(given: string): boolean {
  return !isAbsolute(given) && !/^\.\.?(?:[/\\]|$)/.test(given);
}

/**
 * Resolves a package specifier from `cwd`, so the project's own install wins, then from glosslint's,
 * so `glosslint/presets/tech` works wherever glosslint runs from.
 */
function resolveSpecifier(cwd: string, given: string): string | undefined {
  for (const from of [join(cwd, "noop.js"), import.meta.url]) {
    try {
      return createRequire(from).resolve(given);
    } catch {
      // Not installed where this looks; the next place may have it.
    }
  }
  return undefined;
}

/**
 * The file of a corpus module, as the CLI's `--corpus` and the Nuxt module's `corpus` take it: a path
 * from `cwd`, else a package specifier. `undefined` when neither exists.
 */
export function resolveCorpusModule(cwd: string, given: string): string | undefined {
  const path = resolve(cwd, given);
  if (existsSync(path)) return path;
  return isBareSpecifier(given) ? resolveSpecifier(cwd, given) : undefined;
}

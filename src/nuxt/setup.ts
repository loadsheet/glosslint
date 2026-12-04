import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { hasNuxtModule } from "@nuxt/kit";
import type { Nuxt } from "@nuxt/schema";
// Types the `eslint:config:addons` hook.
import type {} from "@nuxt/eslint";
import { CONFIG_ERRORS } from "../corpus.ts";
import { resolveCorpusModule } from "../corpus-module.ts";
import { GlosslintConfigError } from "../errors.ts";
import { formatDoctor } from "../format.ts";
import { DEFAULT_GLOSSARY, readGlossary } from "../glossary.ts";
import { type AddonModules, eslintAddon } from "./addon.ts";
import { defaultLocaleOf, i18nLayers, localeFilesOf, sourceLocaleOf } from "./locales.ts";
import { inlineOptions, isRecord } from "./module-options.ts";

/** Options of the `glosslint/nuxt` module, under `glosslint` in `nuxt.config`. */
export interface GlosslintNuxtOptions {
  /**
   * The glossary file. Default: `.agents/glossary.md`, looked for in the app's `rootDir`, then in the
   * workspace root. A relative path resolves the same way.
   */
  glossary?: string;
  /**
   * A module whose default export is a corpus, instead of a glossary file, as the CLI's `--corpus`
   * takes it: a path from `rootDir`, or a package specifier. Excludes `glossary`.
   */
  corpus?: string;
  /** The locale the glossary is written in. Default: `i18n.defaultLocale`. */
  sourceLocale?: string;
  /**
   * Source locale files to lint, as ESLint globs from the folder of `eslint.config.mjs`. Default: the
   * `file` or `files` of the source locale in `@nuxtjs/i18n`. `false` lints no locale file.
   */
  localeFiles?: string[] | false;
  /**
   * Add glosslint to the config `@nuxt/eslint` generates. `false` adds nothing, for an app that spreads
   * `glosslint()` from `glosslint/eslint` itself, such as one that needs `kindOf`.
   */
  eslint?:
    | boolean
    | {
        /** Files the rules run on, as ESLint globs. Default: every file ESLint lints. */
        files?: string[];
        /** Callees whose first argument is never checked, as in `glosslint/eslint`. */
        ignoreCallees?: string[];
        /** Report avoid words in declared names too, as in `glosslint/eslint`. */
        identifierAvoid?: boolean;
      };
}

/** Where the module warns: the Nuxt logger, or a fake in tests. */
export interface Logger {
  warn: (message: string) => void;
}

const toPosix = (path: string): string => path.split(sep).join("/");

const warning = (why: string, fix: string) => `${why}\n${fix}`;

/** The first `eslint.config.*` @nuxt/eslint would find, as it looks for one. */
const ESLINT_CONFIGS = ["js", "mjs", "cjs", "ts", "mts", "cts"].map(
  (ext) => `eslint.config.${ext}`,
);

function findEslintConfig(rootDir: string): string | undefined {
  let dir = rootDir;
  for (;;) {
    const config = ESLINT_CONFIGS.map((name) => join(dir, name)).find((file) =>
      statSync(file, { throwIfNoEntry: false })?.isFile(),
    );
    if (config) return config;
    const parent = dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

function glossaryFile(nuxt: Nuxt, path: string): string | undefined {
  const roots = [nuxt.options.rootDir, nuxt.options.workspaceDir];
  return roots.map((root) => resolve(root, path)).find((file) => existsSync(file));
}

/** Prints what `glosslint doctor` prints for the glossary when it has problems. */
function checkGlossary(file: string, shown: string, given: boolean, logger: Logger): boolean {
  const result = readGlossary(readFileSync(file, "utf8"));
  if (result.problems.length === 0) return result.corpus !== undefined;
  const command = `npx glosslint doctor${given ? ` --glossary ${shown}` : ""}`;
  const report = formatDoctor({
    file: shown,
    problems: result.problems,
    fixed: 0,
    rewritable: result.fixed !== undefined,
  });
  logger.warn(`\`${command}\` reports:\n\n${report}`);
  return result.corpus !== undefined;
}

/**
 * What the module does once per `nuxt dev`, `prepare` or `build`: check the glossary, then add glosslint
 * to the ESLint config `@nuxt/eslint` generates. It never fails the build; each problem is a warning
 * that names its fix.
 */
export function setupGlosslint(
  options: GlosslintNuxtOptions,
  nuxt: Nuxt,
  modules: Omit<AddonModules, "corpus">,
  logger: Logger,
): void {
  const { rootDir } = nuxt.options;
  if (options.glossary !== undefined && options.corpus !== undefined)
    throw new GlosslintConfigError({
      code: CONFIG_ERRORS.glossaryAndCorpus,
      why: "`glosslint` in nuxt.config sets both `glossary` and `corpus`.",
      fix: "Keep `glossary` to read a file, or `corpus` for a module that exports a corpus.",
    });

  let glossary: string | undefined;
  let corpus: string | undefined;
  if (options.corpus !== undefined) {
    corpus = resolveCorpusModule(rootDir, options.corpus);
    if (corpus === undefined) {
      logger.warn(
        warning(
          `The corpus module "${options.corpus}" does not exist, so glosslint lints nothing.`,
          "Check `glosslint.corpus` in nuxt.config: a path from the app's root, or a package that exports a corpus.",
        ),
      );
      return;
    }
  } else {
    const path = options.glossary ?? DEFAULT_GLOSSARY;
    glossary = glossaryFile(nuxt, path);
    if (glossary === undefined) {
      logger.warn(
        warning(
          `[${CONFIG_ERRORS.noGlossary}] No glossary at ${path}, so glosslint lints nothing.`,
          options.glossary === undefined
            ? `Create ${path} with \`# Glossary\` and a \`## Term\` section per term, or set \`glosslint.glossary\` to its path.`
            : "Check `glosslint.glossary` in nuxt.config: a path from the app's root or the workspace root.",
        ),
      );
      return;
    }
    const shown = isAbsolute(path) ? path : toPosix(relative(rootDir, glossary));
    if (!checkGlossary(glossary, shown, options.glossary !== undefined, logger)) return;
  }

  if (options.eslint === false) return;
  const eslintOptions: unknown = Reflect.get(nuxt.options, "eslint");
  const eslintConfig = isRecord(eslintOptions) ? eslintOptions.config : undefined;
  const inlineConfig = inlineOptions(nuxt.options.modules, "@nuxt/eslint").config;
  const config = inlineConfig ?? eslintConfig;
  if (!hasNuxtModule("@nuxt/eslint", nuxt)) {
    logger.warn(
      warning(
        "glosslint lints through @nuxt/eslint, which this app does not install.",
        "Run `npx nuxt module add eslint`, or set `glosslint.eslint: false` to keep only the glossary check.",
      ),
    );
    return;
  }
  if (config === false) {
    logger.warn(
      warning(
        "`eslint.config` is `false`, so @nuxt/eslint generates no ESLint config for glosslint to join.",
        "Remove `config: false`, or set `glosslint.eslint: false` and spread `glosslint()` from `glosslint/eslint` in your ESLint config.",
      ),
    );
    return;
  }
  // As @nuxt/eslint picks the folder its config's paths are relative to.
  const configDir =
    (isRecord(inlineConfig) ? inlineConfig.rootDir : undefined) ??
    (isRecord(config) && isRecord(eslintConfig) ? eslintConfig.rootDir : undefined);
  const configRoot = (typeof configDir === "string" && configDir) || rootDir;
  const ownConfig = findEslintConfig(rootDir);
  if (ownConfig && /["']glosslint\/eslint["']/.test(readFileSync(ownConfig, "utf8"))) {
    const shown = toPosix(relative(rootDir, ownConfig));
    logger.warn(
      warning(
        `${shown} already imports glosslint/eslint, so glosslint/nuxt adds no second copy, which ESLint would reject.`,
        `Remove glosslint() from ${shown} to let the module configure it, or set \`glosslint.eslint: false\`.`,
      ),
    );
    return;
  }

  const layers = hasNuxtModule("@nuxtjs/i18n", nuxt) ? i18nLayers(nuxt.options._layers) : [];
  const source = sourceLocaleOf(
    layers,
    options.sourceLocale,
    defaultLocaleOf(Reflect.get(nuxt.options, "i18n"), nuxt.options.modules),
  );
  if (source.problem && options.localeFiles === undefined)
    logger.warn(warning(source.problem.why, source.problem.fix));
  const files = localeFilesOf(layers, options.localeFiles === false ? undefined : source.locale);
  const glob = (file: string) => toPosix(relative(configRoot, file));
  const localeFiles =
    options.localeFiles === false ? [] : (options.localeFiles ?? files.source.map(glob));
  const ignores = files.translated.map(glob);
  if (ignores.length && source.locale === undefined && Array.isArray(options.localeFiles))
    ignores.push(...options.localeFiles.map((pattern) => `!${pattern}`));
  const lint = typeof options.eslint === "object" ? options.eslint : {};
  const configs = eslintAddon({
    modules: { ...modules, corpus: corpus && pathToFileURL(corpus).href },
    glossary,
    localeFiles,
    ignores,
    files: lint.files,
    ignoreCallees: lint.ignoreCallees,
    identifierAvoid: lint.identifierAvoid,
  });
  nuxt.hook("eslint:config:addons", (addons) => {
    addons.push({ name: "glosslint", getConfigs: () => configs });
  });
}

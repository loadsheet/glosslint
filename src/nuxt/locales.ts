import { resolve } from "node:path";

/** The `@nuxtjs/i18n` options glosslint reads from one layer. */
interface LayerI18n {
  restructureDir: string | undefined;
  langDir: string | undefined;
  defaultLocale: string | undefined;
  locales: Array<{ code: string; files: string[] }>;
}

/** A local layer that configures `@nuxtjs/i18n`. */
export interface I18nLayer {
  rootDir: string;
  i18n: LayerI18n;
}

/** A Nuxt layer as `nuxt.options._layers` holds it, reduced to what glosslint reads. */
export interface NuxtLayerLike {
  config: { rootDir: string; i18n?: unknown; modules?: unknown };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const optionalString = (value: unknown): string | undefined =>
  typeof value === "string" && value !== "" ? value : undefined;

function filePath(file: unknown): string | undefined {
  if (typeof file === "string") return file;
  return isRecord(file) ? optionalString(file.path) : undefined;
}

function readLocale(locale: unknown): { code: string; files: string[] } | undefined {
  // A locale written as a bare code has no file.
  if (!isRecord(locale) || typeof locale.code !== "string") return undefined;
  // `file` or `files`, each a path or `{ path }`.
  const given: unknown = locale.file ?? locale.files;
  const files = (Array.isArray(given) ? given : [given]).map(filePath);
  return { code: locale.code, files: files.filter((file) => file !== undefined) };
}

/** The layer's `i18n` key, else the options of `["@nuxtjs/i18n", { … }]` in its `modules`, as the module reads them. */
function layerOptions(config: NuxtLayerLike["config"]): Record<string, unknown> | undefined {
  if (isRecord(config.i18n)) return config.i18n;
  if (!Array.isArray(config.modules)) return undefined;
  for (const entry of config.modules)
    if (Array.isArray(entry) && entry[0] === "@nuxtjs/i18n" && isRecord(entry[1])) return entry[1];
  return undefined;
}

/**
 * The layers whose `@nuxtjs/i18n` options glosslint reads: every local layer, the app first. A layer in
 * `node_modules` is a package whose locale files the app does not edit.
 */
export function i18nLayers(layers: readonly NuxtLayerLike[]): I18nLayer[] {
  const result: I18nLayer[] = [];
  for (const { config } of layers) {
    if (/[/\\]node_modules[/\\]/.test(config.rootDir)) continue;
    const options = layerOptions(config);
    if (!options) continue;
    const locales = Array.isArray(options.locales) ? options.locales.map(readLocale) : [];
    result.push({
      rootDir: config.rootDir,
      i18n: {
        restructureDir: optionalString(options.restructureDir),
        langDir: optionalString(options.langDir),
        defaultLocale: optionalString(options.defaultLocale),
        locales: locales.filter((locale) => locale !== undefined),
      },
    });
  }
  return result;
}

/** The locale the glossary is written in, or why glosslint cannot tell. */
export type SourceLocale =
  | { locale: string; problem?: undefined }
  | { locale?: undefined; problem?: { why: string; fix: string } };

/**
 * `sourceLocale` when given, else the app's `defaultLocale`, else the only locale there is. With several
 * locales and neither, glosslint cannot tell which files follow the glossary.
 */
export function sourceLocaleOf(layers: readonly I18nLayer[], given?: string): SourceLocale {
  const codes = [...new Set(layers.flatMap((layer) => layer.i18n.locales.map((l) => l.code)))];
  if (given !== undefined) {
    if (codes.length === 0 || codes.includes(given)) return { locale: given };
    return {
      problem: {
        why: `\`glosslint.sourceLocale\` is "${given}", which is not one of the @nuxtjs/i18n locales (${codes.join(", ")}), so glosslint lints code only.`,
        fix: "Set `glosslint.sourceLocale` to the code of the locale your glossary is written in.",
      },
    };
  }
  const defaultLocale = layers.find((layer) => layer.i18n.defaultLocale)?.i18n.defaultLocale;
  if (defaultLocale) return { locale: defaultLocale };
  if (codes.length === 1) return { locale: codes[0]! };
  if (codes.length === 0) return {};
  return {
    problem: {
      why: `@nuxtjs/i18n has ${codes.length} locales (${codes.join(", ")}) and no \`defaultLocale\`, so glosslint cannot tell which locale files follow the glossary and lints code only.`,
      fix: "Set `i18n.defaultLocale`, or `glosslint.sourceLocale` to the locale your glossary is written in.",
    },
  };
}

/** The absolute paths of the source locale's files, and of every other locale's. */
export interface LocaleFiles {
  source: string[];
  translated: string[];
}

/**
 * Where `@nuxtjs/i18n` reads each locale's files: `<layer>/<restructureDir>/<langDir>/<file>`, with its
 * defaults `i18n` and `locales` (9.x and 10.x). A file the source locale shares with another stays
 * linted.
 */
export function localeFilesOf(layers: readonly I18nLayer[], sourceLocale: string): LocaleFiles {
  const source = new Set<string>();
  const translated = new Set<string>();
  for (const { rootDir, i18n } of layers) {
    const langDir = resolve(rootDir, i18n.restructureDir ?? "i18n", i18n.langDir ?? "locales");
    for (const locale of i18n.locales)
      for (const file of locale.files)
        (locale.code === sourceLocale ? source : translated).add(resolve(langDir, file));
  }
  return { source: [...source], translated: [...translated].filter((file) => !source.has(file)) };
}

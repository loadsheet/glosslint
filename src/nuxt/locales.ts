import { resolve } from "node:path";
import { inlineOptions, isRecord } from "./module-options.ts";

const moduleName = "@nuxtjs/i18n";

/** The `@nuxtjs/i18n` options glosslint reads from one layer. */
interface LayerI18n {
  langDir: string;
  onlyLocales: unknown;
  locales: Array<{ code: string; files: string[] }>;
}

/** A local layer that configures `@nuxtjs/i18n`. */
export interface I18nLayer {
  packaged: boolean;
  i18n: LayerI18n;
}

/** A Nuxt layer as `nuxt.options._layers` holds it, reduced to what glosslint reads. */
export interface NuxtLayerLike {
  config: { rootDir: string; srcDir?: string; i18n?: unknown; modules?: unknown };
}

const optionalString = (value: unknown): string | undefined =>
  typeof value === "string" ? value : undefined;

function filePath(file: unknown): string | undefined {
  if (typeof file === "string") return file;
  return isRecord(file) ? optionalString(file.path) : undefined;
}

function readLocale(locale: unknown): { code: string; files: string[] } | undefined {
  if (typeof locale === "string") return { code: locale, files: [] };
  if (!isRecord(locale) || typeof locale.code !== "string") return undefined;
  // `file` or `files`, each a path or `{ path }`.
  const given: unknown = locale.file ?? locale.files;
  const files = (Array.isArray(given) ? given : [given]).map(filePath);
  return { code: locale.code, files: files.filter((file) => file !== undefined) };
}

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** Nuxt Kit gives inline module options precedence for the effective default. */
export function defaultLocaleOf(i18n: unknown, modules: unknown): string | undefined {
  return optionalString(
    inlineOptions(modules, moduleName).defaultLocale ??
      (isRecord(i18n) ? i18n.defaultLocale : undefined),
  );
}

/**
 * i18n gives the layer's config key precedence over inline options when merging layer locales.
 * Packaged layers contribute codes, but their files aren't edited by the app.
 */
export function i18nLayers(layers: readonly NuxtLayerLike[]): I18nLayer[] {
  const result: I18nLayer[] = [];
  for (const { config } of layers) {
    const inline = inlineOptions(config.modules, moduleName);
    const options = isRecord(config.i18n) ? config.i18n : {};
    const locales = [...list(options.locales), ...list(inline.locales)].map(readLocale);
    const bundle = isRecord(options.bundle) ? options.bundle : {};
    const inlineBundle = isRecord(inline.bundle) ? inline.bundle : {};
    const onlyLocales = bundle.onlyLocales;
    const restructureDir = options.restructureDir ?? inline.restructureDir;
    // i18n 9 with `restructureDir: false` reads `langDir` from `srcDir` and defaults it to "".
    const messages =
      optionalString(options.langDir ?? inline.langDir) ??
      (restructureDir === false ? "" : "locales");
    result.push({
      packaged: /[/\\]node_modules[/\\]/.test(config.rootDir),
      i18n: {
        langDir:
          restructureDir === false
            ? resolve(config.rootDir, config.srcDir ?? "", messages)
            : resolve(config.rootDir, optionalString(restructureDir) ?? "i18n", messages),
        onlyLocales:
          Array.isArray(onlyLocales) && Array.isArray(inlineBundle.onlyLocales)
            ? [...onlyLocales, ...inlineBundle.onlyLocales]
            : (onlyLocales ?? inlineBundle.onlyLocales),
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
export function sourceLocaleOf(
  layers: readonly I18nLayer[],
  given: string | undefined,
  defaultLocale: string | undefined,
): SourceLocale {
  const only = layers.map(({ i18n }) => i18n.onlyLocales).find((value) => value != null);
  const include = (Array.isArray(only) ? only : [only]).filter(
    (value) => typeof value === "string",
  );
  const codes = [
    ...new Set(layers.flatMap(({ i18n }) => i18n.locales.map((locale) => locale.code))),
  ].filter((code) => include.length === 0 || include.includes(code));
  if (given !== undefined) {
    if (codes.length === 0 || codes.includes(given)) return { locale: given };
    return {
      problem: {
        why: `\`glosslint.sourceLocale\` is "${given}", which is not one of the @nuxtjs/i18n locales (${codes.join(", ")}), so glosslint lints code only.`,
        fix: "Set `glosslint.sourceLocale` to the code of the locale your glossary is written in.",
      },
    };
  }
  if (defaultLocale && codes.includes(defaultLocale)) return { locale: defaultLocale };
  if (defaultLocale && codes.length > 0) {
    return {
      problem: {
        why: `\`i18n.defaultLocale\` is "${defaultLocale}", which is not an active @nuxtjs/i18n locale, so glosslint lints code only.`,
        fix: "Set `glosslint.sourceLocale` to the active locale your glossary is written in, or set `glosslint.localeFiles` explicitly.",
      },
    };
  }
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
 * defaults `i18n` and `locales` (9.x and 10.x), or `<srcDir>/<langDir>/<file>` with `restructureDir:
 * false` (9.x). A file the source locale shares with another stays linted.
 */
export function localeFilesOf(layers: readonly I18nLayer[], sourceLocale?: string): LocaleFiles {
  const source = new Set<string>();
  const translated = new Set<string>();
  for (const { packaged, i18n } of layers) {
    if (packaged) continue;
    for (const locale of i18n.locales)
      for (const file of locale.files)
        (locale.code === sourceLocale ? source : translated).add(resolve(i18n.langDir, file));
  }
  return { source: [...source], translated: [...translated].filter((file) => !source.has(file)) };
}

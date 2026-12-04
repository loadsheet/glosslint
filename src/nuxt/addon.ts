/** An import of the config `@nuxt/eslint` generates, as its `eslint:config:addons` hook takes it. */
export interface AddonImport {
  from: string;
  name: string;
  as: string;
}

/** What glosslint adds to the generated ESLint config: imports, and flat config items as code. */
export interface AddonConfigs {
  imports: AddonImport[];
  configs: string[];
}

/** The modules the generated config imports, as `file://` URLs. */
export interface AddonModules {
  /** `glosslint/eslint`. */
  eslint: string;
  jsoncParser: string;
  yamlParser: string;
  /** The `corpus` module, when the app names one. */
  corpus?: string;
}

/** The `glosslint()` call the generated config makes. Paths and globs are as ESLint reads them. */
export interface AddonInput {
  modules: AddonModules;
  /** The glossary's absolute path, when there is no corpus module. */
  glossary?: string;
  /** Source locale files and `localeFiles` globs, which glosslint gives a parser by extension. */
  localeFiles: string[];
  /** Files the rules run on, the locale files added. All files when absent. */
  files?: string[];
  ignores: string[];
  ignoreCallees?: string[];
  identifierAvoid?: boolean;
}

/** The parser a locale file gets, picked from the extension its path or glob ends with. */
function parserOf(file: string): "jsonc" | "yaml" | undefined {
  if (/\.(?:json5?|jsonc)$/i.test(file)) return "jsonc";
  if (/\.ya?ml$/i.test(file)) return "yaml";
  // TypeScript and JavaScript locales are code, which the app's config already parses.
  return undefined;
}

// `@nuxt/eslint` writes `from` between single quotes.
const quoteSafe = (url: string) => url.replaceAll("'", "%27");

/**
 * The imports and config items for `@nuxt/eslint`: one parser config per JSON or YAML group of locale
 * files, then `...glosslint({ … })`. Modules are imported by `file://` URL because `@nuxt/eslint`
 * resolves a bare specifier from its own folder, where pnpm does not put glosslint or its parsers.
 */
export function eslintAddon(input: AddonInput): AddonConfigs {
  const imports: AddonImport[] = [
    { from: quoteSafe(input.modules.eslint), name: "default", as: "glosslint" },
  ];
  const configs: string[] = [];
  const parserFiles = input.localeFiles.flatMap((pattern) => {
    const group = /^(.*\.)\{([a-z0-9]+(?:,[a-z0-9]+)+)\}$/i.exec(pattern);
    return group ? group[2]!.split(",").map((ext) => `${group[1]}${ext}`) : [pattern];
  });
  const parsers = [
    ["jsonc", "glosslintJsoncParser", input.modules.jsoncParser],
    ["yaml", "glosslintYamlParser", input.modules.yamlParser],
  ] as const;
  for (const [kind, name, from] of parsers) {
    const files = parserFiles.filter((file) => parserOf(file) === kind);
    if (files.length === 0) continue;
    imports.push({ from: quoteSafe(from), name: "*", as: name });
    configs.push(
      `{ name: ${JSON.stringify(`glosslint/locales/${kind}`)}, files: ${JSON.stringify(files)}, languageOptions: { parser: ${name} } }`,
    );
  }
  const options = {
    ...(input.glossary === undefined ? {} : { glossary: input.glossary }),
    ...(input.files === undefined ? {} : { files: [...input.files, ...input.localeFiles] }),
    ...(input.ignores.length > 0 ? { ignores: input.ignores } : {}),
    ...(input.ignoreCallees === undefined ? {} : { ignoreCallees: input.ignoreCallees }),
    ...(input.identifierAvoid === undefined ? {} : { identifierAvoid: input.identifierAvoid }),
  };
  if (input.modules.corpus === undefined) configs.push(`...glosslint(${JSON.stringify(options)})`);
  else {
    imports.push({ from: quoteSafe(input.modules.corpus), name: "default", as: "glosslintCorpus" });
    configs.push(`...glosslint({ corpus: glosslintCorpus, ...${JSON.stringify(options)} })`);
  }
  return { imports, configs };
}

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Nuxt } from "@nuxt/schema";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { type GlosslintNuxtOptions, setupGlosslint } from "../../src/nuxt/setup.ts";

const modules = {
  eslint: "file:///glosslint/dist/eslint.mjs",
  jsoncParser: "file:///parsers/jsonc.mjs",
  yamlParser: "file:///parsers/yaml.mjs",
};

const glossary = readFileSync(
  new URL("../fixtures/glossary/project/.agents/glossary.md", import.meta.url),
  "utf8",
);

const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

/** A Nuxt app on disk with the given files, `.agents/glossary.md` included unless set to `undefined`. */
function app(files: Record<string, string | undefined> = {}): string {
  const root = mkdtempSync(join(tmpdir(), "glosslint-nuxt-"));
  folders.push(root);
  for (const [path, text] of Object.entries({ ".agents/glossary.md": glossary, ...files })) {
    if (text === undefined) continue;
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

interface FakeApp {
  modules?: Array<string | [string, unknown]>;
  i18n?: unknown;
  eslint?: unknown;
  layers?: Array<{ rootDir: string; srcDir?: string; i18n?: unknown; modules?: unknown }>;
  workspaceDir?: string;
}

const twoLocales = {
  defaultLocale: "en",
  locales: [
    { code: "en", file: "en.yml" },
    { code: "fr", file: "fr.yml" },
  ],
};

/** Runs the module's setup on a fake Nuxt, and returns its warnings and the config it adds to ESLint. */
function setup(root: string, options: GlosslintNuxtOptions = {}, fake: FakeApp = {}) {
  const hooks = new Map<string, (addons: unknown[]) => void>();
  const nuxtModules = fake.modules ?? ["@nuxt/eslint", "@nuxtjs/i18n"];
  const i18n = fake.i18n ?? (fake.layers ? fake.layers[0]?.i18n : twoLocales);
  const nuxt = {
    options: {
      rootDir: root,
      workspaceDir: fake.workspaceDir ?? root,
      modules: nuxtModules,
      i18n,
      _installedModules: [],
      _layers: (fake.layers ?? [{ rootDir: root, i18n, modules: nuxtModules }]).map((config) => ({
        config,
      })),
      ...(fake.eslint === undefined ? {} : { eslint: fake.eslint }),
    },
    hook: (name: string, fn: (addons: unknown[]) => void) => hooks.set(name, fn),
  } as unknown as Nuxt;
  const warn = vi.fn<(message: string) => void>();
  setupGlosslint(options, nuxt, modules, { warn });
  const addons: Array<{
    name: string;
    getConfigs: () => { imports: unknown[]; configs: string[] };
  }> = [];
  hooks.get("eslint:config:addons")?.(addons);
  return {
    warnings: warn.mock.calls.map(([message]) => message),
    hooked: hooks.has("eslint:config:addons"),
    configs: addons[0]?.getConfigs(),
  };
}

describe("glosslint/nuxt", () => {
  it("adds the source locale with its parser and ignores the translated one", () => {
    const root = app();
    const { warnings, configs } = setup(root);
    expect(warnings).toEqual([]);
    expect(configs).toEqual({
      imports: [
        { from: modules.eslint, name: "default", as: "glosslint" },
        { from: modules.yamlParser, name: "*", as: "glosslintYamlParser" },
      ],
      configs: [
        '{ name: "glosslint/locales/yaml", files: ["i18n/locales/en.yml"], languageOptions: { parser: glosslintYamlParser } }',
        `...glosslint(${JSON.stringify({ glossary: join(root, ".agents/glossary.md"), ignores: ["i18n/locales/fr.yml"] })})`,
      ],
    });
  });

  it("reads restructureDir, langDir, `files`, `{ path }` and module options, and skips node_modules layers", () => {
    const root = app();
    const { configs } = setup(
      root,
      {},
      {
        layers: [
          {
            rootDir: root,
            i18n: {
              restructureDir: "lang",
              langDir: "messages",
              defaultLocale: "en",
              locales: [
                { code: "en", files: ["shared.json", { path: "en.json5" }] },
                { code: "de", files: ["shared.json", "de.json"] },
                "es",
              ],
            },
          },
          {
            rootDir: join(root, "layers/base"),
            modules: [["@nuxtjs/i18n", { locales: [{ code: "en", file: "en.ts" }] }]],
          },
          {
            rootDir: join(root, "node_modules/theme"),
            i18n: { locales: [{ code: "fr", file: "fr.yml" }] },
          },
        ],
      },
    );
    expect(configs?.configs).toEqual([
      '{ name: "glosslint/locales/jsonc", files: ["lang/messages/shared.json","lang/messages/en.json5"], languageOptions: { parser: glosslintJsoncParser } }',
      `...glosslint(${JSON.stringify({ glossary: join(root, ".agents/glossary.md"), ignores: ["lang/messages/de.json"] })})`,
    ]);
  });

  it("takes `sourceLocale`, `localeFiles` and the ESLint options", () => {
    const root = app();
    expect(setup(root, { sourceLocale: "fr" }).configs?.configs[0]).toContain(
      'files: ["i18n/locales/fr.yml"]',
    );
    const { configs } = setup(root, {
      sourceLocale: "fr",
      localeFiles: ["content/fr/*.yml"],
      eslint: { files: ["app/**/*.vue"], ignoreCallees: ["track"], identifierAvoid: true },
    });
    expect(configs?.configs.at(-1)).toBe(
      `...glosslint(${JSON.stringify({
        glossary: join(root, ".agents/glossary.md"),
        files: ["app/**/*.vue", "content/fr/*.yml"],
        ignores: ["i18n/locales/en.yml", "i18n/locales/fr.yml", "!content/fr/*.yml"],
        ignoreCallees: ["track"],
        identifierAvoid: true,
      })})`,
    );
    expect(setup(root, { localeFiles: false }).configs?.configs).toEqual([
      `...glosslint(${JSON.stringify({ glossary: join(root, ".agents/glossary.md"), ignores: ["i18n/locales/en.yml", "i18n/locales/fr.yml"] })})`,
    ]);
    expect(
      setup(root, { localeFiles: ["en.{json,yml,yaml}"] }).configs?.configs.slice(0, 2),
    ).toEqual([
      '{ name: "glosslint/locales/jsonc", files: ["en.json"], languageOptions: { parser: glosslintJsoncParser } }',
      '{ name: "glosslint/locales/yaml", files: ["en.yml","en.yaml"], languageOptions: { parser: glosslintYamlParser } }',
    ]);
  });

  it("uses the module tuple's default, but the layer's path options", () => {
    const root = app();
    const { configs } = setup(
      root,
      {},
      {
        modules: [
          "@nuxt/eslint",
          ["@nuxtjs/i18n", { ...twoLocales, defaultLocale: "fr", restructureDir: "unused" }],
        ],
        i18n: { defaultLocale: "en", restructureDir: "", langDir: "" },
      },
    );
    expect(configs?.configs[0]).toContain('files: ["fr.yml"]');
    expect(configs?.configs[1]).toContain('"ignores":["en.yml"]');
  });

  it("supports the i18n v9 opt-out of the restructure directory", () => {
    const root = app();
    const { configs } = setup(
      root,
      {},
      {
        layers: [
          {
            rootDir: root,
            srcDir: "app",
            i18n: {
              ...twoLocales,
              restructureDir: false,
              langDir: "messages",
            },
          },
        ],
      },
    );
    expect(configs?.configs[0]).toContain('files: ["app/messages/en.yml"]');
    expect(configs?.configs[1]).toContain('"ignores":["app/messages/fr.yml"]');
  });

  it("merges `i18n` with the module tuple as Nuxt Kit does", () => {
    const root = app();
    const { warnings, configs } = setup(
      root,
      {},
      {
        modules: ["@nuxt/eslint", ["@nuxtjs/i18n", { locales: twoLocales.locales }]],
        i18n: { defaultLocale: "en" },
      },
    );
    expect(warnings).toEqual([]);
    expect(configs?.configs[0]).toContain('files: ["i18n/locales/en.yml"]');
    expect(configs?.configs[1]).toContain('"ignores":["i18n/locales/fr.yml"]');
  });

  it("infers the source from the locales left by `bundle.onlyLocales`", () => {
    const root = app();
    for (const onlyLocales of ["en", ["en"]]) {
      const { warnings, configs } = setup(
        root,
        {},
        { i18n: { locales: twoLocales.locales, bundle: { onlyLocales } } },
      );
      expect(warnings).toEqual([]);
      expect(configs?.configs[0]).toContain('files: ["i18n/locales/en.yml"]');
      expect(configs?.configs[1]).toContain('"ignores":["i18n/locales/fr.yml"]');
    }
  });

  it("resolves i18n 9's `restructureDir: false` from `srcDir`, with no default `langDir`", () => {
    const root = app();
    const { configs } = setup(
      root,
      {},
      {
        layers: [
          {
            rootDir: root,
            srcDir: join(root, "app"),
            i18n: { ...twoLocales, restructureDir: false },
          },
        ],
      },
    );
    expect(configs?.configs[0]).toContain('files: ["app/en.yml"]');
    expect(configs?.configs[1]).toContain('"ignores":["app/fr.yml"]');
  });

  it.each([
    [{ langDir: "" }, "i18n/"],
    [{ restructureDir: "" }, "locales/"],
    [{ restructureDir: "", langDir: "" }, ""],
  ])("keeps empty path options %j as i18n 10 does", (paths, dir) => {
    const root = app();
    const { configs } = setup(root, {}, { i18n: { ...twoLocales, ...paths } });
    expect(configs?.configs[0]).toContain(`files: ["${dir}en.yml"]`);
    expect(configs?.configs[1]).toContain(`"ignores":["${dir}fr.yml"]`);
  });

  it("counts bare locale codes alongside file-backed layers", () => {
    const root = app();
    const { configs, warnings } = setup(
      root,
      {},
      {
        layers: [
          { rootDir: root, i18n: { locales: ["fr"] } },
          { rootDir: join(root, "base"), i18n: { locales: [{ code: "en", file: "en.yml" }] } },
        ],
      },
    );
    expect(warnings[0]).toContain("has 2 locales (fr, en)");
    expect(configs?.configs).toHaveLength(1);
    expect(configs?.configs[0]).toContain('"ignores":["base/i18n/locales/en.yml"]');
  });

  it("writes globs from @nuxt/eslint's `config.rootDir`", () => {
    const root = app();
    const workspace = dirname(root);
    const { configs } = setup(root, {}, { eslint: { config: { rootDir: workspace } } });
    const app_ = root.slice(workspace.length + 1);
    expect(configs?.configs[0]).toContain(`files: ["${app_}/i18n/locales/en.yml"]`);
  });

  it("imports the `corpus` module instead of reading a glossary", () => {
    const root = app({ ".agents/glossary.md": undefined, "corpus.mjs": "export default {}\n" });
    const { warnings, configs } = setup(root, { corpus: "./corpus.mjs" });
    expect(warnings).toEqual([]);
    expect(configs?.imports).toContainEqual({
      from: `file://${join(root, "corpus.mjs")}`,
      name: "default",
      as: "glosslintCorpus",
    });
    expect(configs?.configs.at(-1)).toBe(
      `...glosslint({ corpus: glosslintCorpus, ...${JSON.stringify({ ignores: ["i18n/locales/fr.yml"] })} })`,
    );
  });

  it("throws GLOSSLINT_C012 when given both `glossary` and `corpus`", () => {
    expect(() => setup(app(), { glossary: "g.md", corpus: "c.mjs" })).toThrow(
      expect.objectContaining({ code: "GLOSSLINT_C012" }),
    );
  });

  it("finds the glossary in the workspace root when the app has none", () => {
    const workspace = app();
    const root = join(workspace, "apps/web");
    mkdirSync(root, { recursive: true });
    const { warnings, configs } = setup(root, {}, { workspaceDir: workspace });
    expect(warnings).toEqual([]);
    expect(configs?.configs.at(-1)).toContain(join(workspace, ".agents/glossary.md"));
  });
});

describe("glosslint/nuxt when something is missing", () => {
  it("warns once and registers nothing when the glossary is missing", () => {
    const { warnings, hooked } = setup(app({ ".agents/glossary.md": undefined }));
    expect(warnings).toEqual([
      "[GLOSSLINT_C009] No glossary at .agents/glossary.md, so glosslint lints nothing.\nCreate .agents/glossary.md with `# Glossary` and a `## Term` section per term, or set `glosslint.glossary` to its path.",
    ]);
    expect(hooked).toBe(false);
    expect(setup(app(), { glossary: "docs/glossary.md" }).warnings).toEqual([
      "[GLOSSLINT_C009] No glossary at docs/glossary.md, so glosslint lints nothing.\nCheck `glosslint.glossary` in nuxt.config: a path from the app's root or the workspace root.",
    ]);
    expect(setup(app(), { corpus: "./corpus.mjs" }).warnings).toEqual([
      'The corpus module "./corpus.mjs" does not exist, so glosslint lints nothing.\nCheck `glosslint.corpus` in nuxt.config: a path from the app\'s root, or a package that exports a corpus.',
    ]);
  });

  it("prints what `glosslint doctor` prints and skips a blocking glossary", () => {
    const broken = readFileSync(new URL("../fixtures/glossary/g004.md", import.meta.url), "utf8");
    const { warnings, hooked } = setup(app({ ".agents/glossary.md": broken }));
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(
      /^`npx glosslint doctor` reports:\n\n\[GLOSSLINT_G004\] \.agents\/glossary\.md:\d+: /,
    );
    expect(warnings[0]).toMatch(/problems? in \.agents\/glossary\.md/);
    expect(hooked).toBe(false);
  });

  it.each([
    ["G003", "# Glossary\n\n\n## Dock\nWhy: A place to park.\n"],
    ["G009", "# Glossary\n\n## Dock\nAvoid: rack\nGood:\n- Park at the rack\n"],
  ])("registers despite a nonblocking %s warning", (code, text) => {
    const { warnings, hooked } = setup(app({ ".agents/glossary.md": text }));
    expect(warnings[0]).toContain(`GLOSSLINT_${code}`);
    expect(hooked).toBe(true);
  });

  it("warns without @nuxt/eslint or with its `config: false`, and still checks the glossary", () => {
    const broken = readFileSync(
      new URL("../fixtures/glossary/fixable.md", import.meta.url),
      "utf8",
    );
    const noEslint = setup(
      app({ ".agents/glossary.md": broken }),
      {},
      { modules: ["@nuxtjs/i18n"] },
    );
    expect(noEslint.hooked).toBe(false);
    expect(noEslint.warnings).toHaveLength(2);
    expect(noEslint.warnings[1]).toBe(
      "glosslint lints through @nuxt/eslint, which this app does not install.\nRun `npx nuxt module add eslint`, or set `glosslint.eslint: false` to keep only the glossary check.",
    );
    const off = setup(app(), {}, { eslint: { config: false } });
    expect(off.hooked).toBe(false);
    expect(off.warnings).toEqual([
      "`eslint.config` is `false`, so @nuxt/eslint generates no ESLint config for glosslint to join.\nRemove `config: false`, or set `glosslint.eslint: false` and spread `glosslint()` from `glosslint/eslint` in your ESLint config.",
    ]);
    expect(setup(app(), {}, { modules: [["@nuxt/eslint", { config: false }]] })).toMatchObject({
      hooked: false,
      warnings: off.warnings,
    });
  });

  it("adds nothing to ESLint with `eslint: false`, silently", () => {
    expect(setup(app(), { eslint: false }, { modules: [] })).toMatchObject({
      warnings: [],
      hooked: false,
    });
  });

  it("lints code only, silently, without @nuxtjs/i18n", () => {
    const root = app();
    const { warnings, configs } = setup(root, {}, { modules: ["@nuxt/eslint"] });
    expect(warnings).toEqual([]);
    expect(configs?.configs).toEqual([
      `...glosslint(${JSON.stringify({ glossary: join(root, ".agents/glossary.md") })})`,
    ]);
  });

  it("warns and lints code only when it cannot tell the source locale", () => {
    const root = app();
    const { warnings, configs } = setup(root, {}, { i18n: { locales: twoLocales.locales } });
    expect(warnings).toEqual([
      "@nuxtjs/i18n has 2 locales (en, fr) and no `defaultLocale`, so glosslint cannot tell which locale files follow the glossary and lints code only.\nSet `i18n.defaultLocale`, or `glosslint.sourceLocale` to the locale your glossary is written in.",
    ]);
    expect(configs?.configs).toEqual([
      `...glosslint(${JSON.stringify({ glossary: join(root, ".agents/glossary.md"), ignores: ["i18n/locales/en.yml", "i18n/locales/fr.yml"] })})`,
    ]);
    expect(setup(root, { sourceLocale: "de" }).warnings).toEqual([
      '`glosslint.sourceLocale` is "de", which is not one of the @nuxtjs/i18n locales (en, fr), so glosslint lints code only.\nSet `glosslint.sourceLocale` to the code of the locale your glossary is written in.',
    ]);
    const single = setup(root, {}, { i18n: { locales: [{ code: "en", file: "en.json" }] } });
    expect(single.configs?.configs[0]).toContain('files: ["i18n/locales/en.json"]');
  });

  it("warns and skips ESLint when eslint.config.* already imports glosslint/eslint", () => {
    const root = app({
      "eslint.config.mjs":
        'import glosslint from "glosslint/eslint";\nimport withNuxt from "./.nuxt/eslint.config.mjs";\n\nexport default withNuxt(...glosslint());\n',
    });
    const { warnings, hooked } = setup(
      root,
      {},
      { eslint: { config: { rootDir: dirname(root) } } },
    );
    expect(hooked).toBe(false);
    expect(warnings).toEqual([
      "eslint.config.mjs already imports glosslint/eslint, so glosslint/nuxt adds no second copy, which ESLint would reject.\nRemove glosslint() from eslint.config.mjs to let the module configure it, or set `glosslint.eslint: false`.",
    ]);
    const child = join(root, "apps/web");
    mkdirSync(child, { recursive: true });
    expect(setup(child, {}, { workspaceDir: root })).toMatchObject({
      hooked: false,
      warnings: [
        expect.stringContaining("../../eslint.config.mjs already imports glosslint/eslint"),
      ],
    });
  });
});

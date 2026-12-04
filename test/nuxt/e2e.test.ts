// examples/nuxt as a user runs it: `nuxt prepare` writes the ESLint config, then ESLint lints the app.
// Run with `pnpm test:e2e`, against the built module.
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vite-plus/test";

const example = fileURLToPath(new URL("../../examples/nuxt/", import.meta.url));
const bin = (name: string) => join(example, "node_modules/.bin", name);
const copies = join(example, ".cache/e2e");

/**
 * A copy of the example with `modules` in another order, and another ESLint config when given, inside
 * the example so Node resolves its dependencies from there.
 */
function variant(
  name: string,
  modules: Array<string | [string, unknown]>,
  eslintConfig?: string,
  configure: (config: string) => string = (config) => config,
): string {
  const dir = join(copies, name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (const path of [".agents", "app", "i18n", "eslint.config.mjs"])
    cpSync(join(example, path), join(dir, path), { recursive: true });
  const config = readFileSync(join(example, "nuxt.config.ts"), "utf8");
  const replaced = config.replace(/modules: \[[^\]]*\]/, `modules: ${JSON.stringify(modules)}`);
  expect(replaced).not.toBe(config);
  writeFileSync(join(dir, "nuxt.config.ts"), configure(replaced));
  if (eslintConfig) writeFileSync(join(dir, "eslint.config.mjs"), eslintConfig);
  return dir;
}

interface EslintResult {
  filePath: string;
  messages: Array<{ ruleId: string | null; line: number }>;
}

/** `nuxt prepare`, then `eslint .`: each linted file with the rules that reported in it. */
function lint(dir: string): Record<string, string[]> {
  execFileSync(bin("nuxt"), ["prepare"], { cwd: dir, stdio: ["ignore", "ignore", "inherit"] });
  const report = join(dir, ".nuxt/eslint-results.json");
  const eslint = spawnSync(bin("eslint"), ["--format", "json", "--output-file", report, "."], {
    cwd: dir,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  expect(eslint.error).toBeUndefined();
  expect(eslint.signal).toBeNull();
  expect(eslint.stderr).toBe("");
  expect([0, 1]).toContain(eslint.status);
  const results: EslintResult[] = JSON.parse(readFileSync(report, "utf8"));
  return Object.fromEntries(
    results.map((result) => [
      relative(dir, result.filePath),
      result.messages.map((message) => `${message.line} ${message.ruleId}`),
    ]),
  );
}

// Each test runs Nuxt and ESLint, which takes seconds on a busy machine.
describe("examples/nuxt", { timeout: 180_000 }, () => {
  // ESLint doesn't read .gitignore, so copies left behind would show up in `eslint .` inside the example.
  afterAll(() => rmSync(copies, { recursive: true, force: true }));

  const findings = {
    "app/app.vue": ["4 glosslint/avoid"],
    "i18n/locales/en.yml": ["2 glosslint/term"],
    "eslint.config.mjs": [],
    "nuxt.config.ts": [],
  };
  const yamlEverywhere = [
    'import * as yamlParser from "yaml-eslint-parser";',
    'import withNuxt from "./.nuxt/eslint.config.mjs";',
    'export default withNuxt({ files: ["**/*.yml"], languageOptions: { parser: yamlParser } });',
    "",
  ].join("\n");
  const modules = ["glosslint/nuxt", "@nuxt/eslint", "@nuxtjs/i18n"];

  it("lints the Vue file and the source locale with glosslint/nuxt listed last", () => {
    const dir = variant("after", ["@nuxt/eslint", "@nuxtjs/i18n", "glosslint/nuxt"]);
    // The app's config parses no other YAML, so ESLint does not read the translated locale.
    expect(lint(dir)).toEqual(findings);
  });

  it("does the same listed first, and skips the translated locale when the app's config parses it", () => {
    // Like configs such as @antfu/eslint-config, which parse every YAML file.
    const dir = variant("before", modules, yamlEverywhere);
    expect(lint(dir)).toEqual({ ...findings, "i18n/locales/fr.yml": [] });
  });

  it("keeps unrelated rules running with a blocking glossary problem", () => {
    const dir = variant(
      "broken",
      modules,
      [
        'import withNuxt from "./.nuxt/eslint.config.mjs";',
        'export default withNuxt({ rules: { "no-restricted-syntax": ["error", "ExportDefaultDeclaration"] } });',
      ].join("\n"),
    );
    cpSync(
      new URL("../fixtures/glossary/g004.md", import.meta.url),
      join(dir, ".agents/glossary.md"),
    );
    expect(lint(dir)["eslint.config.mjs"]).toEqual(["2 no-restricted-syntax"]);
  });

  it.each(["disabled", "ambiguous", "explicit"])(
    "scopes glosslint with %s locales even if ESLint parses all YAML",
    (mode) => {
      const dir = variant(mode, modules, yamlEverywhere, (config) => {
        if (mode === "disabled")
          return config.replace("  i18n:", "  glosslint: { localeFiles: false },\n  i18n:");
        const ambiguous = config.replace('    defaultLocale: "en",\n', "");
        return mode === "explicit"
          ? ambiguous.replace(
              "  i18n:",
              '  glosslint: { localeFiles: ["i18n/locales/en.{yml,yaml}"] },\n  i18n:',
            )
          : ambiguous;
      });
      expect(lint(dir)).toEqual({
        ...findings,
        "i18n/locales/en.yml": mode === "explicit" ? findings["i18n/locales/en.yml"] : [],
        "i18n/locales/fr.yml": [],
      });
    },
  );

  it.each(["defaultLocale", "onlyLocales"])(
    "lets explicit locale globs override %s without dropping code findings",
    (inference) => {
      const dir = variant(inference, modules, yamlEverywhere, (config) => {
        const explicit = config.replace(
          "  i18n:",
          '  glosslint: { localeFiles: ["i18n/locales/fr.{yml,yaml}"] },\n  i18n:',
        );
        return inference === "onlyLocales"
          ? explicit.replace('defaultLocale: "en"', 'bundle: { onlyLocales: "en" }')
          : explicit;
      });
      expect(lint(dir)).toEqual({
        ...findings,
        "i18n/locales/en.yml": [],
        "i18n/locales/fr.yml": ["2 glosslint/avoid", "2 glosslint/term"],
      });
    },
  );

  it.each([
    ['bundle: { onlyLocales: "en" }', "filters them"],
    ['defaultLocale: "en"', "takes `i18n.defaultLocale`"],
  ])("merges tuple locales with `i18n: { %s }` and %s", (i18n) => {
    const dir = variant(
      `tuple-${i18n.split(":")[0]}`,
      [
        "glosslint/nuxt",
        "@nuxt/eslint",
        [
          "@nuxtjs/i18n",
          {
            locales: [
              { code: "en", file: "en.yml" },
              { code: "fr", file: "fr.yml" },
            ],
          },
        ],
      ],
      yamlEverywhere,
      (config) => config.replace(/  i18n: \{[\s\S]*?\n  \},/, `  i18n: { ${i18n} },`),
    );
    expect(lint(dir)).toEqual({ ...findings, "i18n/locales/fr.yml": [] });
  });

  it("keeps a manual app-local config when ESLint's rootDir is elsewhere", () => {
    const dir = variant(
      "manual",
      modules,
      [
        'import glosslint from "glosslint/eslint";',
        'import withNuxt from "./.nuxt/eslint.config.mjs";',
        "export default withNuxt(...glosslint());",
      ].join("\n"),
      (config) =>
        config.replace(
          "  i18n:",
          `  eslint: { config: { rootDir: ${JSON.stringify(copies)} } },\n  i18n:`,
        ),
    );
    expect(lint(dir)["app/app.vue"]).toEqual(findings["app/app.vue"]);
  });
});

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
function variant(name: string, modules: string[], eslintConfig?: string): string {
  const dir = join(copies, name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (const path of [".agents", "app", "i18n", "eslint.config.mjs"])
    cpSync(join(example, path), join(dir, path), { recursive: true });
  const config = readFileSync(join(example, "nuxt.config.ts"), "utf8");
  const replaced = config.replace(/modules: \[[^\]]*\]/, `modules: ${JSON.stringify(modules)}`);
  expect(replaced).not.toBe(config);
  writeFileSync(join(dir, "nuxt.config.ts"), replaced);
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
  const eslint = spawnSync(bin("eslint"), ["--format", "json", "."], {
    cwd: dir,
    encoding: "utf8",
  });
  expect(eslint.stderr).toBe("");
  const results: EslintResult[] = JSON.parse(eslint.stdout);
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

  it("lints the Vue file and the source locale with glosslint/nuxt listed last", () => {
    const dir = variant("after", ["@nuxt/eslint", "@nuxtjs/i18n", "glosslint/nuxt"]);
    // The app's config parses no other YAML, so ESLint does not read the translated locale.
    expect(lint(dir)).toEqual(findings);
  });

  it("does the same listed first, and skips the translated locale when the app's config parses it", () => {
    // Like configs such as @antfu/eslint-config, which parse every YAML file.
    const yamlEverywhere = [
      'import * as yamlParser from "yaml-eslint-parser";',
      'import withNuxt from "./.nuxt/eslint.config.mjs";',
      "",
      'export default withNuxt({ files: ["**/*.yml"], languageOptions: { parser: yamlParser } });',
      "",
    ].join("\n");
    const modules = ["glosslint/nuxt", "@nuxt/eslint", "@nuxtjs/i18n"];
    const dir = variant("before", modules, yamlEverywhere);
    expect(lint(dir)).toEqual({ ...findings, "i18n/locales/fr.yml": [] });
  });
});

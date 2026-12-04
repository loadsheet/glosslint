import { defineConfig } from "vite-plus";

export default defineConfig({
  // ESM only, with types, and publint fails the build on a broken package.json.
  pack: {
    entry: {
      index: "src/index.ts",
      eslint: "src/eslint.ts",
      oxlint: "src/oxlint.ts",
      x18n: "src/x18n.ts",
      nuxt: "src/nuxt.ts",
      "presets/tech": "src/presets/tech.ts",
      "presets/inclusive": "src/presets/inclusive.ts",
      cli: "src/cli.ts",
    },
    format: ["esm"],
    platform: "node",
    // The peers come from the user's project, as do Node's built-ins.
    deps: {
      neverBundle: [
        /^node:/,
        /^eslint(\/|$)/,
        /^oxlint(\/|$)/,
        /^@x18n\/core(\/|$)/,
        /^@nuxt\/(kit|schema|eslint)(\/|$)/,
      ],
    },
    fixedExtension: true,
    dts: true,
    clean: true,
    publint: true,
  },
  test: {
    include: ["test/**/*.test.ts"],
    exclude: ["test/dist.test.ts", "test/nuxt/e2e.test.ts"],
  },
  staged: {
    "*": "vp check --fix",
  },
  // docs/ is a Nuxt app with its own style, checked by its build.
  // Glossary files put a field right after a list, which a Markdown formatter indents into the list.
  fmt: {
    ignorePatterns: [
      "**/dist/**",
      "**/.cache/**",
      "**/.nuxt/**",
      "docs/**",
      "**/.agents/glossary.md",
      "test/fixtures/glossary/**",
      "test/fixtures/cli/doctor/**",
      "test/fixtures/cli/glossary/glossaries/**",
      "test/fixtures/oxlint/glossary/**",
    ],
  },
  lint: {
    ignorePatterns: ["**/dist/**", "**/.cache/**", "**/.nuxt/**", "docs/**"],
    options: { typeAware: true, typeCheck: false },
    rules: {
      "typescript/no-explicit-any": "error",
      "typescript/no-unnecessary-type-assertion": "error",
    },
    overrides: [{ files: ["src/**"], rules: { "typescript/no-unnecessary-condition": "error" } }],
  },
});

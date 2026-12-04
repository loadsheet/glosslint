// Builds dist/ when src/ is newer, for the suites that run what npm ships: `test:dist` and `test:e2e`.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

function stale(): boolean {
  if (!existsSync(root("dist/cli.mjs"))) return true;
  const built = statSync(root("dist/cli.mjs")).mtimeMs;
  const sources = ["package.json", "tsconfig.json", "vite.config.ts"].map(root);
  for (const file of readdirSync(root("src"), { recursive: true, encoding: "utf8" }))
    sources.push(root(`src/${file}`));
  return sources.some((file) => statSync(file).mtimeMs > built);
}

export function buildDistIfStale(): void {
  if (stale())
    execFileSync(root("node_modules/.bin/vp"), ["pack"], {
      cwd: root(""),
      stdio: ["ignore", process.stderr, "inherit"],
    });
}

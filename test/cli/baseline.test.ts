import { linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import type { CliReport } from "../../src/types.ts";
import { run } from "./run.ts";

const tech = fileURLToPath(new URL("../../src/presets/tech.ts", import.meta.url));

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "glosslint-baseline-"));
  mkdirSync(join(dir, "docs/guide"), { recursive: true });
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const write = (name: string, text: string) => writeFileSync(join(dir, name), text);
const read = (name: string) => readFileSync(join(dir, name), "utf8");
const check = (...args: string[]) => run(["docs", ...args, "--corpus", tech], dir);
const BASELINE = ".agents/glossary-baseline.json";

describe("glosslint check --update-baseline", () => {
  it("writes sorted entries by file, code and text with a count, and exits 0", async () => {
    write("docs/b.md", "Github and Typescript.\n");
    write("docs/guide/a.md", "Github, Github.\n");
    expect(await check("--update-baseline")).toEqual({
      code: 0,
      stdout: `Wrote 4 findings in 3 entries to ${BASELINE}.\n`,
      stderr: "",
    });
    expect(JSON.parse(read(BASELINE))).toEqual({
      version: 1,
      entries: [
        { file: "docs/b.md", code: "GLOSSLINT_CASE", text: "Github", count: 1 },
        { file: "docs/b.md", code: "GLOSSLINT_CASE", text: "Typescript", count: 1 },
        { file: "docs/guide/a.md", code: "GLOSSLINT_CASE", text: "Github", count: 2 },
      ],
    });
    const once = read(BASELINE);
    await check("--update-baseline");
    expect(read(BASELINE)).toBe(once);
  });

  it("writes to the file it is given, and --format json still prints the report", async () => {
    write("docs/a.md", "Github.\n");
    const { code, stdout } = await check("--update-baseline", "base.json", "--format", "json");
    expect(code).toBe(0);
    expect((JSON.parse(stdout) as CliReport).summary.findings).toBe(1);
    expect(JSON.parse(read("base.json")).entries).toHaveLength(1);
  });

  it("refuses to overwrite a glossary", async () => {
    write("docs/a.md", "Github.\n");
    mkdirSync(join(dir, ".agents"));
    write(".agents/glossary.md", "# Glossary\n");
    const { code, stderr } = await run(
      ["docs", "--update-baseline", ".agents/glossary.md", "--glossary", ".agents/glossary.md"],
      dir,
    );
    expect(code).toBe(2);
    expect(stderr).toContain("GLOSSLINT_USAGE");
    expect(read(".agents/glossary.md")).toBe("# Glossary\n");
  });

  it("rejects a checked document as output before autofixing any documents", async () => {
    write("docs/a.md", "Github.\n");
    write("docs/b.md", "Typescript.\n");
    const { code, stderr } = await check("--fix", "--update-baseline", "docs/b.md");
    expect(code).toBe(2);
    expect(stderr).toContain("is a checked input");
    expect(read("docs/a.md")).toBe("Github.\n");
    expect(read("docs/b.md")).toBe("Typescript.\n");
  });

  it("rejects a baseline output that aliases a checked document", async () => {
    write("docs/a.md", "Github.\n");
    linkSync(join(dir, "docs/a.md"), join(dir, "alias.json"));
    const { code, stderr } = await check("--update-baseline", "alias.json");
    expect(code).toBe(2);
    expect(stderr).toContain("is a checked input");
    expect(read("docs/a.md")).toBe("Github.\n");
  });

  it("does not replace an unrelated existing file", async () => {
    write("docs/a.md", "Github.\n");
    write("README.md", "# Keep me\n");
    expect((await check("--update-baseline", "README.md")).code).toBe(2);
    expect(read("README.md")).toBe("# Keep me\n");
  });

  it("keeps paths with forward slashes, relative to the current folder", async () => {
    write("docs/guide/a.md", "Github.\n");
    await run(["guide", "--update-baseline", "--corpus", tech], join(dir, "docs"));
    const entries = JSON.parse(readFileSync(join(dir, "docs", BASELINE), "utf8")).entries;
    expect(entries[0].file).toBe("guide/a.md");
  });
});

describe("glosslint check --baseline", () => {
  it("suppresses baselined findings, exits 0, and notes how many", async () => {
    write("docs/a.md", "Github and Typescript.\n");
    await check("--update-baseline");
    expect(await check("--baseline")).toEqual({
      code: 0,
      stdout: "No findings in 1 file.\nBaseline: 2 findings suppressed, 0 no longer occur.\n",
      stderr: "",
    });
  });

  it("survives edits that move the line", async () => {
    write("docs/a.md", "Github.\n");
    await check("--update-baseline");
    write("docs/a.md", "A new first line.\n\nGithub.\n");
    expect((await check("--baseline")).code).toBe(0);
  });

  it("fails on a new finding and reports only that one", async () => {
    write("docs/a.md", "Github.\n");
    await check("--update-baseline");
    write("docs/a.md", "Github and Javascript.\n");
    const { code, stdout } = await check("--baseline");
    expect(code).toBe(1);
    expect(stdout).toContain('"Javascript"');
    expect(stdout).not.toContain('"Github"');
    expect(stdout).toContain("1 finding in 1 of 1 file.");
    expect(stdout).toContain("Baseline: 1 finding suppressed, 0 no longer occur.");
  });

  it("fails when a count goes up", async () => {
    write("docs/a.md", "Github.\n");
    await check("--update-baseline");
    write("docs/a.md", "Github.\n\nGithub again.\n");
    const { code, stdout } = await check("--baseline");
    expect(code).toBe(1);
    expect(stdout).toContain("docs/a.md:3:1");
    expect(stdout).toContain("1 finding in 1 of 1 file.");
  });

  it("reports baseline entries that no longer occur", async () => {
    write("docs/a.md", "Github and Github and Typescript.\n");
    write("docs/b.md", "Javascript.\n");
    await check("--update-baseline");
    write("docs/a.md", "Github and Typescript.\n");
    write("docs/b.md", "Clean.\n");
    expect((await check("--baseline")).stdout).toBe(
      "No findings in 2 files.\nBaseline: 2 findings suppressed, 2 no longer occur (run --update-baseline with the full original paths and the same baseline file to shrink it).\n",
    );
    const { stdout } = await check("--baseline", "--format", "json");
    expect((JSON.parse(stdout) as CliReport).summary.baseline).toEqual({
      suppressed: 2,
      stale: 2,
    });
  });

  it("does not call entries of files it did not read stale", async () => {
    write("docs/a.md", "Github.\n");
    write("docs/guide/b.md", "Github.\n");
    await check("--update-baseline");
    const { stdout } = await run(["docs/a.md", "--baseline", "--corpus", tech], dir);
    expect(stdout).toContain("1 finding suppressed, 0 no longer occur.");
  });

  it("advises a scoped check to refresh with the full original paths and file", async () => {
    write("docs/a.md", "Github.\n");
    write("docs/b.md", "Typescript.\n");
    await check("--update-baseline", "base.json");
    write("docs/a.md", "Clean.\n");
    const { stdout } = await run(["docs/a.md", "--baseline", "base.json", "--corpus", tech], dir);
    expect(stdout).toContain(
      "--update-baseline with the full original paths and the same baseline file",
    );
    expect((await check("--update-baseline", "base.json")).code).toBe(0);
    expect((await check("--baseline", "base.json")).stdout).toContain("1 finding suppressed");
  });

  it("reads the file it is given, and fails when it is missing", async () => {
    write("docs/a.md", "Github.\n");
    await check("--update-baseline", "base.json");
    expect((await check("--baseline", "base.json")).code).toBe(0);
    const missing = await check("--baseline", "nope.json");
    expect(missing.code).toBe(2);
    expect(missing.stderr).toContain("GLOSSLINT_USAGE");
  });

  it("writes no fix when the baseline is missing", async () => {
    write("docs/a.md", "Github.\n");
    expect((await check("--fix", "--baseline", "nope.json")).code).toBe(2);
    expect(read("docs/a.md")).toBe("Github.\n");
  });

  it.each([
    "null",
    "{}",
    "{",
    '{"version":2,"entries":[]}',
    '{"version":1,"entries":[{"file":"docs/a.md","code":"GLOSSLINT_CASE","text":"Github","count":0}]}',
    '{"version":1,"entries":[null]}',
  ])("rejects an invalid baseline before fixing: %s", async (invalid) => {
    write("base.json", invalid);
    write("docs/a.md", "Github.\n");
    const { code, stderr } = await check("--fix", "--baseline", "base.json");
    expect(code).toBe(2);
    expect(stderr).toContain("GLOSSLINT_USAGE");
    expect(stderr).toContain("--update-baseline");
    expect(read("docs/a.md")).toBe("Github.\n");
  });
});

import { describe, expect, it } from "vite-plus/test";
import { runX18n } from "../docs/app/playground/x18n.ts";
import { defineCorpus } from "../src/corpus.ts";

const corpus = defineCorpus({ terms: [] });
const findings = async (text: string) =>
  (await runX18n({ "locales/en.json": text }, corpus)).findings.map(({ code, message }) => ({
    code,
    message,
  }));
// x18n reports a bad locale file as `invalid-resource` and names the error in the message.
const invalid = (error: string) => [
  { code: "invalid-resource", message: expect.stringContaining(`(${error})`) },
];

describe("the playground's locale files", () => {
  it.each(["[]", "null", "[[1]]", '{"a":[[1]]}'])(
    "reports valid JSON that isn't an object of messages as X18N2003 (%s)",
    async (text) => {
      expect(await findings(text)).toEqual(invalid("X18N2003"));
    },
  );

  it("reports malformed JSON as X18N2002", async () => {
    expect(await findings("{")).toEqual(invalid("X18N2002"));
  });

  it("reports nothing for an object of messages", async () => {
    expect(await findings('{"hello":"Hello"}')).toEqual([]);
  });
});

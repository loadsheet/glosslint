import { describe, expect, it } from "vite-plus/test";
import { parseTree } from "../docs/app/playground/x18n.ts";

describe("the playground's locale files", () => {
  it.each(["[]", "null", "[[1]]", '{"a":[[1]]}'])(
    "reports valid JSON that isn't an object of messages as X18N2003 (%s)",
    (text) => {
      expect(() => parseTree(text, "locales/en.json")).toThrow(
        expect.objectContaining({ code: "X18N2003" }),
      );
    },
  );

  it("leaves malformed JSON to x18n's syntax error", () => {
    expect(() => parseTree("{", "locales/en.json")).toThrow(SyntaxError);
  });

  it("reads an object of messages", () => {
    expect(parseTree('{"hello":"Hello"}', "locales/en.json")).toEqual({ hello: "Hello" });
  });
});

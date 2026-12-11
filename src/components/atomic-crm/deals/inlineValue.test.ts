import { describe, expect, it } from "vitest";

import { parseInlineValue } from "./inlineValue";

describe("parseInlineValue", () => {
  it("reads an amount with spaces and a decimal comma", () => {
    expect(parseInlineValue("number", " 12 500,5 ")).toBe(12500.5);
  });

  it("clears an optional field when the input is emptied", () => {
    expect(parseInlineValue("number", "  ")).toBeNull();
    expect(parseInlineValue("date", "")).toBeNull();
  });

  it("refuses a negative or not numeric amount and an empty title", () => {
    expect(parseInlineValue("number", "-5")).toBeUndefined();
    expect(parseInlineValue("number", "abc")).toBeUndefined();
    expect(parseInlineValue("text", "   ")).toBeUndefined();
  });

  it("keeps the trimmed text of a title and the date as typed", () => {
    expect(parseInlineValue("text", "  Баннер 3x6 ")).toBe("Баннер 3x6");
    expect(parseInlineValue("date", "2026-12-24")).toBe("2026-12-24");
  });
});

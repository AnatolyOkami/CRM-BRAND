import { describe, expect, it } from "vitest";

import { normalizeDealCategories } from "./ConfigurationContext";

describe("normalizeDealCategories", () => {
  it("adds polygraphy to a list saved before it existed, keeping the other products", () => {
    const stored = [{ value: "signs", label: "Вывески" }];

    const result = normalizeDealCategories(stored);

    expect(result.map((category) => category.value)).toEqual([
      "polygraphy",
      "signs",
    ]);
  });

  it("leaves a list that already has polygraphy untouched", () => {
    const stored = [{ value: "polygraphy", label: "Печать" }];

    expect(normalizeDealCategories(stored)).toBe(stored);
  });
});

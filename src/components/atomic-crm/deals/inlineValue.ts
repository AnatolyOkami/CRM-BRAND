export type InlineFieldKind = "text" | "number" | "date";

/** The value to store for the text of the input; null clears an optional field. */
export const parseInlineValue = (
  kind: InlineFieldKind,
  text: string,
): string | number | null | undefined => {
  const trimmed = text.trim();
  if (kind === "number") {
    if (trimmed === "") return null;
    const number = Number(trimmed.replace(/\s/g, "").replace(",", "."));
    return Number.isFinite(number) && number >= 0 ? number : undefined;
  }
  if (kind === "date") return trimmed === "" ? null : trimmed;
  return trimmed === "" ? undefined : trimmed;
};

import { describe, expect, it } from "vitest";

import { formatInstallMoment } from "./installFormat";

describe("formatInstallMoment", () => {
  it("shows the day and the hour of the agreed installation", () => {
    expect(
      formatInstallMoment({
        install_date: "2026-12-10",
        install_time: "14:30:00",
      }),
    ).toBe("10.12.2026, 14:30");
  });

  it("shows the day alone when no hour is agreed", () => {
    expect(formatInstallMoment({ install_date: "2026-12-10" })).toBe(
      "10.12.2026",
    );
  });

  it("falls back to the free text of an old deal without a date", () => {
    expect(formatInstallMoment({ install_when: " в среду " })).toBe("в среду");
    expect(formatInstallMoment({})).toBe("");
  });
});

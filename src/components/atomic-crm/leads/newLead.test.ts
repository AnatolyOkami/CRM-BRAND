import { describe, expect, it } from "vitest";

import { detectNewLead } from "./newLead";

describe("detectNewLead", () => {
  it("stays silent about the requests that were waiting when the page opened", () => {
    expect(detectNewLead(undefined, 40)).toEqual({ seen: 40, isNew: false });
    expect(detectNewLead(undefined, null)).toEqual({ seen: 0, isNew: false });
  });

  it("signals once when a request with a higher id arrives, then waits for the next one", () => {
    const first = detectNewLead(40, 41);
    expect(first).toEqual({ seen: 41, isNew: true });
    expect(detectNewLead(first.seen, 41)).toEqual({ seen: 41, isNew: false });
  });

  it("does not signal when a waiting request is taken and the newest one gets older", () => {
    expect(detectNewLead(41, 39)).toEqual({ seen: 41, isNew: false });
    expect(detectNewLead(41, null)).toEqual({ seen: 41, isNew: false });
  });
});

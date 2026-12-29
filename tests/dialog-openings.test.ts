import { describe, expect, it } from "vitest";
import { createOpenings } from "@/components/library/dialog-openings";

describe("add dialog openings", () => {
  it("the opening that is shown is current", () => {
    const openings = createOpenings();
    const first = openings.begin();
    expect(openings.isCurrent(first)).toBe(true);
  });

  it("a result from an earlier opening is stale once the dialog is opened again", () => {
    const openings = createOpenings();
    const first = openings.begin();
    const second = openings.begin();
    expect(openings.isCurrent(first)).toBe(false);
    expect(openings.isCurrent(second)).toBe(true);
  });

  it("closing the dialog makes the save that was running stale", () => {
    const openings = createOpenings();
    const first = openings.begin();
    openings.end();
    expect(openings.isCurrent(first)).toBe(false);
  });
});

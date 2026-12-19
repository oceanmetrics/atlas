import { describe, expect, it } from "vitest";
import { topSearchPlaceholder, topSearchShown } from "../../src/shell/topSearch";

describe("top-bar search", () => {
  it("is hidden on the Collections lens, where nothing answers it (ATL-02)", () => {
    expect(topSearchShown("collection")).toBe(false);
  });
  it("is shown on the lenses that mount a picker", () => {
    expect(topSearchShown("species")).toBe(true);
    expect(topSearchShown("scores")).toBe(true);
  });
  it("never promises places it does not search", () => {
    for (const l of ["collection", "species", "scores"] as const) {
      expect(topSearchPlaceholder(l)).not.toMatch(/places/i);
    }
    expect(topSearchPlaceholder("species")).toBe("Search species");
  });
});

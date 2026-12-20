import { describe, expect, it } from "vitest";
import { topSearchLabel } from "../../src/shell/topSearch";

describe("top-bar search", () => {
  it("is hidden on the Collections lens, where nothing answers it (ATL-02)", () => {
    expect(topSearchLabel("collection")).toBeNull();
  });
  it("is shown on the lenses that mount a picker, and says what it searches", () => {
    expect(topSearchLabel("species")).toBe("Search species");
    expect(topSearchLabel("scores")).toBe("Search regions");
  });
  it("never promises places it does not search", () => {
    for (const l of ["collection", "species", "scores"] as const) {
      expect(topSearchLabel(l) ?? "").not.toMatch(/places/i);
    }
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { topSearchLabel } from "../../src/shell/topSearch";

const SHELL = readFileSync(new URL("../../src/shell/Shell.svelte", import.meta.url), "utf8");

describe("top-bar search", () => {
  it("is hidden on the Collections lens of an instance without the Places tool, where nothing answers it (ATL-02)", () => {
    expect(topSearchLabel("collection")).toBeNull();
  });
  it("is shown on the lenses that mount a picker, and says what it searches", () => {
    expect(topSearchLabel("species")).toBe("Search species");
    expect(topSearchLabel("scores")).toBe("Search regions");
  });
  it("never promises places it does not search (no Places tool)", () => {
    for (const l of ["collection", "species", "scores"] as const) {
      expect(topSearchLabel(l) ?? "").not.toMatch(/places/i);
    }
  });
  it("ATL-09: with the Places tool, one search finds places on the Collections lens, species and places on the Species lens", () => {
    expect(topSearchLabel("collection", true)).toBe("Search places");
    expect(topSearchLabel("species", true)).toBe("Search species and places");
    expect(topSearchLabel("scores", true)).toBe("Search regions");
  });
  it("ATL-09: the shell asks with the build's flag, and the bar's own place search is off where the top search finds places", () => {
    expect(SHELL).toContain("topSearchLabel(sel.lens, __PLACE_SEARCH__)");
    expect(SHELL).toMatch(/<om-nav\s+nosearch=\{__PLACE_SEARCH__ \? "" : undefined\}/);
    // the places part of the species search and the Collections lens' box are the lazy TopPlaceSearch, behind the flag
    expect(SHELL).toMatch(/extra=\{__PLACE_SEARCH__ \? placesInSearch : undefined\}/);
    expect(SHELL).toMatch(/import\("\.\.\/places\/TopPlaceSearch\.svelte"\)/);
    expect(SHELL).not.toMatch(/^\s*import\s+TopPlaceSearch/m);
  });
});

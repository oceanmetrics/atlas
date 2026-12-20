// ATL-09 / audit ATL-17: the catalog grouped by what a collection shows (`sdm:response_type`), one rule per branch
import { describe, expect, it } from "vitest";
import { THEME_LABEL, THEME_ORDER, groupByTheme, themeOf } from "../../src/lib/catalog/theme";
import type { CollectionEntry } from "../../src/lib/catalog/load";
import type { StacCollection } from "../../src/lib/catalog/types";

const entry = (rt: string | undefined, group: CollectionEntry["group"] = "oceanmetrics") => ({
  group,
  collection: (rt === undefined ? {} : { "sdm:response_type": rt }) as StacCollection,
});

describe("themeOf", () => {
  it("several layers per item (mixed) and record counts (none) are biodiversity summaries", () => {
    expect(themeOf(entry("mixed"))).toBe("summaries");
    expect(themeOf(entry("none", "obis"))).toBe("summaries");
  });
  it("suitability and probability are habitat suitability", () => {
    expect(themeOf(entry("suitability"))).toBe("suitability");
    expect(themeOf(entry("Probability"))).toBe("suitability");
  });
  it("range is ranges and critical habitat; density and abundance are density", () => {
    expect(themeOf(entry("range", "mst-v7"))).toBe("ranges");
    expect(themeOf(entry("density", "mst-v8"))).toBe("density");
    expect(themeOf(entry("abundance"))).toBe("density");
  });
  it("no response type but a named metric (`atlas:metric`) is a summary", () => {
    expect(themeOf({ group: "obis", collection: { "atlas:metric": "es" } as never })).toBe(
      "summaries",
    );
    expect(themeOf({ group: "obis", collection: { "atlas:metric": 3 } as never })).toBe("other");
  });
  it("unknown, missing or unreadable is Other", () => {
    expect(themeOf(entry("something new"))).toBe("other");
    expect(themeOf(entry(undefined))).toBe("other");
    expect(themeOf({ group: "mst-v8", collection: null })).toBe("other");
  });
  it("an unlisted collection keeps its own group, whatever it shows", () => {
    expect(themeOf(entry("mixed", "unlisted"))).toBe("unlisted");
  });
});

describe("groupByTheme", () => {
  it("lists the themes in their order, the entries in catalog order, empty themes dropped", () => {
    const a = { id: "a", ...entry("range") };
    const b = { id: "b", ...entry("mixed") };
    const c = { id: "c", ...entry("range") };
    const out = groupByTheme([a, b, c]);
    expect(out.map((g) => [g.theme, g.items.map((e) => e.id)])).toEqual([
      ["summaries", ["b"]],
      ["ranges", ["a", "c"]],
    ]);
    expect(out[1].label).toBe("Ranges and critical habitat");
  });
  it("no theme label names a publisher or an instance", () => {
    for (const t of THEME_ORDER)
      expect(THEME_LABEL[t]).not.toMatch(/OceanMetrics|MarineSensitivity|v7|v8/);
  });
});

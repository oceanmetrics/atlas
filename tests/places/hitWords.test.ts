// ATL-03: a folded search hit says what it is, where it is, and how many other collections hold it (the Atlas's
// `src/places/hitWords.ts` until 0.13.0, `@oceanmetrics/places-ui`'s `hitWords` since 0.14.0: these tests hold it to the rule)
import { describe, expect, it } from "vitest";
import { hitWords } from "@oceanmetrics/places-ui";

const hit = {
  id: "ONMS:FKNMS",
  name: "Florida Keys National Marine Sanctuary",
  collection: "noaa_sanctuaries",
  placeType: "sanctuary",
  authority: "ONMS",
  areaKm2: 11764.4,
  centroid: [-81.5, 25] as [number, number],
  attribution: "",
  also: [
    { id: "MPAINV:NMS4", collection: "mpa_inventory" },
    { id: "PSGID:NMS4", collection: "protectedseas" },
    { id: "NMFS:HAPC:20", collection: "nmfs_efh_hapc" },
    { id: "NMFS:HAPC:181", collection: "nmfs_efh_hapc" },
  ],
};
const titles: Record<string, string> = {
  noaa_sanctuaries: "NOAA National Marine Sanctuaries",
  mpa_inventory: "MPA Inventory",
};

describe("hitWords", () => {
  it("names the collection by its title, never its slug, after the kind and the area", () => {
    const w = hitWords(hit, (s) => titles[s]);
    expect(w.meta).toBe("sanctuary · 11,764 km² · NOAA National Marine Sanctuaries");
    expect(w.meta).toContain("NOAA National Marine Sanctuaries");
    expect(w.meta).not.toContain("noaa_sanctuaries");
  });
  it("counts the other collections once each (two NMFS copies are one collection)", () => {
    const w = hitWords(hit, (s) => titles[s]);
    expect(w.also).toBe("Also in 3 other collections");
    expect(w.alsoTitles).toEqual(["MPA Inventory", "protectedseas", "nmfs efh hapc"]);
  });
  it("one other collection is singular; none is null", () => {
    expect(hitWords({ ...hit, also: [hit.also[0]] }, (s) => titles[s]).also).toBe(
      "Also in 1 other collection",
    );
    expect(hitWords({ ...hit, also: [] }, (s) => titles[s]).also).toBeNull();
  });
});

// the chooser of the place picker: the search over the collections, the keys that move along them and the words of each
// entry. The rules were the Atlas's own (`src/lib/placePicker/chooser.ts` until 0.13.0) and are
// `@oceanmetrics/places-ui`'s since 0.14.0; these tests hold the package to them. One rule per test, small synthetic groups.
import { describe, expect, it } from "vitest";
import {
  chooserOrder,
  entryWords,
  filterChooser,
  matchWords,
  stepIn as stepSlug,
  type PickerCollection,
  type PickerGroup,
} from "@oceanmetrics/places-ui";

const coll = (
  slug: string,
  label: string,
  over: Partial<PickerCollection> = {},
): PickerCollection => ({
  slug,
  label,
  n: 10,
  kind: "polygon",
  layerKind: "vector",
  placeType: null,
  theme: "other",
  note: null,
  authority: null,
  sourceLink: null,
  pmtiles: `https://x/${slug}.pmtiles`,
  sourceLayer: slug,
  paint: { line: "#000", fill: "#111" },
  attribution: null,
  ...over,
});
const GROUPS: PickerGroup[] = [
  {
    label: "Bureau of Ocean Energy Management (BOEM)",
    collections: [
      coll("boem_wind_leases", "BOEM offshore wind leases", { note: "lease" }),
      coll("boem_ocs_planning", "OCS planning areas", { note: "planning area" }),
    ],
  },
  {
    label: "Marine Regions (VLIZ)",
    collections: [coll("mr_eez", "Exclusive Economic Zones", { note: "eez" })],
  },
];

describe("the search box", () => {
  it("an empty box keeps every group and collection, in order", () => {
    expect(chooserOrder(filterChooser(GROUPS, "  "))).toEqual([
      "boem_wind_leases",
      "boem_ocs_planning",
      "mr_eez",
    ]);
  });

  it("matches the title, case and accents ignored", () => {
    expect(chooserOrder(filterChooser(GROUPS, "ÉCONOMIC"))).toEqual(["mr_eez"]);
  });

  it("matches the group heading: an agency's name finds all its collections", () => {
    expect(chooserOrder(filterChooser(GROUPS, "vliz"))).toEqual(["mr_eez"]);
    expect(chooserOrder(filterChooser(GROUPS, "energy management"))).toHaveLength(2);
  });

  it("matches the slug and the note (the kind of place)", () => {
    expect(chooserOrder(filterChooser(GROUPS, "mr_eez"))).toEqual(["mr_eez"]);
    expect(chooserOrder(filterChooser(GROUPS, "planning area"))).toEqual(["boem_ocs_planning"]);
  });

  it("every word must match; a group left empty is dropped", () => {
    const out = filterChooser(GROUPS, "boem wind");
    expect(out.map((g) => g.label)).toEqual(["Bureau of Ocean Energy Management (BOEM)"]);
    expect(chooserOrder(out)).toEqual(["boem_wind_leases"]);
    expect(filterChooser(GROUPS, "nothing here")).toEqual([]);
  });
});

describe("the keys along the chooser", () => {
  const order = ["a", "b", "c"];
  it("ArrowDown and ArrowUp move one entry and stop at the ends", () => {
    expect(stepSlug(order, "a", "ArrowDown")).toBe("b");
    expect(stepSlug(order, "c", "ArrowDown")).toBe("c");
    expect(stepSlug(order, "b", "ArrowUp")).toBe("a");
    expect(stepSlug(order, "a", "ArrowUp")).toBe("a");
  });
  it("Home and End go to the first and the last", () => {
    expect(stepSlug(order, "b", "Home")).toBe("a");
    expect(stepSlug(order, "a", "End")).toBe("c");
  });
  it("an entry the search hid, or none, moves to the first", () => {
    expect(stepSlug(order, "gone", "ArrowDown")).toBe("a");
    expect(stepSlug(order, null, "ArrowUp")).toBe("a");
  });
  it("other keys and an empty list move nothing", () => {
    expect(stepSlug(order, "a", "Enter")).toBeNull();
    expect(stepSlug([], "a", "ArrowDown")).toBeNull();
  });
});

describe("the words", () => {
  it("an entry says its number of places and its kind of place", () => {
    expect(entryWords({ n: 18, note: "protected area" })).toBe("18 places · protected area");
    expect(entryWords({ n: 1, note: null })).toBe("1 place");
    expect(entryWords({ n: 13061, note: null })).toBe("13,061 places");
    expect(entryWords({ n: null, note: "eez" })).toBe("eez");
    expect(entryWords({ n: null, note: null })).toBe("");
  });
  it("the search says how many collections match", () => {
    expect(matchWords(41, 41)).toBe("41 collections");
    expect(matchWords(1, 1)).toBe("1 collection");
    expect(matchWords(3, 41)).toBe("3 of 41 collections match");
    expect(matchWords(0, 41)).toBe("No collection matches the search.");
  });
});

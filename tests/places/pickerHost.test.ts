// what this app's two hosts hand the place picker and do with its answer (`src/places/pickerHost.ts`):
// the Layers panel (which places of a collection are drawn) and the Places panel (which are in the list).
import { describe, expect, it } from "vitest";
import { PLACES_SLUG } from "../../src/lib/gazetteer/config";
import { MAX_SUBSET_IDS } from "../../src/lib/gazetteer/overlayUrl";
import type { Place } from "../../src/lib/geo/placeCodec";
import { SELECTION_COLOR, ZONE_OUTLINE_STROKE_BY_THEME } from "../../src/lib/map/colors";
import type { PickRow } from "../../src/lib/placePicker/rows";
import type { PickerResult } from "../../src/lib/placePicker/types";
import { MAX_PLACES } from "../../src/places/model";
import { groupOverlays, type OverlayLayer } from "../../src/places/overlays";
import {
  applyToPlaces,
  builtInGroup,
  changeWords,
  firstPickSlug,
  indexAfter,
  isAreaLayer,
  layerChoice,
  layerInitial,
  layerProblem,
  pickerCollectionOf,
  pickerColors,
  pickerGroups,
  pickerTheme,
  placesCap,
  placesInitial,
} from "../../src/places/pickerHost";

const layer = (slug: string, over: Partial<OverlayLayer> = {}): OverlayLayer => ({
  slug,
  label: `Label of ${slug}`,
  n: 18,
  kind: "polygon",
  placeType: "protected_area",
  theme: "protection",
  pmtiles: `https://data.example/gazetteer/${slug}/places.pmtiles`,
  sourceLayer: slug,
  fillColor: "#e08a1e",
  lineColor: "#a85f00",
  lineWidth: 1,
  attribution: `Credit of ${slug}.`,
  license: null,
  listed: true,
  ...over,
});
const row = (id: string, name = `Name of ${id}`): PickRow => ({
  id,
  name,
  areaKm2: null,
  bbox: null,
});
const result = (slug: string, ids: string[], selected: string[], listed = true): PickerResult => ({
  slug,
  label: slug,
  rows: ids.map((id) => row(id)),
  listed,
  selected: new Set(selected),
});
const gaz = (id: string, name = `Name of ${id}`): Place => ({ kind: "gaz", id, name });
const drawn: Place = {
  kind: "geom",
  name: "Drawn",
  geometry: {
    type: "Polygon",
    coordinates: [
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 0],
      ],
    ],
  },
};

describe("the collections on offer", () => {
  it("a place layer becomes a picker collection: its tiles, kind, credit and own colours", () => {
    expect(pickerCollectionOf(layer("noaa_sanctuaries"))).toEqual({
      slug: "noaa_sanctuaries",
      label: "Label of noaa_sanctuaries",
      n: 18,
      map: {
        pmtiles: "https://data.example/gazetteer/noaa_sanctuaries/places.pmtiles",
        sourceLayer: "noaa_sanctuaries",
        kind: "polygon",
        attribution: "Credit of noaa_sanctuaries.",
      },
      paint: { line: "#a85f00", fill: "#e08a1e" },
    });
  });

  it("the chooser is grouped as the Layers panel groups its place layers, areas only, empty groups dropped", () => {
    const groups = groupOverlays([
      layer("noaa_sanctuaries"),
      layer("mpa_inventory", { label: "Marine protected areas" }),
      layer("boem_wind_leases", { theme: "energy", label: "Wind leases" }),
      layer("calcofi_stations", { theme: "monitoring", kind: "point" }),
      layer("calcofi_lines", { theme: "monitoring", kind: "line" }),
    ]);
    const out = pickerGroups(groups, isAreaLayer);
    expect(out.map((g) => [g.label, g.collections.map((c) => c.slug)])).toEqual([
      ["Protection", ["noaa_sanctuaries", "mpa_inventory"]],
      ["Energy", ["boem_wind_leases"]],
    ]);
    // without the test every layer is kept (the Layers panel draws points and lines too)
    expect(pickerGroups(groups).map((g) => g.label)).toEqual([
      "Protection",
      "Energy",
      "Monitoring",
    ]);
  });

  it("without the list of collections the built-in one is on offer", () => {
    const [group] = builtInGroup({
      pmtiles: "https://x/p.pmtiles",
      sourceLayer: "places",
      attribution: "C.",
    });
    expect(group.collections.map((c) => c.slug)).toEqual([PLACES_SLUG]);
    expect(group.collections[0].map).toEqual({
      pmtiles: "https://x/p.pmtiles",
      sourceLayer: "places",
      attribution: "C.",
      kind: "polygon",
    });
  });

  it("the chooser starts on the collection used last, else the sanctuaries, else the built-in one, else the first", () => {
    const groups = (...slugs: string[]) => [
      { label: "", collections: slugs.map((s) => pickerCollectionOf(layer(s))) },
    ];
    expect(firstPickSlug(groups("a", "noaa_sanctuaries", PLACES_SLUG), "a")).toBe("a");
    expect(firstPickSlug(groups("a", "noaa_sanctuaries", PLACES_SLUG), "gone")).toBe(
      "noaa_sanctuaries",
    );
    expect(firstPickSlug(groups("a", PLACES_SLUG))).toBe(PLACES_SLUG);
    expect(firstPickSlug(groups("b", "a"))).toBe("b");
    expect(firstPickSlug([])).toBeNull();
  });

  it("an instance's default for summarizing is the start when it is offered, else today's order holds", () => {
    const groups = (...slugs: string[]) => [
      { label: "", collections: slugs.map((s) => pickerCollectionOf(layer(s))) },
    ];
    // mr_eez not drawable yet (no pmtiles in the manifest, so not listed): the fallback holds
    expect(firstPickSlug(groups("a", "noaa_sanctuaries", PLACES_SLUG), null, "mr_eez")).toBe(
      "noaa_sanctuaries",
    );
    expect(firstPickSlug(groups("a", PLACES_SLUG), null, "mr_eez")).toBe(PLACES_SLUG);
    // the row gains a pmtiles string: it is listed, and is the start with no code change
    expect(firstPickSlug(groups("a", "noaa_sanctuaries", "mr_eez"), null, "mr_eez")).toBe("mr_eez");
    // the collection used last still wins; an instance without a default keeps today's order
    expect(firstPickSlug(groups("a", "noaa_sanctuaries", "mr_eez"), "a", "mr_eez")).toBe("a");
    expect(firstPickSlug(groups("noaa_sanctuaries", "mr_eez"), null, null)).toBe(
      "noaa_sanctuaries",
    );
  });
});

describe("the look", () => {
  it("the page's theme is the map's; anything else is the dark one", () => {
    expect(pickerTheme("paper")).toBe("paper");
    expect(pickerTheme("navy")).toBe("navy");
    expect(pickerTheme(undefined)).toBe("navy");
  });

  it("a chosen place is the app's selection colour; the hovered one an outline that reads on the theme's basemap", () => {
    expect(pickerColors("paper")).toEqual({
      chosen: SELECTION_COLOR,
      hover: ZONE_OUTLINE_STROKE_BY_THEME.paper,
    });
    expect(pickerColors("navy").hover).toBe(ZONE_OUTLINE_STROKE_BY_THEME.navy);
  });
});

describe("the Layers panel: which places are ticked when the picker opens", () => {
  const rows = ["A", "B", "C", "D"].map((id) => row(id));

  it("a layer that is on without a subset draws every place", () => {
    expect(layerInitial(true, null, rows)).toEqual(["A", "B", "C", "D"]);
  });

  it("a layer that is on with a subset draws that subset", () => {
    expect(layerInitial(true, { mode: "only", ids: ["B"] }, rows)).toEqual(["B"]);
    expect(layerInitial(true, { mode: "except", ids: ["B"] }, rows)).toEqual(["A", "C", "D"]);
  });

  it("a layer that is off draws none, unless a subset was kept for it", () => {
    expect(layerInitial(false, null, rows)).toEqual([]);
    expect(layerInitial(false, { mode: "only", ids: ["C"] }, rows)).toEqual(["C"]);
  });

  it("when the places could not be listed, only an 'only these' subset can be shown", () => {
    expect(layerInitial(true, { mode: "only", ids: ["X", "Y"] }, null)).toEqual(["X", "Y"]);
    expect(layerInitial(true, { mode: "except", ids: ["X"] }, null)).toEqual([]);
    expect(layerInitial(true, null, null)).toEqual([]);
  });
});

describe("the Layers panel: the picker's answer", () => {
  const ids = ["A", "B", "C", "D", "E"];

  it("every place is 'all', none is 'none', else the shorter list", () => {
    expect(layerChoice(result("s", ids, ids))).toBe("all");
    expect(layerChoice(result("s", ids, []))).toBe("none");
    expect(layerChoice(result("s", ids, ["B", "A"]))).toEqual({ mode: "only", ids: ["A", "B"] });
    expect(layerChoice(result("s", ids, ["A", "B", "C", "D"]))).toEqual({
      mode: "except",
      ids: ["E"],
    });
  });

  it("when the places could not be listed the answer is 'only' the clicked ones", () => {
    expect(layerChoice(result("s", ["A"], ["A"], false))).toEqual({ mode: "only", ids: ["A"] });
    expect(layerChoice(result("s", [], [], false))).toBe("none");
  });

  it("a choice a link cannot carry stops Apply with a sentence; one it can does not", () => {
    const many = Array.from({ length: 1000 }, (_, i) => `P:${i}`);
    const tooMany = result("big", many, many.slice(0, MAX_SUBSET_IDS + 1));
    expect(layerChoice(tooMany)).toEqual({ tooMany: MAX_SUBSET_IDS + 1 });
    expect(layerProblem([tooMany])).toContain(`at most ${MAX_SUBSET_IDS}`);
    expect(layerProblem([result("big", many, many.slice(0, MAX_SUBSET_IDS))])).toBeNull();
    expect(layerProblem([result("big", many, many.slice(0, 990))])).toBeNull();
    expect(layerProblem([])).toBeNull();
  });
});

describe("the Places panel: what is ticked and how much room there is", () => {
  it("the collection's places that are in the list are ticked", () => {
    expect(placesInitial(["B", "ZZ"], [row("A"), row("B")])).toEqual(["B"]);
    expect(placesInitial(["B"], null)).toEqual([]);
  });

  it("the cap counts the places that are no gazetteer place apart", () => {
    const cap = placesCap([gaz("A"), drawn, gaz("B")]);
    expect(cap).toMatchObject({ max: MAX_PLACES, other: 1, held: ["A", "B"] });
    expect(cap.words).toContain(String(MAX_PLACES));
  });
});

describe("the Places panel: the list after Apply", () => {
  it("newly ticked places are added at the end in the table's order, by reference", () => {
    const change = applyToPlaces(
      [drawn, gaz("B")],
      [result("s", ["A", "B", "C"], ["C", "B", "A"])],
    );
    expect(change.places).toEqual([drawn, gaz("B"), gaz("A"), gaz("C")]);
    expect(change.added).toEqual([gaz("A"), gaz("C")]);
    expect(change.removed).toEqual([]);
    expect(change.refused).toBeNull();
  });

  it("a place of the collection that is no longer ticked leaves; the others keep their order", () => {
    const change = applyToPlaces(
      [gaz("A"), drawn, gaz("B"), gaz("X")],
      [result("s", ["A", "B"], ["B"])],
    );
    expect(change.places).toEqual([drawn, gaz("B"), gaz("X")]);
    expect(change.removed).toEqual([0]);
    expect(change.added).toEqual([]);
  });

  it("a collection whose places could not be listed never removes anything", () => {
    const change = applyToPlaces([gaz("A")], [result("s", ["C"], ["C"], false)]);
    expect(change.places).toEqual([gaz("A"), gaz("C")]);
    expect(change.removed).toEqual([]);
  });

  it("an id ticked in one collection stays, even where another collection lists it unticked", () => {
    const change = applyToPlaces(
      [gaz("A")],
      [result("one", ["A", "B"], ["A"]), result("two", ["A", "Z"], [])],
    );
    expect(change.places).toEqual([gaz("A")]);
    expect(change.removed).toEqual([]);
  });

  it("several collections are applied together", () => {
    const change = applyToPlaces(
      [gaz("A"), gaz("M")],
      [result("one", ["A", "B"], ["B"]), result("two", ["M", "N"], ["M", "N"])],
    );
    expect(change.places).toEqual([gaz("M"), gaz("B"), gaz("N")]);
    expect(change.removed).toEqual([0]);
  });

  it("the cap holds: what does not fit is refused with the reason, the rest is added", () => {
    const full = Array.from({ length: MAX_PLACES - 1 }, (_, i) => gaz(`H:${i}`));
    const change = applyToPlaces(full, [result("s", ["A", "B"], ["A", "B"])]);
    expect(change.places).toHaveLength(MAX_PLACES);
    expect(change.added).toEqual([gaz("A")]);
    expect(change.refused).toContain(String(MAX_PLACES));
  });

  it("no change is no change", () => {
    const places = [gaz("A"), drawn];
    const change = applyToPlaces(places, [result("s", ["A", "B"], ["A"])]);
    expect(change).toEqual({ places, added: [], removed: [], refused: null });
  });
});

describe("the selected place after places left the list", () => {
  it("keeps pointing at the same place, or at nothing when it left", () => {
    expect(indexAfter(3, [0, 1])).toBe(1);
    expect(indexAfter(3, [4])).toBe(3);
    expect(indexAfter(3, [3])).toBeNull();
    expect(indexAfter(null, [0])).toBeNull();
    expect(indexAfter(0, [])).toBe(0);
  });
});

describe("what the announcer says after Apply", () => {
  it("names one added place, counts several, and says what left", () => {
    expect(changeWords({ added: [gaz("A", "Florida Keys")], removed: [] })).toBe(
      "Added Florida Keys to your places.",
    );
    expect(changeWords({ added: [gaz("A"), gaz("B")], removed: [] })).toBe(
      "Added 2 places to your list.",
    );
    expect(changeWords({ added: [], removed: [2] })).toBe("Removed 1 place from your places.");
    expect(changeWords({ added: [gaz("A", "")], removed: [0, 1] })).toBe(
      "Added A to your places and removed 2 places.",
    );
    expect(changeWords({ added: [], removed: [] })).toBe("No change to your places.");
  });
});

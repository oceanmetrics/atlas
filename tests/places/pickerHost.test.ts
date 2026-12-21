// what this app's two hosts hand the place picker and do with its answer (`src/places/pickerHost.ts`):
// the Layers panel (which places of a collection are drawn) and the Places panel (which are in the list).
import { describe, expect, it } from "vitest";
import type { Layer } from "@oceanmetrics/places";
import {
  authorityGroups,
  authorityLabel,
  collectionOf,
  offeredCollections,
  placeTypeWords,
  type PickRow,
  type PlacesClient,
} from "@oceanmetrics/places-ui";
import { PLACES_SLUG } from "../../src/lib/gazetteer/config";
import { MAX_SUBSET_IDS } from "../../src/lib/gazetteer/overlayUrl";
import type { Place } from "../../src/lib/geo/placeCodec";
import {
  GAZETTEER_COLOR,
  SELECTION_COLOR,
  ZONE_OUTLINE_STROKE_BY_THEME,
} from "../../src/lib/map/colors";
import { MAX_PLACES, hashFromPlaces, placesFromHash } from "../../src/places/model";
import { type OverlayLayer } from "../../src/places/overlays";
import {
  DRAW,
  DRAWN_WORDS,
  MAX_PICK,
  SUMMARIZE,
  applyToPlaces,
  builtInLayer,
  builtInMap,
  changeWords,
  drawChoice,
  drawLabel,
  drawWords,
  lastPick,
  offeredSlugs,
  chooserSlugs,
  pickerActions,
  pickerClientFor,
  pickerMapOf,
  rememberPick,
  summarizeIntoLink,
  firstPickSlug,
  indexAfter,
  isAreaLayer,
  layerChoice,
  layerInitial,
  layerProblem,
  pickerColors,
  pickerTheme,
  placesHeld,
  placesInitial,
  placesMax,
  placesValue,
  type PickerResult,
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
  it("a place layer is drawn on the picker's map by its tiles, kind and credit, in its own colours", () => {
    expect(pickerMapOf(layer("noaa_sanctuaries"))).toEqual({
      map: {
        pmtiles: "https://data.example/gazetteer/noaa_sanctuaries/places.pmtiles",
        sourceLayer: "noaa_sanctuaries",
        kind: "polygon",
        attribution: "Credit of noaa_sanctuaries.",
      },
      paint: { line: "#a85f00", fill: "#e08a1e" },
    });
    expect(pickerMapOf(undefined)).toBeNull();
  });

  it("the chooser's order: by authority, then by title, as the element draws it; unknown slugs last", async () => {
    const manifest: Layer[] = [
      {
        slug: "fx_picker",
        title: "Fixture sanctuaries",
        authority: "FX_",
        geom_type: "MultiPolygon",
        n: 5,
      },
      {
        slug: "fx_other",
        title: "Fixture leases",
        authority: "FX_",
        geom_type: "MultiPolygon",
        n: 2,
      },
      { slug: "boem", title: "Wind leases", authority: "BOEM", geom_type: "MultiPolygon", n: 9 },
    ] as unknown as Layer[];
    const client: PlacesClient = {
      listLayers: () => Promise.resolve(manifest),
      loadIndex: () => Promise.resolve([]),
      search: () => Promise.resolve([]),
    };
    const all = ["fx_picker", "fx_other", "boem", "gone"];
    expect(await chooserSlugs(client, all, ["polygon"])).toEqual([
      "boem",
      "fx_other",
      "fx_picker",
      "gone",
    ]);
    // none used yet and no default on offer: the chooser's first entry, not the panel's first
    expect(firstPickSlug(await chooserSlugs(client, all, ["polygon"]), null, null)).toBe("boem");
    // only what is on offer, and the panel's order when the manifest cannot be read
    expect(await chooserSlugs(client, ["fx_picker", "fx_other"], ["polygon"])).toEqual([
      "fx_other",
      "fx_picker",
    ]);
    const down: PlacesClient = { ...client, listLayers: () => Promise.reject(new Error("403")) };
    expect(await chooserSlugs(down, ["fx_picker", "fx_other"], ["polygon"])).toEqual([
      "fx_picker",
      "fx_other",
    ]);
  });

  it("the picker offers the place layers in the Layers panel's order; Summarize keeps the areas", () => {
    const layers = [
      layer("noaa_sanctuaries"),
      layer("mpa_inventory", { label: "Marine protected areas" }),
      layer("boem_wind_leases", { theme: "energy", label: "Wind leases" }),
      layer("calcofi_stations", { theme: "monitoring", kind: "point" }),
      layer("calcofi_lines", { theme: "monitoring", kind: "line" }),
    ];
    expect(offeredSlugs(layers, isAreaLayer)).toEqual([
      "noaa_sanctuaries",
      "mpa_inventory",
      "boem_wind_leases",
    ]);
    // without the test every layer is kept (the Layers panel draws points and lines too)
    expect(offeredSlugs(layers)).toHaveLength(5);
  });

  it("without the list of collections the built-in one is on offer, and drawn from its own tiles", async () => {
    const tiles = { pmtiles: "https://x/p.pmtiles", sourceLayer: "places", attribution: "C." };
    const down: PlacesClient = {
      listLayers: () => Promise.reject(new Error("403")),
      loadIndex: () => Promise.resolve([]),
      search: () => Promise.resolve([]),
    };
    const layers = await pickerClientFor(down, { fallback: builtInLayer(tiles) }).listLayers();
    expect(offeredCollections(layers).map((c) => [c.slug, c.label, c.kind])).toEqual([
      [PLACES_SLUG, "National Marine Sanctuaries", "polygon"],
    ]);
    expect(builtInMap(tiles)).toEqual({
      map: { ...tiles, kind: "polygon" },
      paint: { line: GAZETTEER_COLOR, fill: GAZETTEER_COLOR },
    });
    // a host with no fallback (the Layers panel) says the list could not be read
    await expect(pickerClientFor(down).listLayers()).rejects.toThrow("403");
  });

  it("the chooser starts on the collection used last, else the built-in one (the sanctuaries), else the first", () => {
    expect(PLACES_SLUG).toBe("noaa_sanctuaries");
    expect(firstPickSlug(["a", "noaa_sanctuaries", PLACES_SLUG], "a")).toBe("a");
    expect(firstPickSlug(["a", "noaa_sanctuaries", PLACES_SLUG], "gone")).toBe("noaa_sanctuaries");
    expect(firstPickSlug(["a", PLACES_SLUG])).toBe(PLACES_SLUG);
    expect(firstPickSlug(["b", "a"])).toBe("b");
    expect(firstPickSlug([])).toBeNull();
  });

  it("an instance's default for summarizing is the start when it is offered, else today's order holds", () => {
    // mr_eez not drawable yet (no pmtiles in the manifest, so not listed): the fallback holds
    expect(firstPickSlug(["a", "noaa_sanctuaries", PLACES_SLUG], null, "mr_eez")).toBe(
      "noaa_sanctuaries",
    );
    expect(firstPickSlug(["a", PLACES_SLUG], null, "mr_eez")).toBe(PLACES_SLUG);
    // the row gains a pmtiles string: it is listed, and is the start with no code change
    expect(firstPickSlug(["a", "noaa_sanctuaries", "mr_eez"], null, "mr_eez")).toBe("mr_eez");
    // the collection used last still wins; an instance without a default keeps today's order
    expect(firstPickSlug(["a", "noaa_sanctuaries", "mr_eez"], "a", "mr_eez")).toBe("a");
    expect(firstPickSlug(["noaa_sanctuaries", "mr_eez"], null, null)).toBe("noaa_sanctuaries");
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

  it("the picker opens with the list's gazetteer places chosen, by id and name", () => {
    expect(placesValue([gaz("A", "Alpha"), drawn, gaz("B")])).toEqual([
      { id: "A", name: "Alpha" },
      { id: "B", name: "Name of B" },
    ]);
    expect(placesHeld([gaz("A"), drawn, gaz("B")])).toEqual(["A", "B"]);
  });

  it("the cap is the list's, less the places that are no gazetteer place (the picker does not show them)", () => {
    expect(placesMax([gaz("A"), drawn, gaz("B")])).toBe(MAX_PLACES - 1);
    expect(placesMax([], 20)).toBe(20);
    // the list's gazetteer places are chosen in the picker, so they take their room there
    expect(placesMax([gaz("A"), gaz("B")], 2)).toBe(2);
  });

  it("is never below one (the picker's floor); a list full of other places is then refused by Summarize these", () => {
    expect(placesMax([drawn, drawn, drawn], 2)).toBe(1);
  });

  it("the Layers panel's picker holds any number of a collection's places", () => {
    expect(MAX_PICK).toBeGreaterThanOrEqual(13_061);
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

  it("the cap holds: what does not fit is counted, the rest is added", () => {
    const full = Array.from({ length: MAX_PLACES - 1 }, (_, i) => gaz(`H:${i}`));
    const change = applyToPlaces(full, [result("s", ["A", "B", "C"], ["A", "B", "C"])]);
    expect(change.places).toHaveLength(MAX_PLACES);
    expect(change.added).toEqual([gaz("A")]);
    expect(change.notFit).toBe(2);
    expect(change.refused).toBeNull();
  });

  it("a place ticked in two collections is counted once", () => {
    const full = Array.from({ length: MAX_PLACES }, (_, i) => gaz(`H:${i}`));
    const change = applyToPlaces(full, [result("one", ["A"], ["A"]), result("two", ["A"], ["A"])]);
    expect(change.notFit).toBe(1);
  });

  it("without drop (Summarize these from Layers) nothing leaves the list, the ticked places are added", () => {
    const change = applyToPlaces([gaz("A"), gaz("X")], [result("s", ["A", "B", "C"], ["C"])], {
      drop: false,
    });
    expect(change.places).toEqual([gaz("A"), gaz("X"), gaz("C")]);
    expect(change.removed).toEqual([]);
    expect(change.added).toEqual([gaz("C")]);
  });

  it("an id too long for a link is refused with its reason, apart from the cap", () => {
    const long = "L:" + "x".repeat(400);
    const change = applyToPlaces([], [result("s", [long], [long])]);
    expect(change.added).toEqual([]);
    expect(change.notFit).toBe(0);
    expect(change.refused).toContain("too long");
  });

  it("no change is no change", () => {
    const places = [gaz("A"), drawn];
    const change = applyToPlaces(places, [result("s", ["A", "B"], ["A"])]);
    expect(change).toEqual({ places, added: [], removed: [], notFit: 0, refused: null });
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

describe("what the announcer says after Summarize these", () => {
  it("names one added place, counts several, and says what left", () => {
    expect(changeWords({ added: [gaz("A", "Florida Keys")], removed: [] })).toBe(
      "Added Florida Keys to Summarize.",
    );
    expect(changeWords({ added: [gaz("A"), gaz("B")], removed: [] })).toBe(
      "Added 2 places to Summarize.",
    );
    expect(changeWords({ added: [], removed: [2] })).toBe("Removed 1 place from Summarize.");
    expect(changeWords({ added: [gaz("A", "")], removed: [0, 1] })).toBe(
      "Added A to Summarize and removed 2 places.",
    );
    expect(changeWords({ added: [], removed: [] })).toBe("No change to the places to summarize.");
  });

  it("says how many did not fit, and the limit", () => {
    expect(changeWords({ added: [gaz("A"), gaz("B"), gaz("C")], removed: [], notFit: 2 })).toBe(
      `Added 3 places to Summarize. 2 did not fit: Summarize takes at most ${MAX_PLACES} places.`,
    );
    expect(changeWords({ added: [], removed: [], notFit: 4 })).toBe(
      `No place added. 4 did not fit: Summarize takes at most ${MAX_PLACES} places.`,
    );
  });
});

// ---- 0.10.0: the chooser, the two outcomes ----

describe("the chooser: collections under their authority", () => {
  // the chooser is `<om-place-picker group-by="authority">` since 0.14.0: these hold the package to the Atlas's rules
  const src = (title: string) => ({ href: "https://src.example/", title });
  const row = (slug: string, over: Record<string, unknown> = {}): Layer =>
    ({
      slug,
      title: `Title of ${slug}`,
      geom_type: "MultiPolygon",
      place_type: "protected_area",
      n: 3,
      ...over,
    }) as unknown as Layer;

  it("an authority's heading is the source title more than half of its collections share", () => {
    expect(
      authorityLabel("BOEM", [
        { sourceLink: src("BOEM") },
        { sourceLink: src("BOEM") },
        { sourceLink: src("Other page") },
      ]),
    ).toBe("BOEM");
    expect(
      authorityLabel("MRGID", [
        { sourceLink: src("Marine Regions (VLIZ)") },
        { sourceLink: src("Marine Regions (VLIZ)") },
        { sourceLink: src("Marine Regions (VLIZ) and FAO") },
      ]),
    ).toBe("Marine Regions (VLIZ)");
  });

  it("no shared source title (or none at all) is the authority code", () => {
    expect(authorityLabel("NMFS", [{ sourceLink: src("A") }, { sourceLink: src("B") }])).toBe(
      "NMFS",
    );
    expect(authorityLabel("X", [{ sourceLink: null }])).toBe("X");
  });

  it("one collection takes its own source title", () => {
    expect(authorityLabel("ONMS", [{ sourceLink: src("NOAA ONMS") }])).toBe("NOAA ONMS");
  });

  it("groups by authority, headings alphabetical, no authority last as Other, titles alphabetical inside", () => {
    const out = authorityGroups(
      [
        row("z_lease", { authority: "BOEM", title: "Wind leases", source_link: src("BOEM page") }),
        row("a_plan", {
          authority: "BOEM",
          title: "Planning areas",
          source_link: src("BOEM page"),
        }),
        row("eez", { authority: "MRGID", title: "EEZ", source_link: src("Marine Regions (VLIZ)") }),
        row("places", { authority: null, title: "Sanctuaries and regions" }),
      ].map(collectionOf),
    );
    expect(out.map((g) => [g.label, g.collections.map((c) => c.slug)])).toEqual([
      ["BOEM page", ["a_plan", "z_lease"]],
      ["Marine Regions (VLIZ)", ["eez"]],
      ["Other", ["places"]],
    ]);
  });

  it("each entry carries its kind of place, and a drawn mark (this app's) when the map draws it", async () => {
    const [a, b] = [
      row("a", { authority: "X", place_type: "protected_area" }),
      row("b", { authority: "X", place_type: null }),
    ];
    expect([a, b].map(collectionOf).map((c) => [c.slug, c.note])).toEqual([
      ["a", "protected area"],
      ["b", null],
    ]);
    expect(placeTypeWords("navigation_measure")).toBe("navigation measure");
    const up: PlacesClient = {
      listLayers: () => Promise.resolve([a, b, row("c", { status_label: "rescinded" })]),
      loadIndex: () => Promise.resolve([]),
      search: () => Promise.resolve([]),
    };
    const layers = await pickerClientFor(up, { drawn: ["b", "c"] }).listLayers();
    expect(layers.map(collectionOf).map((c) => c.label)).toEqual([
      "Title of a",
      `Title of b (${DRAWN_WORDS})`,
      `Title of c (rescinded, ${DRAWN_WORDS})`,
    ]);
  });

  it("keeps only what the host offers (Summarize: areas); a group left empty is dropped", () => {
    const layers = [
      row("a", { authority: "X" }),
      row("l", { authority: "Y", geom_type: "LineString" }),
    ];
    const out = authorityGroups(
      offeredCollections(layers, { only: ["a", "l"], kinds: ["polygon"] }),
    );
    expect(out.map((g) => g.collections.map((c) => c.slug))).toEqual([["a"]]);
  });

  it("an older manifest with no authority at all is grouped by theme", () => {
    const out = authorityGroups(
      [row("a"), row("w", { place_type: "lease", title: "Wind" })].map(collectionOf),
    );
    expect(out.map((g) => g.label)).toEqual(["Protection", "Energy"]);
  });
});

describe("the collection used last is shared by both hosts", () => {
  it("is remembered and read back", () => {
    rememberPick("mr_eez");
    expect(lastPick()).toBe("mr_eez");
    rememberPick(null);
    expect(lastPick()).toBeNull();
  });
});

describe("Draw", () => {
  const ids = ["A", "B", "C", "D", "E"];

  it("nothing ticked draws every place (adding a collection needs no tick), all ticked too", () => {
    expect(drawChoice(result("s", ids, []))).toBe("all");
    expect(drawChoice(result("s", ids, ids))).toBe("all");
  });

  it("a few ticked draw only those; a link that cannot carry them is too many", () => {
    expect(drawChoice(result("s", ids, ["B"]))).toEqual({ mode: "only", ids: ["B"] });
    const many = Array.from({ length: 1000 }, (_, i) => `P:${i}`);
    expect(drawChoice(result("big", many, many.slice(0, 500)))).toEqual({ tooMany: 500 });
  });

  it("the button says what will be drawn", () => {
    expect(drawLabel(result("s", ids, []), 5)).toBe("Draw all 5");
    expect(drawLabel(result("s", ids, ["A", "B"]), 5)).toBe("Draw 2 of 5");
    expect(drawLabel(result("s", ["A"], ["A"], false), null)).toBe("Draw 1 place");
    expect(drawLabel(result("s", ids, []), null)).toBe("Draw all");
    expect(drawLabel(null, 5)).toBe("Draw");
  });

  it("the announcer says what is drawn", () => {
    expect(drawWords("all", "Sanctuaries", "18")).toBe("Drawing every place of Sanctuaries.");
    expect(drawWords({ mode: "only", ids: ["A"] }, "Sanctuaries", "1 of 18")).toBe(
      "Drawing 1 of 18 places of Sanctuaries.",
    );
  });
});

describe("the picker's two actions", () => {
  const ids = ["A", "B", "C"];
  const base = {
    results: [] as PickerResult[],
    shown: null as PickerResult | null,
    n: 3,
    places: [] as Place[],
    summarizable: () => true,
  };
  const byId = (actions: ReturnType<typeof pickerActions>) =>
    Object.fromEntries(actions.map((a) => [a.id, a]));

  it("from Layers Draw comes first and is primary; from Summarize, Summarize these", () => {
    const r = result("s", ids, ["A"]);
    const layers = pickerActions({ ...base, host: "layers", results: [r], shown: r });
    expect(layers.map((a) => [a.id, a.primary])).toEqual([
      [DRAW, true],
      [SUMMARIZE, false],
    ]);
    const summarize = pickerActions({ ...base, host: "summarize", results: [r], shown: r });
    expect(summarize.map((a) => [a.id, a.primary])).toEqual([
      [SUMMARIZE, true],
      [DRAW, false],
    ]);
    expect(byId(summarize)[SUMMARIZE].label).toBe("Summarize these");
  });

  it("Summarize these with nothing ticked says to tick; with the ticked places already in the list, says so", () => {
    const none = result("s", ids, []);
    expect(
      byId(pickerActions({ ...base, host: "layers", results: [none], shown: none }))[SUMMARIZE]
        .problem,
    ).toBe("Tick the places to summarize.");
    const held = result("s", ids, ["A"]);
    expect(
      byId(
        pickerActions({
          ...base,
          host: "summarize",
          results: [held],
          shown: held,
          places: [gaz("A")],
        }),
      )[SUMMARIZE].problem,
    ).toBe("The ticked places are already in Summarize.");
  });

  it("from Summarize, unticking a place of the list is a change (it leaves)", () => {
    const r = result("s", ids, []);
    expect(
      byId(
        pickerActions({ ...base, host: "summarize", results: [r], shown: r, places: [gaz("A")] }),
      )[SUMMARIZE].problem,
    ).toBeNull();
  });

  it("a note says how many will not fit; a full list refuses with the limit", () => {
    const nearly = Array.from({ length: MAX_PLACES - 1 }, (_, i) => gaz(`H:${i}`));
    const r = result("s", ids, ids);
    const a = byId(
      pickerActions({ ...base, host: "layers", results: [r], shown: r, places: nearly }),
    )[SUMMARIZE];
    expect(a.problem).toBeNull();
    expect(a.note).toBe(
      `1 will be added to Summarize; 2 will not fit (at most ${MAX_PLACES} places).`,
    );
    const full = [...nearly, gaz("H:last")];
    expect(
      byId(pickerActions({ ...base, host: "layers", results: [r], shown: r, places: full }))[
        SUMMARIZE
      ].problem,
    ).toBe(`Summarize is full: it takes at most ${MAX_PLACES} places.`);
  });

  it("a collection of lines or points cannot be summarized; it can still be drawn", () => {
    const r = result("lines", ids, []);
    const out = byId(
      pickerActions({ ...base, host: "layers", results: [r], shown: r, summarizable: () => false }),
    );
    expect(out[SUMMARIZE].problem).toMatch(/^Only areas can be summarized/);
    expect(out[DRAW].problem).toBeNull();
    expect(out[DRAW].label).toBe("Draw all 3");
  });

  it("Draw refuses a choice too long for a link, with the reason", () => {
    const many = Array.from({ length: 1000 }, (_, i) => `P:${i}`);
    const r = result("big", many, many.slice(0, MAX_SUBSET_IDS + 1));
    const draw = byId(pickerActions({ ...base, host: "layers", results: [r], shown: r, n: 1000 }))[
      DRAW
    ];
    expect(draw.problem).toContain(`at most ${MAX_SUBSET_IDS}`);
  });
});

describe("Summarize these from the Layers panel (the link alone)", () => {
  it("adds the ticked places to the link's list, takes nothing out, selects the last added", () => {
    const pl = hashFromPlaces([gaz("A"), gaz("X")]);
    const out = summarizeIntoLink(pl, [result("s", ["A", "B", "C"], ["B", "C"])]);
    expect(placesFromHash(out.pl).map((p) => (p.kind === "gaz" ? p.id : p.kind))).toEqual([
      "A",
      "X",
      "B",
      "C",
    ]);
    expect(out.select).toBe(3);
    expect(out.change.removed).toEqual([]);
  });

  it("nothing added leaves the link as it was and selects nothing", () => {
    const pl = hashFromPlaces([gaz("A")]);
    const out = summarizeIntoLink(pl, [result("s", ["A"], ["A"])]);
    expect(out.pl).toBe(pl);
    expect(out.select).toBeNull();
  });
});

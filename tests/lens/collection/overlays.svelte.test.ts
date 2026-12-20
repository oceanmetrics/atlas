// A collection's own vector overlays through the REAL runes-based lens state (the "runes" project of
// vitest.config.ts): `atlas:overlays` lists them, `cov=` says which are on (else the defaults), a toggle
// writes the URL and lands back on "absent" at the defaults, "Only features matching the selected layer"
// (`covf=1`) filters by the Item's `atlas:overlay_filter`, another collection starts from its own defaults,
// and the hover/click interaction is a lazy chunk installed once an overlay is on. The synthetic catalog
// (tests/fixtures/catalog/) with overlays added to its raster collection.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { flushSync } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import type { CollectionLens } from "../../../src/lens/collection/state.svelte";
import type { CollectionOverlayInteractionOptions } from "../../../src/lens/collection/overlayInteraction";
import type { MapHandle } from "../../../src/lib/map/map";
import type { RasterInteractionOptions } from "../../../src/lib/map/layers/rasterValue";
import { registerOverlayProbe } from "../../../src/lib/map/clickInfo";
import { FIXTURE_BASE, fakeFetch, jsonResponse } from "../../catalog/support";

const raster: { opts: RasterInteractionOptions | null } = { opts: null };
vi.mock("../../../src/lib/map/layers/rasterValue", async (orig) => ({
  ...(await orig<typeof import("../../../src/lib/map/layers/rasterValue")>()),
  installRasterInteraction: (_map: unknown, opts: RasterInteractionOptions) => {
    raster.opts = opts;
    return { destroy: () => void (raster.opts = null) };
  },
}));
const installed: { opts: CollectionOverlayInteractionOptions | null; count: number } = {
  opts: null,
  count: 0,
};
vi.mock("../../../src/lens/collection/overlayInteraction", () => ({
  installCollectionOverlayInteraction: (
    _map: unknown,
    opts: CollectionOverlayInteractionOptions,
  ) => {
    installed.opts = opts;
    installed.count++;
    return { destroy: () => void (installed.opts = null) };
  },
}));

const { createCollectionLens } = await import("../../../src/lens/collection/state.svelte");
const { createSelStore } = await import("../../../src/lib/state/sel.svelte");

const ROOT = join(__dirname, "../../fixtures/catalog");
const readJson = (p: string) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));
const PM = "application/vnd.pmtiles";
const OVERLAYS = [
  {
    id: "sightings_vessel",
    title: "Vessel sightings",
    asset: "sightings_vessel",
    source_layer: "sightings_vessel",
    geometry: "point",
    color: "#c51b7d",
    default: true,
    filter_field: "models",
  },
  {
    id: "effort_vessel",
    title: "Vessel effort",
    asset: "effort_vessel",
    source_layer: "effort_vessel",
    geometry: "line",
    color: "#4d4d4d",
    default: true,
  },
  {
    id: "hexagons",
    title: "Model hexagons",
    asset: "hexagons",
    source_layer: "hexagons",
    geometry: "polygon",
    color: "#777777",
  },
];

// a species select (with the models it has) and a select that follows the Item's `metric`
const FILTERS = [
  {
    id: "species",
    title: "Species",
    type: "select",
    field: "aphia_id",
    overlays: ["sightings_vessel"],
    options: [{ value: 137209, label: "Loggerhead", count: 3, layers: ["seaTurtles"] }],
  },
  {
    id: "metric",
    title: "Metric",
    type: "select",
    field: "metric_code",
    overlays: ["sightings_vessel", "effort_vessel"],
    options: [
      { value: 1, label: "Risk", dim_value: "risk" },
      { value: 2, label: "Share", dim_value: "share" },
    ],
    follow_dim: "metric",
  },
  {
    id: "year",
    title: "Year",
    type: "range",
    field: "year",
    overlays: ["effort_vessel"],
    min: 2003,
    max: 2024,
  },
];

function override(url: string): Response | undefined {
  if (url === `${FIXTURE_BASE}aquamaps_eov/collection.json`) {
    const c = readJson("aquamaps_eov/collection.json");
    c["atlas:overlays"] = OVERLAYS;
    c["atlas:overlay_filters"] = FILTERS;
    c["cube:dimensions"].eov["atlas:taxon_dim"] = true;
    c.assets = {
      ...c.assets,
      sightings_vessel: { href: "./overlays/sightings_vessel.pmtiles", type: PM },
      effort_vessel: { href: "./overlays/effort_vessel.pmtiles", type: PM },
      hexagons: { href: "./overlays/hexagons.pmtiles", type: PM },
    };
    return jsonResponse(c);
  }
  if (url === `${FIXTURE_BASE}aquamaps_eov/items/fish_risk.json`) {
    const it = readJson("aquamaps_eov/items/fish_risk.json");
    it.properties["atlas:overlay_filter"] = { field: "models", token: "rices_whale" };
    return jsonResponse(it);
  }
  return undefined;
}

let lens: CollectionLens;
let selStore: ReturnType<typeof createSelStore>;
let stop: () => void;
let onCellClick: Mock<() => void>;
// a condition, never a count of ticks: poll (flushing effects) until `check` holds or the timeout
const settle = (check: () => void) =>
  vi.waitFor(
    () => {
      flushSync();
      check();
    },
    { timeout: 5000, interval: 10 },
  );

beforeEach(async () => {
  vi.stubGlobal("history", {
    state: null,
    replaceState: () => undefined,
    pushState: () => undefined,
  });
  installed.opts = null;
  installed.count = 0;
  onCellClick = vi.fn<() => void>();
  // a map that answers every call the hex painter and interaction make with nothing
  const map = {
    on: () => undefined,
    off: () => undefined,
    getSource: () => undefined,
    setFeatureState: () => undefined,
    getCanvas: () => ({ style: { cursor: "" } }),
    queryRenderedFeatures: () => [],
    project: ([lon, lat]: [number, number]) => ({ x: lon, y: lat }),
  };
  const handle = {
    map,
    camera: () => ({ lon: 0, lat: 0, zoom: 2 }),
    flyTo: vi.fn(),
    flyToBounds: vi.fn(),
  } as unknown as MapHandle;
  selStore = createSelStore({
    search: `?c=aquamaps_eov&i=fish_risk&catalog=${encodeURIComponent(FIXTURE_BASE)}`,
    hash: "",
    pathname: "/",
  });
  stop = $effect.root(() => {
    lens = createCollectionLens({
      selStore,
      mapHandle: () => handle,
      loadOptions: { base: FIXTURE_BASE, fetchImpl: fakeFetch(override).fetch, cache: new Map() },
      valueSource: { pointValue: async () => 1, pointValues: async () => ({ values: [] }) },
      cogExtent: { get: async () => null, size: 0, requests: 0 },
      histogram: { get: async () => null, size: 0, clear: () => undefined },
      rescale: { get: async () => null, size: 0, clear: () => undefined },
      storage: null,
      onCellClick,
    });
  });
  // wait for the overlays themselves: the lazy overlay runtime (a dynamic import) resolves after the
  // entry and the Item, and the first tests read the overlays, their style and the filters at once
  await settle(() => {
    expect(lens.entry?.id).toBe("aquamaps_eov");
    expect(lens.item?.id).toBe("fish_risk");
    expect(lens.overlays.some((o) => o.on)).toBe(true);
    expect(lens.mapInputs.overlays?.layers.length ?? 0).toBeGreaterThan(0);
    expect(lens.featureFilters).toHaveLength(3);
  });
});
afterEach(() => {
  stop();
  vi.unstubAllGlobals();
});

const layerIds = () => (lens.mapInputs.overlays?.layers ?? []).map((l) => l.layer.id);

describe("the lens draws a collection's own overlays", () => {
  it("lists them in the collection's order; the defaults are on with no cov= in the URL", () => {
    expect(lens.overlays.map((o) => [o.spec.id, o.on])).toEqual([
      ["sightings_vessel", true],
      ["effort_vessel", true],
      ["hexagons", false],
    ]);
    // bottom first: effort under sightings
    expect(layerIds()).toEqual(["cov-effort_vessel-line", "cov-sightings_vessel-circle"]);
  });

  it("a toggle writes cov=, several can be on at once, and the defaults again are absent", () => {
    lens.toggleOverlay("hexagons", true);
    flushSync();
    expect(selStore.sel.cov).toEqual(["sightings_vessel", "effort_vessel", "hexagons"]);
    expect(layerIds()).toEqual([
      "cov-hexagons-fill",
      "cov-hexagons-outline",
      "cov-effort_vessel-line",
      "cov-sightings_vessel-circle",
    ]);
    lens.toggleOverlay("hexagons", false);
    flushSync();
    expect(selStore.sel.cov).toBeUndefined();
    lens.toggleOverlay("sightings_vessel", false);
    lens.toggleOverlay("effort_vessel", false);
    flushSync();
    expect(selStore.sel.cov).toEqual([]);
    expect(lens.mapInputs.overlays).toBeNull();
  });

  it("covf=1 filters the overlays whose filter_field is the Item's atlas:overlay_filter field", () => {
    expect(lens.overlayFilter).toMatchObject({ offered: true, enabled: true, on: false });
    lens.setOverlayFilter(true);
    flushSync();
    expect(selStore.sel.covf).toBe(true);
    const filterOf = (id: string) =>
      (
        lens.mapInputs.overlays!.layers.find((l) => l.layer.id === id)!.layer as {
          filter?: unknown;
        }
      ).filter;
    expect(JSON.stringify(filterOf("cov-sightings_vessel-circle"))).toContain("|rices_whale|");
    // the effort declares no filter_field: no token (its only filter is the metric the Item follows)
    expect(JSON.stringify(filterOf("cov-effort_vessel-line"))).not.toContain("rices_whale");
    lens.setOverlayFilter(false);
    flushSync();
    expect(selStore.sel.covf).toBeUndefined();
  });

  it("installs the lazy hover/click interaction with the overlays that are on, top first", async () => {
    await settle(() => expect(installed.opts).not.toBeNull());
    expect(installed.opts!.overlays().map((s) => s.id)).toEqual([
      "sightings_vessel",
      "effort_vessel",
    ]);
    lens.toggleOverlay("sightings_vessel", false);
    flushSync();
    expect(installed.opts!.overlays().map((s) => s.id)).toEqual(["effort_vessel"]);
    // nothing on: uninstalled
    lens.toggleOverlay("effort_vessel", false);
    flushSync();
    expect(installed.opts).toBeNull();
  });

  it("another collection starts from its own defaults (cov and covf are dropped)", async () => {
    lens.toggleOverlay("hexagons", true);
    lens.setOverlayFilter(true);
    flushSync();
    lens.selectCollection("biotrack_indicators");
    await settle(() => expect(lens.entry?.id).toBe("biotrack_indicators"));
    expect(selStore.sel.cov).toBeUndefined();
    expect(selStore.sel.covf).toBeUndefined();
    expect(lens.overlays).toEqual([]);
    expect(lens.mapInputs.overlays ?? null).toBeNull();
  });

  it("a click on an overlay feature selects the point but leaves the panel where it is", async () => {
    await settle(() => expect(raster.opts).not.toBeNull());
    // no overlay feature under the click: the panel opens Details, as before
    raster.opts!.onClickStart([-88, 27]);
    expect(onCellClick).toHaveBeenCalledTimes(1);
    // a sighting under the click (the overlay's own LENS probe answers): its card answers instead
    const off = registerOverlayProbe((p) => p.x === -86.5, { lens: true });
    raster.opts!.onClickStart([-86.5, 28.9]);
    expect(onCellClick).toHaveBeenCalledTimes(1);
    expect(lens.point?.lngLat).toEqual([-86.5, 28.9]);
    off();
  });

  it("following a link to another collection drops cov and covf", async () => {
    lens.toggleOverlay("hexagons", true);
    lens.setOverlayFilter(true);
    flushSync();
    lens.followLink({ c: "biotrack_indicators", i: undefined });
    expect(selStore.sel.cov).toBeUndefined();
    expect(selStore.sel.covf).toBeUndefined();
  });

  it("the feature filters: the metric follows the Item, a choice writes cff=, the layers carry them", async () => {
    await settle(() => expect(lens.featureFilters).toHaveLength(3));
    const filterOf = (id: string) =>
      (
        lens.mapInputs.overlays!.layers.find((l) => l.layer.id === id)!.layer as {
          filter?: unknown;
        }
      ).filter;
    // fish_risk: the metric filter follows `risk` -> option 1, on the two overlays it lists
    expect(lens.featureFilters[1].followLabel).toBe("Follow the map (Risk)");
    expect(filterOf("cov-effort_vessel-line")).toEqual([
      "==",
      ["to-number", ["get", "metric_code"]],
      1,
    ]);
    lens.chooseFeatureFilter("species", 137209);
    lens.chooseFeatureFilter("year", { from: 2018, to: 2017 });
    flushSync();
    expect(selStore.sel.cff).toEqual({ species: "137209", year: "2017-2018" });
    expect(filterOf("cov-sightings_vessel-circle")).toEqual([
      "all",
      ["==", ["to-number", ["get", "aphia_id"]], 137209],
      ["==", ["to-number", ["get", "metric_code"]], 1],
    ]);
    // choosing a species never changes the layer
    expect(lens.item?.id).toBe("fish_risk");
    // All overrides the map; the whole range and "follow" are absent again
    lens.chooseFeatureFilter("metric", "all");
    lens.chooseFeatureFilter("year", { from: 2003, to: 2024 });
    flushSync();
    expect(selStore.sel.cff).toEqual({ species: "137209", metric: "all" });
    lens.chooseFeatureFilter("metric", "follow");
    flushSync();
    expect(selStore.sel.cff).toEqual({ species: "137209" });
  });

  it("Show model switches the taxon dimension to that layer (the other dimensions kept)", async () => {
    await settle(() => expect(lens.featureFilters).toHaveLength(3));
    expect(lens.taxonDimension?.key).toBe("eov");
    lens.showModel("seaTurtles");
    await settle(() => expect(lens.item?.id).toBe("seaTurtles_risk"));
    // and the metric filter now follows the new Item's metric too
    lens.selectDim("metric", "share");
    await settle(() => expect(lens.featureFilters[1].followLabel).toBe("Follow the map (Share)"));
  });

  it("another collection drops cff with cov and covf", async () => {
    lens.chooseFeatureFilter("year", { from: 2010, to: 2011 });
    flushSync();
    expect(selStore.sel.cff).toEqual({ year: "2010-2011" });
    lens.selectCollection("biotrack_indicators");
    await settle(() => expect(lens.entry?.id).toBe("biotrack_indicators"));
    expect(selStore.sel.cff).toBeUndefined();
  });
});

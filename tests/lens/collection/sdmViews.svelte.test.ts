// The stac-sdm 1.1 views in the REAL runes-based lens state (the "runes" project of vitest.config.ts): the
// profiles of a clicked point (`atlas:profile`: one long table, else the sibling Items), the paired uncertainty
// surface (`unc=`), and the proof that a collection without any of it (the 1.0.0 shape: the synthetic
// aquamaps_eov, with its `atlas:flower`) reads exactly as it did. The demo collection is tests/fixtures/sdm_demo/,
// served under the synthetic catalog; the map is a stub and the raster click is captured so a test can "click".
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { flushSync } from "svelte";
import { afterEach, describe, expect, it, vi, type Mock } from "vitest";
import type { CollectionLens } from "../../../src/lens/collection/state.svelte";
import type { ProfileTableRows } from "../../../src/lib/catalog/profileTable";
import type { RasterInteractionOptions } from "../../../src/lib/map/layers/rasterValue";
import type { MapHandle } from "../../../src/lib/map/map";
import type { ValueSource } from "../../../src/lib/raster/point";
import { FIXTURE_BASE, fakeFetch, jsonResponse } from "../../catalog/support";

const captured: { opts: RasterInteractionOptions | null } = { opts: null };
vi.mock("../../../src/lib/map/layers/rasterValue", async (orig) => ({
  ...(await orig<typeof import("../../../src/lib/map/layers/rasterValue")>()),
  installRasterInteraction: (_map: unknown, opts: RasterInteractionOptions) => {
    captured.opts = opts;
    return { destroy: () => void (captured.opts = null) };
  },
}));

const { createCollectionLens } = await import("../../../src/lens/collection/state.svelte");
const { createSelStore } = await import("../../../src/lib/state/sel.svelte");
const { flowerInputsOf } = await import("../../../src/lib/catalog/profile");

const CATALOG = join(__dirname, "../../fixtures/catalog");
const DEMO = join(__dirname, "../../fixtures/sdm_demo");
const DEMO_URL = `${FIXTURE_BASE}sdm_demo/`;

function demoOverride(url: string): Response | undefined {
  if (url === `${FIXTURE_BASE}catalog.json`) {
    const cat = JSON.parse(readFileSync(join(CATALOG, "catalog.json"), "utf8"));
    cat.links.push({ rel: "child", href: "./sdm_demo/collection.json", title: "SDM demo" });
    return jsonResponse(cat);
  }
  if (url.startsWith(DEMO_URL)) {
    const file = join(DEMO, url.slice(DEMO_URL.length));
    return existsSync(file) ? new Response(readFileSync(file)) : new Response("", { status: 404 });
  }
  return undefined;
}

// the pixel the browser check clicks: row 6, column 13 of the 16 x 24 grid, so cell 6 * 24 + 13 + 1
const CLICK: [number, number] = [-67.6, 42.4];
const CELL = 158;
/** what each file answers at the click, band by band (the month for the 12-band suitability files). */
const fileBands = (url: string): (number | null)[] => {
  const scale = url.includes("_sd.tif")
    ? 0.001
    : url.includes("ssp245")
      ? 0.02
      : url.includes("ssp585")
        ? 0.03
        : 0.01;
  return Array.from({ length: 12 }, (_, i) => Number(((i + 1) * scale).toFixed(4)));
};
/** the long table: cell 158 only, the prediction of every scenario and month, offset so it is told apart. */
const TABLE: ProfileTableRows = ["present", "ssp245", "ssp585"].flatMap((scenario, s) =>
  Array.from({ length: 12 }, (_, i) => ({
    cell: CELL,
    scenario,
    month: i + 1,
    value: 0.5 + s / 10 + (i + 1) / 1000,
  })),
);

let lens: CollectionLens;
let selStore: ReturnType<typeof createSelStore>;
let stop: (() => void) | null = null;
let pointValues: Mock<ValueSource["pointValues"]>;
let readTable: Mock<(source: string | ArrayBuffer) => Promise<ProfileTableRows | null>>;

const settle = (check: () => void) =>
  vi.waitFor(() => {
    flushSync();
    check();
  });

async function open(search: string, table: ProfileTableRows | null = TABLE): Promise<void> {
  vi.stubGlobal("history", { state: null, replaceState: () => undefined });
  pointValues = vi.fn<ValueSource["pointValues"]>(async (req) => ({
    values:
      req.cogUrl?.includes("aquamaps") || !req.cogUrl?.includes("sdm_demo")
        ? [50, 80, 60, 40, 20, null, null, 50, 5]
        : fileBands(req.cogUrl),
  }));
  readTable = vi.fn(async () => table);
  const handle = {
    map: {},
    camera: () => ({ lon: -68, lat: 42, zoom: 6 }),
    flyTo: vi.fn(),
    flyToBounds: vi.fn(),
  } as unknown as MapHandle;
  selStore = createSelStore({
    search: `${search}&catalog=${encodeURIComponent(FIXTURE_BASE)}`,
    hash: "",
    pathname: "/",
  });
  stop = $effect.root(() => {
    lens = createCollectionLens({
      selStore,
      mapHandle: () => handle,
      loadOptions: {
        base: FIXTURE_BASE,
        fetchImpl: fakeFetch(demoOverride).fetch,
        cache: new Map(),
      },
      // the demo's Items are drawn and read in the browser (they carry a web-mercator copy), the 1.0.0 fixture
      // through the tile server: one stub answers both
      valueSource: { pointValue: vi.fn(async () => 0.01), pointValues },
      cogValueSource: { pointValue: vi.fn(async () => 0.01), pointValues },
      readProfileTable: readTable,
      cogExtent: { get: async () => null, size: 0, requests: 0 },
      histogram: { get: async () => null, size: 0, clear: () => undefined },
      rescale: { get: async () => null, size: 0, clear: () => undefined },
      storage: null,
    });
  });
  await settle(() => {
    expect(lens.item).not.toBeNull();
    expect(captured.opts).not.toBeNull();
  });
}

/** a click on the raster layer: the interaction marks the place, reads the pixel, then hands the value over. */
async function click(at: [number, number] = CLICK): Promise<number | null> {
  const o = captured.opts!;
  o.onClickStart(at);
  const value = await o.read(at, new AbortController().signal);
  o.onClickValue(at, value);
  flushSync();
  return value;
}

afterEach(() => {
  stop?.();
  stop = null;
  vi.unstubAllGlobals();
});

describe("the profiles of a clicked point (atlas:profile)", () => {
  it("none before a click; three after it, in the hint's order and layouts", async () => {
    await open("?c=sdm_demo&i=present_m03");
    expect(lens.profiles).toEqual([]);
    expect(await click()).toBe(0.03);
    await settle(() => {
      expect(lens.profiles.map((p) => [p.title, p.spec.layout])).toEqual([
        ["Seasonal cycle", "line"],
        ["Scenarios", "bars"],
        ["Seasonal rose", "flower"],
      ]);
      expect(lens.profiles.every((p) => !p.loading)).toBe(true);
    });
    expect(lens.profileRange).toEqual([0, 1]);
  });

  it("TABLE SOURCE: the line is answered by the long table, at the cell of the point, in one read", async () => {
    await open("?c=sdm_demo&i=ssp245_m03");
    await click();
    await settle(() => expect(lens.profiles[0]?.loading).toBe(false));
    const line = lens.profiles[0];
    expect(readTable).toHaveBeenCalledTimes(1);
    expect(readTable.mock.calls[0][0]).toBe(`${DEMO_URL}seasonal.parquet`);
    // the rows of cell 158 for the scenario on the map (ssp245: 0.6 + month / 1000)
    expect(line.points.map((p) => p.value)).toEqual(
      Array.from({ length: 12 }, (_, i) => 0.5 + 1 / 10 + (i + 1) / 1000),
    );
    expect(line.subject).toBe("SSP2-4.5 (2050)");
    expect(line.points.filter((p) => p.current).map((p) => p.label)).toEqual(["Mar"]);
  });

  it("SIBLINGS: without a table the bands of the click's own file answer; other files are read once each", async () => {
    await open("?c=sdm_demo&i=present_m03");
    await click();
    await settle(() => expect(lens.profiles.every((p) => !p.loading)).toBe(true));
    const [, bars, rose] = lens.profiles;
    // the rose runs over the 12 months of the present file: one all-band read at the click
    expect(rose.points.map((p) => p.value)).toEqual(fileBands("sdm_demo/present.tif"));
    expect(rose.composite).toMatchObject({ label: "Mean", derived: true });
    // the bars run over the 3 scenarios at March: the click's own file, plus one read per other file
    expect(bars.points.map((p) => [p.key, p.value, p.current])).toEqual([
      ["present", 0.03, true],
      ["ssp245", 0.06, false],
      ["ssp585", 0.09, false],
    ]);
    const read = pointValues.mock.calls.map((c) => c[0].cogUrl).sort();
    expect(read).toEqual([
      `${DEMO_URL}cogs/suitability_present.tif`,
      `${DEMO_URL}cogs/suitability_ssp245.tif`,
      `${DEMO_URL}cogs/suitability_ssp585.tif`,
    ]);
  });

  it("FALLBACK: an unreadable table hands the line to the sibling Items", async () => {
    await open("?c=sdm_demo&i=present_m03", null);
    await click();
    await settle(() => expect(lens.profiles[0]?.loading).toBe(false));
    expect(readTable).toHaveBeenCalledTimes(1);
    expect(lens.profiles[0].points.map((p) => p.value)).toEqual(fileBands("sdm_demo/present.tif"));
  });

  it("a click outside the reference grid has no cell: the siblings answer and the table is not asked", async () => {
    await open("?c=sdm_demo&i=present_m03");
    await click([-60, 42.4]);
    await settle(() => expect(lens.profiles[0]?.loading).toBe(false));
    expect(readTable).not.toHaveBeenCalled();
    expect(lens.profiles[0].points.map((p) => p.value)).toEqual(fileBands("sdm_demo/present.tif"));
  });
});

describe("the paired uncertainty surface (sdm: roles, unc=)", () => {
  it("the Item offers its standard deviation; the prediction is on the map by default", async () => {
    await open("?c=sdm_demo&i=present_m03");
    expect(lens.uncertainty.options.map((o) => [o.key, o.label])).toEqual([["uncertainty", "SD"]]);
    expect(lens.uncertainty.selected).toBeNull();
    expect(lens.item!.properties["sdm:response_type"]).toBe("probability");
    expect(lens.item!.assets!.data).toBeDefined();
  });

  it("setUncertainty puts the paired file on the map and in the URL; null puts the prediction back", async () => {
    await open("?c=sdm_demo&i=present_m03");
    lens.setUncertainty("uncertainty");
    flushSync();
    expect(selStore.sel.unc).toBe("uncertainty");
    expect(lens.uncertainty.selected).toBe("uncertainty");
    expect(Object.keys(lens.item!.assets!).sort()).toEqual(["uncertainty", "uncertainty_3857"]);
    expect(lens.item!.properties["sdm:response_type"]).toBe("uncertainty");
    expect(lens.profileRange).toBeNull();
    lens.setUncertainty(null);
    flushSync();
    expect(selStore.sel.unc).toBeUndefined();
    expect(lens.item!.assets!.data).toBeDefined();
  });

  it("an asset key the Item does not offer is ignored, from the setter and from the URL", async () => {
    await open("?c=sdm_demo&i=present_m03&unc=data");
    expect(lens.uncertainty.selected).toBeNull();
    expect(lens.item!.assets!.data).toBeDefined();
    lens.setUncertainty("nope");
    flushSync();
    expect(selStore.sel.unc).toBeUndefined();
  });

  it("with the uncertainty on the map the click is re-read from its file and the table is not used", async () => {
    await open("?c=sdm_demo&i=present_m03&unc=uncertainty");
    expect(lens.uncertainty.selected).toBe("uncertainty");
    await click();
    await settle(() =>
      expect(lens.profiles.length > 0 && lens.profiles.every((p) => !p.loading)).toBe(true),
    );
    expect(readTable).not.toHaveBeenCalled();
    expect(lens.profiles[0].points.map((p) => p.value)).toEqual(fileBands("x_sd.tif"));
    expect(pointValues.mock.calls.every((c) => c[0].cogUrl!.endsWith("_sd.tif"))).toBe(true);
  });

  it("changing collection drops unc", async () => {
    await open("?c=sdm_demo&i=present_m03&unc=uncertainty");
    lens.selectCollection("aquamaps_eov");
    await settle(() => expect(lens.entry?.id).toBe("aquamaps_eov"));
    expect(selStore.sel.unc).toBeUndefined();
  });
});

describe("the limiting areas on the map (sdm:areas, lim=)", () => {
  const areaLayerIds = () =>
    (lens.mapInputs.overlays?.layers ?? [])
      .map((l) => l.layer.id)
      .filter((id) => id.startsWith("area-"));

  it("none is drawn by default: the map carries no area layer", async () => {
    await open("?c=sdm_demo&i=present_m03");
    await settle(() => expect(lens.item?.id).toBe("present_m03"));
    expect(lens.areasShown).toEqual([]);
    expect(lens.mapInputs.overlays).toBeNull();
  });

  it("toggleArea puts the area's outline on the map and its asset key in the URL; off takes both away", async () => {
    await open("?c=sdm_demo&i=present_m03");
    // the rules arrive with a lazy chunk: the toggle answers once it has
    await settle(() => {
      lens.toggleArea("area_domain", true);
      expect(selStore.sel.lim).toEqual(["area_domain"]);
    });
    await settle(() => expect(lens.areasShown).toEqual(["area_domain"]));
    expect(areaLayerIds()).toEqual(["area-area_domain-casing", "area-area_domain-line"]);
    expect(lens.mapInputs.overlays!.sources["area-src-area_domain"]).toEqual({
      type: "vector",
      url: `pmtiles://${DEMO_URL}areas/domain.pmtiles`,
    });
    lens.toggleArea("area_domain", false);
    flushSync();
    expect(selStore.sel.lim).toBeUndefined();
    expect(lens.areasShown).toEqual([]);
    expect(lens.mapInputs.overlays).toBeNull();
  });

  it("lim= in the URL draws the area on load; a key the Item cannot draw is ignored", async () => {
    await open("?c=sdm_demo&i=present_m03&lim=nope,area_domain");
    await settle(() => expect(lens.areasShown).toEqual(["area_domain"]));
    expect(areaLayerIds()).toEqual(["area-area_domain-casing", "area-area_domain-line"]);
    lens.toggleArea("nope", true);
    flushSync();
    expect(selStore.sel.lim).toEqual(["area_domain"]);
  });

  it("the outline stays while the uncertainty surface is on the map", async () => {
    await open("?c=sdm_demo&i=present_m03&lim=area_domain&unc=uncertainty");
    await settle(() => expect(lens.areasShown).toEqual(["area_domain"]));
    expect(lens.uncertainty.selected).toBe("uncertainty");
    expect(areaLayerIds()).toHaveLength(2);
  });

  it("changing collection drops lim", async () => {
    await open("?c=sdm_demo&i=present_m03&lim=area_domain");
    await settle(() => expect(lens.areasShown).toEqual(["area_domain"]));
    lens.selectCollection("aquamaps_eov");
    await settle(() => expect(lens.entry?.id).toBe("aquamaps_eov"));
    expect(selStore.sel.lim).toBeUndefined();
    expect(lens.areasShown).toEqual([]);
  });
});

// REGRESSION (the additive rule): published catalogs declare stac-sdm 1.0.0 and none of the new fields
describe("a collection without the 1.1 fields reads exactly as before", () => {
  it("no limiting area, and lim= in its URL draws nothing", async () => {
    await open("?c=aquamaps_eov&i=fish_risk&lim=cog");
    expect(lens.areasShown).toEqual([]);
    expect(lens.mapInputs.overlays).toBeNull();
    lens.toggleArea("cog", true);
    flushSync();
    expect(lens.areasShown).toEqual([]);
  });

  it("no uncertainty option, and unc= in its URL does nothing", async () => {
    await open("?c=aquamaps_eov&i=fish_risk&unc=cog");
    expect(lens.uncertainty).toEqual({ options: [], selected: null });
    expect(lens.item!.id).toBe("fish_risk");
    expect(lens.item!.assets!.cog.roles).toContain("data");
  });

  it("its atlas:flower is the one profile, fed what the flower was always fed", async () => {
    await open("?c=aquamaps_eov&i=fish_risk");
    expect(await click()).toBe(80);
    await settle(() => expect(lens.point?.flower).toBeTruthy());
    await settle(() => expect(lens.profiles).toHaveLength(1));
    const [view] = lens.profiles;
    expect(view.spec).toEqual({
      dimension: "eov",
      layout: "flower",
      composite: "all",
      alias: true,
    });
    const old = lens.point!.flower!;
    const now = flowerInputsOf(view);
    expect(now.components).toEqual(old.components);
    expect(now.center).toBe(old.center);
    expect(now.compositeLabel).toBe(old.compositeLabel);
    expect(view.subject).toBe(old.subject);
    expect(readTable).not.toHaveBeenCalled();
    // one all-band read answers the whole flower, as before
    expect(pointValues).toHaveBeenCalledTimes(1);
  });
});

// Predictor inspection (src/lib/sdm/predictorRead.ts): which band of which file answers a predictor at a clicked
// pixel, and where that value stands on the predictor's response curve. Static and monthly or seasonal
// climatologies are read; everything else keeps its curve and says why it is not marked.
import { describe, expect, it } from "vitest";
import type { ResponseCurve } from "../../../src/lib/sdm/bundle";
import { predictorsOf, type Predictor } from "../../../src/lib/sdm/diagnostics";
import {
  SEASON_ORDER,
  markerOnCurve,
  predictorReadOf,
  predictorValue,
} from "../../../src/lib/sdm/predictorRead";
import type { StacAsset, StacCollection, StacItem } from "../../../src/lib/catalog/types";
import { DEMO_BASE, demoCollection, demoItem } from "./demo";

const COG = "image/tiff; application=geotiff; profile=cloud-optimized";
const collection = demoCollection();
const byName = (name: string): Predictor =>
  predictorsOf(null, collection).find((p) => p.name === name)!;

function itemWith(
  properties: Record<string, unknown>,
  assets: Record<string, StacAsset> = {},
): StacItem {
  return {
    type: "Feature",
    id: "x",
    properties: { datetime: null, ...properties },
    assets,
    links: [],
    "atlas:url": "https://data.test/c/items/x.json",
  } as unknown as StacItem;
}
const bands = (n: number) => Array.from({ length: n }, () => ({ data_type: "float32" }));
const clim = (n: number | null): StacCollection =>
  ({
    "atlas:url": "https://data.test/c/collection.json",
    assets: {
      sst: {
        href: "./sst.tif",
        type: COG,
        roles: ["predictor"],
        ...(n ? { "raster:bands": bands(n) } : {}),
      },
    },
  }) as unknown as StacCollection;
const SST: Predictor = { name: "sst", title: "SST", temporal: "climatology", asset: "sst" };

describe("predictorReadOf: the demo collection's four predictors", () => {
  const july = demoItem("present_m07");

  it("a static predictor reads band 1 of its COG asset, resolved against the collection", () => {
    expect(predictorReadOf(byName("depth"), july, collection)).toEqual({
      kind: "read",
      url: `${DEMO_BASE}cogs/depth.tif`,
      band: 1,
      step: { by: "single" },
    });
  });

  it("a monthly climatology reads the band of the Item's sdm:month", () => {
    expect(predictorReadOf(byName("sst"), july, collection)).toEqual({
      kind: "read",
      url: `${DEMO_BASE}cogs/sst_clim.tif`,
      band: 7,
      step: { by: "month", month: 7 },
    });
    expect(predictorReadOf(byName("sst"), demoItem("ssp585_m12"), collection)).toMatchObject({
      band: 12,
    });
  });

  it("a dynamic predictor is not read, and says so", () => {
    const r = predictorReadOf(byName("salinity"), july, collection);
    expect(r.kind).toBe("none");
    expect(r.kind === "none" && r.reason).toContain("changes through time");
  });

  it("a predictor with no surface is not read, and says so", () => {
    expect(predictorReadOf(byName("substrate"), july, collection)).toEqual({
      kind: "none",
      reason: "No surface is linked for it.",
    });
  });
});

describe("predictorReadOf: one rule per branch", () => {
  it("the Item's own asset wins over the collection's of the same key", () => {
    const item = itemWith({}, { sst: { href: "./own.tif", type: COG } });
    const r = predictorReadOf({ name: "sst", title: "SST", asset: "sst" }, item, clim(1));
    expect(r).toMatchObject({ kind: "read", url: "https://data.test/c/items/own.tif", band: 1 });
  });

  it("an asset that is not a cloud-optimized GeoTIFF, or is missing, is not read", () => {
    const zarr = {
      ...clim(1),
      assets: { sst: { href: "./sst.zarr", type: "application/vnd+zarr" } },
    };
    const a = predictorReadOf(SST, itemWith({ "sdm:month": 1 }), zarr as unknown as StacCollection);
    expect(a.kind === "none" && a.reason).toContain("not a cloud-optimized GeoTIFF");
    const b = predictorReadOf({ ...SST, asset: "nope" }, itemWith({}), clim(12));
    expect(b.kind === "none" && b.reason).toContain('"nope"');
  });

  it("an href to a GeoTIFF is read; an href to a STAC document is not", () => {
    const p: Predictor = {
      name: "depth",
      title: "Depth",
      temporal: "static",
      href: "../grids/depth.tif",
    };
    expect(predictorReadOf(p, itemWith({}), null)).toEqual({
      kind: "read",
      url: "https://data.test/c/grids/depth.tif",
      band: 1,
      step: { by: "single" },
    });
    const doc = predictorReadOf(
      { ...p, href: "https://x.test/items/depth.json" },
      itemWith({}),
      null,
    );
    expect(doc.kind === "none" && doc.reason).toContain("STAC document");
  });

  it("a data-cube variable is not read", () => {
    const r = predictorReadOf(
      { ...SST, variable: "thetao" },
      itemWith({ "sdm:month": 1 }),
      clim(12),
    );
    expect(r.kind === "none" && r.reason).toContain("data-cube variable");
  });

  it("a seasonal climatology reads the season's band, in calendar order", () => {
    expect([...SEASON_ORDER]).toEqual(["winter", "spring", "summer", "fall"]);
    const r = predictorReadOf(SST, itemWith({ "sdm:season": "summer" }), clim(4));
    expect(r).toMatchObject({ kind: "read", band: 3, step: { by: "season", season: "summer" } });
  });

  it("the step may be on the Item's data asset instead of its properties", () => {
    const item = itemWith(
      {},
      { data: { href: "./d.tif", type: COG, roles: ["data"], "sdm:month": 4 } },
    );
    expect(predictorReadOf(SST, item, clim(12))).toMatchObject({
      band: 4,
      step: { by: "month", month: 4 },
    });
  });

  it("a climatology of one layer is read as it is", () => {
    expect(predictorReadOf(SST, itemWith({ "sdm:month": 9 }), clim(1))).toMatchObject({
      band: 1,
      step: { by: "single" },
    });
    expect(predictorReadOf(SST, itemWith({}), clim(1))).toMatchObject({ band: 1 });
  });

  it("a climatology whose layers do not match the Item's step is not read", () => {
    const four = predictorReadOf(SST, itemWith({ "sdm:month": 9 }), clim(4));
    expect(four.kind === "none" && four.reason).toContain("one per month");
    const twelve = predictorReadOf(SST, itemWith({ "sdm:season": "fall" }), clim(12));
    expect(twelve.kind === "none" && twelve.reason).toContain("one per season");
    const annual = predictorReadOf(SST, itemWith({}), clim(12));
    expect(annual.kind === "none" && annual.reason).toContain("which month or season");
  });

  it("a monthly climatology that does not declare its bands is trusted to have twelve", () => {
    expect(predictorReadOf(SST, itemWith({ "sdm:month": 9 }), clim(null))).toMatchObject({
      band: 9,
    });
  });
});

describe("predictorValue: the planned band of an all-band point read", () => {
  const read = { kind: "read", url: "u", band: 3, step: { by: "single" } } as const;
  it("the band's value; null for nodata, a short answer or no read", () => {
    expect(predictorValue(read, [1, 2, 3.5])).toBe(3.5);
    expect(predictorValue(read, [1, 2, null])).toBeNull();
    expect(predictorValue(read, [1, 2, NaN])).toBeNull();
    expect(predictorValue(read, [1])).toBeNull();
    expect(predictorValue(read, null)).toBeNull();
  });
});

describe("markerOnCurve: where a pixel's value stands on the response curve", () => {
  const curve: ResponseCurve = {
    predictor: "depth",
    categorical: false,
    x: [0, 100, 200, 300],
    y: [0.2, 0.8, 0.4, null],
  };

  it("between two points the response is interpolated linearly", () => {
    expect(markerOnCurve(curve, 50)).toEqual({ x: 50, y: 0.5, position: "inside" });
    const m = markerOnCurve(curve, 175)!;
    expect(m.x).toBe(175);
    expect(m.y).toBeCloseTo(0.5, 12);
  });

  it("exactly on a point it is that point's response", () => {
    expect(markerOnCurve(curve, 100)).toEqual({ x: 100, y: 0.8, position: "inside" });
    expect(markerOnCurve(curve, 0)).toEqual({ x: 0, y: 0.2, position: "inside" });
  });

  it("next to a point without an estimate there is a marker but no response", () => {
    expect(markerOnCurve(curve, 250)).toEqual({ x: 250, y: null, position: "inside" });
    expect(markerOnCurve(curve, 300)).toEqual({ x: 300, y: null, position: "inside" });
  });

  // the model has never seen such a value: the marker is held at the end of the curve and no response is read
  it("OUTSIDE THE CURVE: held at the nearer end, never extrapolated", () => {
    expect(markerOnCurve(curve, -5)).toEqual({ x: 0, y: null, position: "below" });
    expect(markerOnCurve(curve, 900)).toEqual({ x: 300, y: null, position: "above" });
  });

  it("no value, no marker", () => {
    expect(markerOnCurve(curve, null)).toBeNull();
    expect(markerOnCurve(curve, NaN)).toBeNull();
  });

  it("a categorical curve marks the category whose label is the value", () => {
    const cat: ResponseCurve = {
      predictor: "zone",
      categorical: true,
      x: ["1", "2", "5"],
      y: [0.1, 0.6, 0.3],
    };
    expect(markerOnCurve(cat, 5)).toEqual({ x: 2, y: 0.3, position: "inside" });
    expect(markerOnCurve(cat, 3)).toBeNull();
  });

  it("two distant points: a value 40% of the way gives 40% of the way between their responses", () => {
    const m = markerOnCurve(
      { predictor: "depth", categorical: false, x: [150, 200], y: [0.96, 0.6] },
      170,
    )!;
    expect(m.y).toBeCloseTo(0.816, 12);
  });
});

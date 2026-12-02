// Uncertainty pairing from `sdm:` (src/lib/sdm/uncertainty.ts), the stac-sdm 1.1 rule: an uncertainty asset
// describes a prediction of the SAME Item; `sdm:of` names it; else the Item's sole `data` asset; else the data
// asset with the same `sdm:month` / `sdm:season`. An Item with no `uncertainty` asset (every 1.0.0 Item) has no
// option and is left exactly as it is.
import { describe, expect, it } from "vitest";
import { rasterAssetOf } from "../../../src/lib/catalog/assets";
import { bandValueOf } from "../../../src/lib/catalog/flower";
import type { StacAsset, StacItem } from "../../../src/lib/catalog/types";
import {
  dataAssetKeys,
  pairedDataKey,
  primaryDataKey,
  uncertaintyOptionsOf,
  uncertaintyViewItem,
} from "../../../src/lib/sdm/uncertainty";
import { DEMO_BASE, demoItem } from "./demo";

const COG = "image/tiff; application=geotiff; profile=cloud-optimized";
const item = (
  assets: Record<string, StacAsset>,
  properties: Record<string, unknown> = {},
): StacItem =>
  ({
    type: "Feature",
    id: "x",
    properties: { datetime: null, title: "Density", ...properties },
    assets,
    links: [],
    "atlas:url": "https://data.test/c/items/x.json",
  }) as unknown as StacItem;
const data = (extra: Partial<StacAsset> = {}): StacAsset => ({
  href: "./d.tif",
  type: COG,
  roles: ["data"],
  ...extra,
});
const unc = (extra: Partial<StacAsset> = {}): StacAsset => ({
  href: "./u.tif",
  type: COG,
  roles: ["uncertainty"],
  ...extra,
});

describe("pairedDataKey: which prediction an uncertainty asset is of", () => {
  it("sdm:of names it", () => {
    const it0 = item({ a: data(), b: data({ href: "./b.tif" }), u: unc({ "sdm:of": "b" }) });
    expect(pairedDataKey(it0, it0.assets!.u)).toBe("b");
  });

  it("sdm:of naming a missing or non-data asset pairs with nothing (never a guess)", () => {
    const it0 = item({
      a: data(),
      u: unc({ "sdm:of": "zzz" }),
      t: { href: "./t.png", roles: ["thumbnail"] },
    });
    expect(pairedDataKey(it0, it0.assets!.u)).toBeNull();
    expect(pairedDataKey(it0, unc({ "sdm:of": "t" }))).toBeNull();
  });

  it("without sdm:of it is the sole data asset (a web-mercator copy is not a second one)", () => {
    const it0 = item({ a: data(), a_3857: data({ roles: ["data", "visual"] }), u: unc() });
    expect(dataAssetKeys(it0)).toEqual(["a"]);
    expect(pairedDataKey(it0, it0.assets!.u)).toBe("a");
  });

  it("with several data assets it is the one of the same month, else of the same season", () => {
    const it0 = item({
      jan: data({ "sdm:month": 1 }),
      feb: data({ "sdm:month": 2 }),
      win: data({ "sdm:season": "winter" }),
      u: unc({ "sdm:month": 2 }),
      s: unc({ "sdm:season": "winter" }),
    });
    expect(pairedDataKey(it0, it0.assets!.u)).toBe("feb");
    expect(pairedDataKey(it0, it0.assets!.s)).toBe("win");
  });

  it("several data assets and nothing to match on: unpaired", () => {
    const it0 = item({ a: data(), b: data(), u: unc() });
    expect(pairedDataKey(it0, it0.assets!.u)).toBeNull();
  });
});

describe("uncertaintyOptionsOf: what the toggle offers", () => {
  it("ADDITIVE: an Item without an uncertainty asset has none", () => {
    expect(
      uncertaintyOptionsOf(item({ a: data(), a_3857: data({ roles: ["data", "visual"] }) })),
    ).toEqual([]);
    expect(uncertaintyOptionsOf(item({}))).toEqual([]);
    expect(uncertaintyOptionsOf(null)).toEqual([]);
  });

  it("FIXTURE: the demo Item offers its standard deviation, with its web-mercator copy", () => {
    expect(uncertaintyOptionsOf(demoItem("present_m01"))).toEqual([
      {
        key: "uncertainty",
        type: "sd",
        label: "SD",
        title: expect.any(String),
        of: "data",
        visualKey: "uncertainty_3857",
      },
    ]);
  });

  it("one option per uncertainty type, labelled from the closed vocabulary", () => {
    const it0 = item({
      a: data(),
      lo: unc({ "sdm:uncertainty_type": "ci_lower" }),
      hi: unc({ "sdm:uncertainty_type": "ci_upper" }),
      cv: unc({ "sdm:uncertainty_type": "cv" }),
    });
    expect(uncertaintyOptionsOf(it0).map((o) => [o.key, o.label, o.title])).toEqual([
      ["lo", "CI lower", "Lower bound of the interval"],
      ["hi", "CI upper", "Upper bound of the interval"],
      ["cv", "CV", "Coefficient of variation"],
    ]);
  });

  it("an untyped one is labelled by its title, else 'Uncertainty'", () => {
    const it0 = item({
      a: data(),
      u: unc({ title: "Bootstrap spread" }),
      v: unc({ "sdm:of": "a" }),
    });
    expect(uncertaintyOptionsOf(it0).map((o) => o.label)).toEqual([
      "Bootstrap spread",
      "Uncertainty",
    ]);
  });

  it("an asset paired with ANOTHER data asset than the one on the map is not offered", () => {
    const it0 = item({ a: data(), b: data({ href: "./b.tif" }), u: unc({ "sdm:of": "b" }) });
    expect(primaryDataKey(it0)).toBe("a");
    expect(uncertaintyOptionsOf(it0)).toEqual([]);
  });
});

describe("uncertaintyViewItem: the Item with the uncertainty surface as its data", () => {
  const src = demoItem("present_m03");
  const [option] = uncertaintyOptionsOf(src);
  const view = uncertaintyViewItem(src, option);

  it("the generic raster path then draws the uncertainty file, band and colormap", () => {
    expect(Object.keys(view.assets!).sort()).toEqual(["uncertainty", "uncertainty_3857"]);
    expect(view.assets!.uncertainty.roles).toEqual(["data"]);
    expect(view.assets!.uncertainty_3857.roles).toEqual(["data", "visual"]);
    const cog = rasterAssetOf(view)!;
    expect(cog.url).toBe(`${DEMO_BASE}cogs/suitability_present_sd.tif`);
    expect(rasterAssetOf(src)!.url).toBe(`${DEMO_BASE}cogs/suitability_present.tif`);
  });

  it("the prediction's declared range is dropped; the legend spans the uncertainty band's own statistics", () => {
    const st = (
      src.assets!.uncertainty["raster:bands"] as {
        statistics?: { minimum: number; maximum: number };
      }[]
    )[2].statistics!;
    expect(st.maximum).toBeLessThan(1);
    expect(view.properties["sdm:value_range"]).toBeUndefined();
    expect(view.assets!.uncertainty["atlas:rescale"]).toEqual([st.minimum, st.maximum]);
    expect(view.assets!.uncertainty_3857["atlas:rescale"]).toEqual([st.minimum, st.maximum]);
    expect(rasterAssetOf(view)!.rescale).toEqual([st.minimum, st.maximum]);
  });

  // REGRESSION: the statistics were first written to the Item's `atlas:value_range`, which the point reader
  // takes as "outside this is no data" (flower.ts `bandValueOf`): the pixel holding the band's extreme, rounded
  // differently in the statistics, read as no data
  it("the statistics are never the Item's atlas:value_range (a value at the band's extreme is still a value)", () => {
    expect(view.properties["atlas:value_range"]).toBeUndefined();
    const st = (
      src.assets!.uncertainty["raster:bands"] as { statistics?: { maximum: number } }[]
    )[2].statistics!;
    const values = Array.from({ length: 12 }, () => st.maximum * 1.0001);
    expect(bandValueOf(view, { values })).toBe(st.maximum * 1.0001);
  });

  it("an asset that states its own atlas:rescale keeps it", () => {
    const it0 = item({
      a: data(),
      u: unc({
        "atlas:rescale": [0, 5],
        "raster:bands": [{ statistics: { minimum: 1, maximum: 2 } }],
      }),
    });
    const v = uncertaintyViewItem(it0, uncertaintyOptionsOf(it0)[0]);
    expect(v.assets!.u["atlas:rescale"]).toEqual([0, 5]);
  });

  it("it says what it is: response type uncertainty, the title suffixed", () => {
    expect(view.properties["sdm:response_type"]).toBe("uncertainty");
    expect(view.properties.title).toBe(`${src.properties.title} (${option.title.toLowerCase()})`);
  });

  it("the source Item is not touched", () => {
    expect(src.assets!.uncertainty.roles).toEqual(["uncertainty"]);
    expect(src.properties["sdm:value_range"]).toEqual([0, 1]);
    expect(Object.keys(src.assets!)).toContain("data");
  });

  it("without band statistics no range is stated; a coefficient of variation is unitless", () => {
    const it0 = item(
      {
        a: data(),
        u: unc({ "sdm:uncertainty_type": "cv" }),
        keep: { href: "./t.png", roles: ["thumbnail"] },
      },
      { "atlas:value_range": [0, 50], "sdm:value_unit": "individuals/km2" },
    );
    const v = uncertaintyViewItem(it0, uncertaintyOptionsOf(it0)[0]);
    expect(v.properties["atlas:value_range"]).toBeUndefined();
    expect(v.assets!.u["atlas:rescale"]).toBeUndefined();
    expect(v.properties["sdm:value_unit"]).toBe("unitless");
    expect(Object.keys(v.assets!).sort()).toEqual(["keep", "u"]);
  });
});

// the Atlas layer's palette (0.23.0, `apal=`, src/lib/map/atlasPalette.ts): chosen in its legend's `<om-ramp>` (one chooser in
// every app), drawn by the hexagons of a values collection and by an H3 release in any of the package's palettes, by titiler in
// its four; the link carries it, `pal` stays the Scores lens's
import { beforeAll, describe, expect, it } from "vitest";
import { rampHex } from "@oceanmetrics/map";
import { loadCatalog, loadItems, type CollectionEntry } from "../../../src/lib/catalog/load";
import type { StacItem } from "../../../src/lib/catalog/types";
import { collectionMapInputs } from "../../../src/lens/collection/mapInputs";
import { legendStops, rampOn } from "../../../src/lens/collection/h3/paint";
import { TITILER_PALETTES, chosenPalette, layerPalette } from "../../../src/lib/map/atlasPalette";
import { nearestPalette } from "../../../src/lib/map/nearestPalette";
import { formatSel, parseSel } from "../../../src/lib/state/codec";
import { DEFAULT_SEL, PALETTES } from "../../../src/lib/state/types";
import style from "../../fixtures/catalog/biotrack_indicators/styles/default.json";
import { FIXTURE_BASE, fakeFetch } from "../../catalog/support";

let entry: CollectionEntry;
let items: StacItem[];
beforeAll(async () => {
  const o = { base: FIXTURE_BASE, fetchImpl: fakeFetch().fetch, cache: new Map() };
  const cat = await loadCatalog(o);
  if (!cat.ok) throw new Error("fixture");
  entry = cat.value.entries.find((e) => e.id === "biotrack_indicators")!;
  const res = await loadItems(entry, o);
  if (!res.ok) throw new Error("fixture");
  items = res.value.items;
});
const richness = () => items.find((i) => i.id === "all_summer_richness")!;

describe("the rules (atlasPalette.ts)", () => {
  it("titiler's palettes are the app's four (PALETTES), in order", () => {
    expect(TITILER_PALETTES).toEqual(PALETTES);
  });
  it("the browser draws any palette chosen; titiler only its four; none is the layer's own", () => {
    expect(chosenPalette("browser", "thermal_r")).toBe("thermal_r");
    expect(chosenPalette("titiler", "viridis")).toBe("viridis");
    expect(chosenPalette("titiler", "thermal")).toBeNull();
    expect(chosenPalette("browser", undefined)).toBeNull();
  });
  it("the chooser: the palette drawn ('' = the layer's own), the layer's own, the choices, Reversed off for titiler", () => {
    expect(layerPalette("browser", "magma", "viridis")).toEqual({
      palette: "magma",
      defaultPalette: "viridis",
      palettes: null,
      noReverse: false,
    });
    expect(layerPalette("titiler", "thermal", "spectral_r")).toEqual({
      palette: "",
      defaultPalette: "spectral_r",
      palettes: TITILER_PALETTES,
      noReverse: true,
    });
  });
  it("a style's own colours are named by the nearest palette, reversed ones too", () => {
    expect(nearestPalette(rampHex("thermal"))).toBe("thermal");
    expect(nearestPalette(rampHex("viridis_r"))).toBe("viridis_r");
    expect(nearestPalette(["#5e4fa2", "#ffffbf", "#9e0142"])).toBe("spectral_r");
    expect(nearestPalette(["#zzz"])).toBe("viridis");
  });
});

describe("the hexagons of a values collection", () => {
  it("draw the style's own colours until a palette is chosen; the legend gets them to name (nearestPalette)", () => {
    const out = collectionMapInputs({ entry, item: richness(), style, values: null, marker: null });
    expect(out.hex?.colors).toEqual(["#112233", "#445566", "#778899"]);
    expect(out.legend?.palette).toEqual({
      palette: "",
      defaultPalette: "",
      palettes: null,
      noReverse: false,
      ownColors: ["#112233", "#445566", "#778899"],
    });
  });
  it("a palette chosen colours the hexagons and the legend alike", () => {
    const out = collectionMapInputs({
      entry,
      item: richness(),
      style,
      values: null,
      marker: null,
      palette: "thermal_r",
    });
    expect(out.hex?.colors).toEqual(rampHex("thermal_r"));
    expect(out.legend?.stops.map((s) => s.color)).toEqual(rampHex("thermal_r"));
    expect(out.legend?.palette?.palette).toBe("thermal_r");
  });
});

describe("a raster titiler draws", () => {
  const cogItem = {
    type: "Feature",
    id: "Fis-1",
    properties: { title: "A fish", "atlas:value_range": [1, 100] },
    links: [],
    assets: {
      cog: {
        href: "https://x.test/Fis-1.tif",
        type: "image/tiff; application=geotiff; profile=cloud-optimized",
        roles: ["data"],
      },
    },
  } as unknown as StacItem;
  const cogEntry = () =>
    ({
      ...entry,
      id: "am",
      title: "AquaMaps",
      collection: { type: "Collection", id: "am", links: [] },
    }) as unknown as CollectionEntry;
  const tile = (palette?: string) =>
    collectionMapInputs({
      entry: cogEntry(),
      item: cogItem,
      style: null,
      values: null,
      marker: null,
      palette,
    }).raster?.tiles[0];
  it("asks titiler for the palette chosen when it is one of the four, else the asset's own", () => {
    expect(tile()).toContain("colormap_name=spectral_r");
    expect(tile("magma")).toContain("colormap_name=magma");
    expect(tile("thermal")).toContain("colormap_name=spectral_r");
  });
  it("its chooser offers the four, without Reversed", () => {
    const out = collectionMapInputs({
      entry: cogEntry(),
      item: cogItem,
      style: null,
      values: null,
      marker: null,
      palette: "cividis",
    });
    expect(out.legend?.palette).toEqual({
      palette: "cividis",
      defaultPalette: "spectral_r",
      palettes: TITILER_PALETTES,
      noReverse: true,
    });
  });
});

describe("an H3 release (paint.ts)", () => {
  it("the fill and the legend take the palette chosen; the release's own is viridis", () => {
    const fill = rampOn("es", [0, 1], "magma") as unknown[];
    expect(fill.filter((x) => typeof x === "string" && x.startsWith("#"))[0]).toBe(
      rampHex("magma")[0],
    );
    expect(legendStops([0, 1], "es", "magma")[0].color).toBe(rampHex("magma")[0]);
    expect(legendStops([0, 1], "es")[0].color).toBe(rampHex("viridis")[0]);
  });
});

describe("the link: apal=", () => {
  it("round trips a palette id (the package's parsePal, as lpal); a malformed one is dropped; pal stays the Scores lens's", () => {
    const sel = {
      ...DEFAULT_SEL,
      ...parseSel({ search: "?c=biotrack_indicators&apal=thermal_r", hash: "" }),
    };
    expect(sel.apal).toBe("thermal_r");
    expect(sel.pal).toBe(DEFAULT_SEL.pal);
    expect(formatSel(sel).search).toContain("apal=thermal_r");
    expect(parseSel({ search: "?apal=%3Cb%3E", hash: "" }).apal).toBeUndefined();
    expect(formatSel({ ...DEFAULT_SEL, apal: undefined }).search).not.toContain("apal");
  });
});

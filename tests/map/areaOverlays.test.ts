// The limiting areas of a model on the map (src/lib/map/layers/areaOverlays.ts, `sdm:areas`): the outline of
// each area that is on, as style parts in the role of a collection's own overlays. An outline, never a fill;
// above the Item, below the collection's overlays, the place layers and the selection.
import { validateStyleMin } from "@maplibre/maplibre-gl-style-spec";
import { describe, expect, it } from "vitest";
import type { CollectionOverlaySpec } from "../../src/lib/catalog/overlays";
import { AREA_OUTLINE_COLOR, AREA_OUTLINE_HALO } from "../../src/lib/map/colors";
import {
  AREA_LINE_DASH,
  areaLayerId,
  areaLayersOf,
  areaOverlayStyle,
  areaSourceId,
  mergeOverlayParts,
} from "../../src/lib/map/layers/areaOverlays";
import { collectionOverlayStyle, covLayerId } from "../../src/lib/map/layers/collectionOverlays";
import { composeStyle } from "../../src/lib/map/style";
import type { AreaOverlay } from "../../src/lib/sdm/areas";

const DOMAIN: AreaOverlay = {
  key: "area_domain",
  url: "https://data.test/c/areas/domain.pmtiles",
  sourceLayer: "area",
};
const RANGE: AreaOverlay = {
  key: "area_range",
  url: "https://data.test/c/areas/range.pmtiles",
  sourceLayer: "range",
};
const SIGHTINGS: CollectionOverlaySpec = {
  id: "sightings",
  title: "Sightings",
  asset: "sightings",
  url: "https://data.test/c/sightings.pmtiles",
  sourceLayer: "sightings",
  geometry: "point",
  color: "#c51b7d",
  default: true,
  labelField: null,
  fields: null,
  fieldLabels: {},
  filterField: null,
};

describe("one area", () => {
  it("is an OUTLINE alone: a dashed dark line over a white casing, no fill to tint the values", () => {
    const layers = areaLayersOf(DOMAIN);
    expect(layers.map((l) => [l.id, l.type])).toEqual([
      ["area-area_domain-casing", "line"],
      ["area-area_domain-line", "line"],
    ]);
    expect(layers.every((l) => l.type === "line")).toBe(true);
    const [casing, line] = layers as { paint: Record<string, unknown> }[];
    expect(casing.paint["line-color"]).toBe(AREA_OUTLINE_HALO);
    expect(line.paint["line-color"]).toBe(AREA_OUTLINE_COLOR);
    expect(line.paint["line-dasharray"]).toEqual(AREA_LINE_DASH);
    expect(casing.paint["line-width"]).toBeGreaterThan(line.paint["line-width"] as number);
    for (const l of layers as unknown as { source: string; "source-layer": string }[]) {
      expect(l.source).toBe(areaSourceId("area_domain"));
      expect(l["source-layer"]).toBe("area");
    }
  });
});

describe("the areas that are on", () => {
  it("none on is no style part at all", () => {
    expect(areaOverlayStyle([DOMAIN, RANGE], [])).toBeNull();
    expect(areaOverlayStyle([], ["area_domain"])).toBeNull();
    expect(areaOverlayStyle([DOMAIN], ["something_else"])).toBeNull();
  });

  it("one PMTiles source per area that is on, and its two layers in the overlay role", () => {
    const parts = areaOverlayStyle([DOMAIN, RANGE], ["area_range"])!;
    expect(parts.sources).toEqual({
      "area-src-area_range": {
        type: "vector",
        url: "pmtiles://https://data.test/c/areas/range.pmtiles",
      },
    });
    expect(parts.layers.map((l) => [l.role, l.layer.id])).toEqual([
      ["collection-overlay", "area-area_range-casing"],
      ["collection-overlay", "area-area_range-line"],
    ]);
  });

  it("the composed style is valid MapLibre style JSON", () => {
    const style = composeStyle({
      theme: "navy",
      basemap: null,
      collectionOverlays: areaOverlayStyle([DOMAIN, RANGE], ["area_domain", "area_range"]),
    });
    expect(validateStyleMin(style as never)).toEqual([]);
  });
});

describe("draw order", () => {
  const cov = collectionOverlayStyle([SIGHTINGS], ["sightings"]);
  const style = composeStyle({
    theme: "navy",
    basemap: null,
    raster: { id: "collection_raster", tiles: ["https://t.test/{z}/{x}/{y}.png"], opacity: 0.8 },
    collectionOverlays: mergeOverlayParts(areaOverlayStyle([DOMAIN], ["area_domain"]), cov),
    selection: { features: { type: "FeatureCollection", features: [] } },
    highlight: { lngLat: [-68, 42], cell: null },
  });
  const ids = style.layers.map((l) => l.id);
  const at = (id: string) => {
    const i = ids.indexOf(id);
    expect(i, id).toBeGreaterThanOrEqual(0);
    return i;
  };

  it("an area is above the Item, UNDER the collection's own overlays, the selection and the clicked cell", () => {
    expect(at("collection_raster")).toBeLessThan(at(areaLayerId("area_domain", "casing")));
    expect(at(areaLayerId("area_domain", "casing"))).toBeLessThan(
      at(areaLayerId("area_domain", "line")),
    );
    expect(at(areaLayerId("area_domain", "line"))).toBeLessThan(
      at(covLayerId("sightings", "circle")),
    );
    expect(at(areaLayerId("area_domain", "line"))).toBeLessThan(at("selection-fill"));
    expect(at(areaLayerId("area_domain", "line"))).toBeLessThan(at("cell-highlight-ring-halo"));
    expect(Object.keys(style.sources)).toEqual(
      expect.arrayContaining(["area-src-area_domain", "cov-src-sightings"]),
    );
  });

  it("merging with nothing is the other part; nothing with nothing is nothing", () => {
    const areas = areaOverlayStyle([DOMAIN], ["area_domain"]);
    expect(mergeOverlayParts(areas, null)).toBe(areas);
    expect(mergeOverlayParts(null, cov)).toBe(cov);
    expect(mergeOverlayParts(null, null)).toBeNull();
  });
});

// where the data layer goes in the Atlas's one style (0.20.0, src/lib/map/dataLayerPlace.ts and style.ts `dataLayer`):
// under the Atlas's layers by default, over them when asked; place boundaries and labels stay on top either way; the
// opacity is the layer's own paint
import { describe, expect, it } from "vitest";
import { placeDataLayer, withOpacity, type DataLayerRole } from "../../src/lib/map/dataLayerPlace";
import { composeStyle, dataGroupIdsOf } from "../../src/lib/map/style";
import type { LayerSpecification } from "maplibre-gl";

const L = (id: string) => ({ id });
const row = (role: DataLayerRole, id: string) => ({ role, layer: L(id) });
const STACK = [
  row("background", "bg"),
  row("basemap-land", "land"),
  row("basemap-boundaries", "borders"),
  row("data", "atlas-raster"),
  row("basemap-labels", "labels"),
  row("atlas", "places"),
];
const ids = (xs: { id: string }[]) => xs.map((x) => x.id);

describe("placeDataLayer", () => {
  it("under: just above the land, and the boundaries below that point lifted over it", () => {
    expect(ids(placeDataLayer(STACK, { layers: [L("slot")], position: "under" }))).toEqual([
      "bg",
      "land",
      "slot",
      "borders",
      "atlas-raster",
      "labels",
      "places",
    ]);
  });
  it("over: after the Atlas's last data layer, with the boundaries and labels below it lifted over", () => {
    expect(ids(placeDataLayer(STACK, { layers: [L("slot")], position: "over" }))).toEqual([
      "bg",
      "land",
      "atlas-raster",
      "slot",
      "borders",
      "labels",
      "places",
    ]);
  });
  it("over with no Atlas data layer drawn: as under", () => {
    const noData = STACK.filter((r) => r.role !== "data");
    expect(ids(placeDataLayer(noData, { layers: [L("slot")], position: "over" }))).toEqual(
      ids(placeDataLayer(noData, { layers: [L("slot")], position: "under" })),
    );
  });
  it("several layers of the slot keep their own order", () => {
    expect(
      ids(placeDataLayer(STACK, { layers: [L("s1"), L("s2")], position: "over" })).slice(2, 5),
    ).toEqual(["atlas-raster", "s1", "s2"]);
  });
  it("no layers: the order unchanged", () => {
    expect(ids(placeDataLayer(STACK, { layers: [], position: "over" }))).toEqual(
      ids(STACK.map((r) => r.layer)),
    );
  });
});

describe("withOpacity", () => {
  it("the opacity paint of the layer's own type, held to 0..1", () => {
    const fill = {
      id: "f",
      type: "fill",
      source: "s",
      paint: { "fill-color": "#000" },
    } as LayerSpecification;
    expect(withOpacity(fill, 0.4)).toEqual({
      ...fill,
      paint: { "fill-color": "#000", "fill-opacity": 0.4 },
    });
    const raster = { id: "r", type: "raster", source: "s" } as LayerSpecification;
    expect(
      (withOpacity(raster, 1.5) as unknown as { paint: Record<string, number> }).paint[
        "raster-opacity"
      ],
    ).toBe(1);
  });
  it("a type without one is left as it is", () => {
    const sym = { id: "y", type: "symbol", source: "s" } as LayerSpecification;
    expect(withOpacity(sym, 0.4)).toBe(sym);
  });
});

describe("composeStyle with a data layer", () => {
  const raster = { id: "r_lyr", tiles: ["https://t.example/{z}/{x}/{y}.png"], opacity: 1 };
  const frag = (position: "under" | "over", opacity = 0.4) => ({
    sources: {
      "slot:cmems": {
        type: "raster" as const,
        tiles: ["https://w.example/{z}/{x}/{y}"],
        tileSize: 256,
      },
    },
    layers: [
      {
        id: "slot:cmems",
        type: "raster",
        source: "slot:cmems",
        paint: { "raster-opacity": 0.8 },
      } as LayerSpecification,
    ],
    position,
    opacity,
  });
  it("under: below the Atlas's raster; over: above it; its source is in the style and its opacity the fragment's", () => {
    const under = composeStyle({ theme: "navy", basemap: null, raster, dataLayer: frag("under") });
    const order = under.layers.map((l) => l.id);
    expect(order.indexOf("slot:cmems")).toBeLessThan(order.indexOf("r_lyr"));
    expect(under.sources["slot:cmems"]).toBeDefined();
    expect(
      (
        under.layers.find((l) => l.id === "slot:cmems") as unknown as {
          paint: Record<string, number>;
        }
      ).paint["raster-opacity"],
    ).toBe(0.4);
    const over = composeStyle({
      theme: "navy",
      basemap: null,
      raster,
      dataLayer: frag("over"),
    }).layers.map((l) => l.id);
    expect(over.indexOf("slot:cmems")).toBeGreaterThan(over.indexOf("r_lyr"));
  });
  it("dataGroupIdsOf names the Atlas's own data layers (the swipe's left side), never the slot's", () => {
    const s = composeStyle({ theme: "navy", basemap: null, raster, dataLayer: frag("over") });
    expect(dataGroupIdsOf(s)).toContain("r_lyr");
    expect(dataGroupIdsOf(s)).not.toContain("slot:cmems");
  });
  it("no data layer: the style as before", () => {
    const a = composeStyle({ theme: "navy", basemap: null, raster });
    const b = composeStyle({ theme: "navy", basemap: null, raster, dataLayer: null });
    expect(b.layers.map((l) => l.id)).toEqual(a.layers.map((l) => l.id));
  });
});

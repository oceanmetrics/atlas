// The boundaries' style rules (0.11.0, `places/overlayStyle.ts`, `places/overlayLook.ts`) and the specs they paint
// (`places/overlays.ts#overlaySpecs`, `lib/map/layers/overlays.ts`). One test per rule, exact outputs.
import { describe, expect, it } from "vitest";
import { validateStyleMin } from "@maplibre/maplibre-gl-style-spec";
import {
  FILL_OPACITIES,
  RAMP_MAX_PLACES,
  defaultColorAt,
  placeColorPaint,
  resolveStyle,
  stylePaint,
} from "../../src/places/overlayStyle";
import {
  MAX_PLACE_COLORS,
  paletteSwatches,
  placeCapWords,
  rampMiddle,
  rampPlaceColors,
  rampRefusal,
  rampStops,
  styleWords,
  swatchBackground,
} from "../../src/places/overlayLook";
import { overlayLayerOf, overlaySpecs as specsOf } from "../../src/places/overlays";
import * as rules from "../../src/places/overlayStyleRuntime";
import { OVERLAY_FILL_OPACITY, overlayLayers } from "../../src/lib/map/layers/overlays";
import { composeStyle } from "../../src/lib/map/style";
import { boundaryPalette } from "../../src/lib/raster/categorical";
import type { TiledLayer } from "../../src/lib/gazetteer/manifest";

const OKABE = ["#56b4e9", "#009e73", "#cc79a7", "#f0e442", "#d55e00", "#0072b2", "#e69f00"];

const row = (slug: string, over: Partial<TiledLayer> = {}): TiledLayer =>
  ({
    slug,
    title: slug,
    collection: slug,
    pmtiles: `https://s3.test/gazetteer/${slug}/places.pmtiles`,
    source_layer: slug,
    geom_type: "MultiPolygon",
    n: 3,
    paint: {
      fill: { "fill-color": "#e08a1e", "fill-opacity": 0.45 },
      line: { "line-color": "#a85f00", "line-width": 1 },
    },
    attribution: "",
    license: null,
    access: "public",
    ...over,
  }) as unknown as TiledLayer;
const A = overlayLayerOf(row("aa"));
const B = overlayLayerOf(row("bb"));
/** `overlaySpecs` with the style rules, as the app calls it once they are loaded */
const overlaySpecs = (...a: Parameters<typeof specsOf>) =>
  specsOf(a[0], a[1], a[2] ?? {}, a[3] ?? {}, a[4] ?? {}, rules);
const PLACES = [
  { id: "P:3", name: "Charlie" },
  { id: "P:1", name: "alpha" },
  { id: "P:2", name: "Bravo" },
];

describe("the categorical palette and default colours", () => {
  it("the boundaries' palette is Okabe-Ito without black, in this order", () => {
    expect([...boundaryPalette()]).toEqual(OKABE);
    expect(paletteSwatches()[0]).toEqual({ color: "#56b4e9", name: "sky blue" });
    expect(paletteSwatches().map((s) => s.name)).toHaveLength(7);
  });
  it("the first collection drawn keeps its published colours; each after it takes the next palette colour", () => {
    expect(defaultColorAt(0)).toBeNull();
    expect([1, 2, 7, 8].map(defaultColorAt)).toEqual(["#56b4e9", "#009e73", "#e69f00", "#56b4e9"]);
  });
  it("two collections drawn with no style differ: the first published, the second sky blue", () => {
    const [a, b] = overlaySpecs([A, B], ["aa", "bb"]);
    expect([a.fillColor, a.lineColor]).toEqual(["#e08a1e", "#a85f00"]);
    expect([b.fillColor, b.lineColor]).toEqual(["#56b4e9", "#56b4e9"]);
    expect(a).not.toHaveProperty("fillPaint");
    expect(a).not.toHaveProperty("fillOpacity");
  });
  it("without the style rules (not loaded yet; the credits) every collection is in its published colours", () => {
    const [, b] = specsOf([A, B], ["aa", "bb"], {}, { bb: { color: "#000000" } });
    expect([b.fillColor, b.lineColor]).toEqual(["#e08a1e", "#a85f00"]);
  });
  it("an old link with one collection draws exactly as before 0.11.0 (published colours, own width, faint fill)", () => {
    const [a] = overlaySpecs([A], ["aa"]);
    expect(a).toEqual({
      slug: "aa",
      title: "aa",
      pmtiles: A.pmtiles,
      sourceLayer: "aa",
      kind: "polygon",
      fillColor: "#e08a1e",
      lineColor: "#a85f00",
      lineWidth: 1,
      attribution: "",
    });
  });
  it("the default colour follows the draw position (a link's order), not the manifest's", () => {
    const [b, a] = overlaySpecs([A, B], ["bb", "aa"]);
    expect([b.slug, b.lineColor, a.slug, a.lineColor]).toEqual(["bb", "#a85f00", "aa", "#56b4e9"]);
  });
});

describe("ramps", () => {
  it("rampStops: the palette as it is, a data ramp as its 11 stops", () => {
    expect([...rampStops("okabe")]).toEqual(OKABE);
    expect(rampStops("viridis")).toHaveLength(11);
    expect(rampStops("viridis")[0]).toBe("#440154");
    expect(rampStops("viridis")[10]).toBe("#fde725");
  });
  it("rampMiddle: a ramp's middle stop, the palette's first colour", () => {
    expect(rampMiddle("viridis")).toBe("#269089");
    expect(rampMiddle("okabe")).toBe("#56b4e9");
  });
  it("places run along the ramp in A to Z order of their names (case ignored), low to high", () => {
    expect(Object.fromEntries(rampPlaceColors("viridis", PLACES) ?? [])).toEqual({
      "P:1": "#440154",
      "P:2": "#269089",
      "P:3": "#fde725",
    });
  });
  it("the palette is dealt in turn, A to Z, starting again after seven", () => {
    const rows = Array.from({ length: 9 }, (_, i) => ({ id: `I${i}`, name: `n${i}` }));
    const colors = rampPlaceColors("okabe", rows);
    expect(rows.map((r) => colors?.get(r.id))).toEqual([...OKABE, OKABE[0], OKABE[1]]);
  });
  it("one place takes the ramp's middle", () => {
    expect(rampPlaceColors("viridis", [{ id: "x", name: "x" }])?.get("x")).toBe("#269089");
  });
  it("a place's colour depends on every place of the collection, not on the order they come in", () => {
    const a = rampPlaceColors("magma", PLACES);
    const b = rampPlaceColors("magma", [...PLACES].reverse());
    expect(Object.fromEntries(b ?? [])).toEqual(Object.fromEntries(a ?? []));
  });
  it("a place keeps its colour when other places are ticked or unticked (the subset never reaches the ramp)", () => {
    const rows = { aa: { ramp: "viridis", colors: rampPlaceColors("viridis", PLACES)! } };
    const style = { aa: { ramp: "viridis" as const } };
    const all = overlaySpecs([A], ["aa"], {}, style, rows)[0];
    const two = overlaySpecs([A], ["aa"], { aa: { mode: "only", ids: ["P:3"] } }, style, rows)[0];
    expect(two.fillPaint).toEqual(all.fillPaint);
    expect(two.subset).toEqual({ mode: "only", ids: ["P:3"] });
  });
  it(`a collection over ${RAMP_MAX_PLACES} places gets no per-place colours (null)`, () => {
    const rows = Array.from({ length: RAMP_MAX_PLACES + 1 }, (_, i) => ({ id: `${i}`, name: "" }));
    expect(rampPlaceColors("viridis", rows)).toBeNull();
    expect(rampPlaceColors("viridis", rows.slice(1))?.size).toBe(RAMP_MAX_PLACES);
  });
  it("rampRefusal: a reason for a collection over the cap, none at or under it or when n is unknown", () => {
    expect(rampRefusal(13061)).toBe(
      "A ramp gives each place its own entry in the map's paint, at most 1,000; this collection has 13,061 " +
        "places. Use one colour, or colour single places.",
    );
    expect(rampRefusal(RAMP_MAX_PLACES)).toBeNull();
    expect(rampRefusal(null)).toBeNull();
  });
});

describe("resolveStyle", () => {
  it("one colour: fill and outline in it; the width and fill steps", () => {
    const r = resolveStyle(A, 0, { color: "#112233", width: 3, fill: 0 });
    expect(r).toEqual({
      mode: "one",
      ramp: null,
      fill: "#112233",
      line: "#112233",
      widthStep: 3,
      width: 4,
      fillStep: 0,
      fillOpacity: 0,
      places: {},
      isDefault: false,
    });
  });
  it("a ramp: drawn in the collection's one colour until its places are read", () => {
    const r = resolveStyle(A, 2, { ramp: "viridis", width: 2 });
    expect([r.mode, r.ramp, r.fill, r.line, r.width]).toEqual([
      "ramp",
      "viridis",
      "#009e73",
      "#009e73",
      2.5,
    ]);
    const [spec] = overlaySpecs([A], ["aa"], {}, { aa: { ramp: "viridis" } });
    expect([spec.fillColor, spec.fillPaint]).toEqual(["#e08a1e", undefined]);
  });
  it("ramp colours made for another ramp are not used (the style changed while they were made)", () => {
    const stale = { aa: { ramp: "magma", colors: new Map([["P:1", "#000000"]]) } };
    const [spec] = overlaySpecs([A], ["aa"], {}, { aa: { ramp: "viridis" } }, stale);
    expect(spec.fillPaint).toBeUndefined();
  });
  it("the default style is flagged so the control can say there is nothing to reset", () => {
    expect(resolveStyle(A, 0, undefined).isDefault).toBe(true);
    expect(resolveStyle(A, 0, undefined).fillOpacity).toBe(OVERLAY_FILL_OPACITY);
    expect(FILL_OPACITIES).toEqual({ 0: 0, 1: OVERLAY_FILL_OPACITY, 2: 0.35 });
  });
});

describe("the map paint", () => {
  it("no place colour: the plain fallback colour", () => {
    expect(placeColorPaint(null, {}, "#010203")).toBe("#010203");
  });
  it("places in their own colour: a match on place_id, then the fallback", () => {
    expect(placeColorPaint(null, { A: "#ff0000", B: "#00ff00" }, "#010203")).toEqual([
      "match",
      ["get", "place_id"],
      "A",
      "#ff0000",
      "B",
      "#00ff00",
      "#010203",
    ]);
  });
  it("a place's own colour wins over its ramp colour, one entry per id", () => {
    const ramp = new Map([
      ["A", "#111111"],
      ["B", "#222222"],
    ]);
    expect(placeColorPaint(ramp, { B: "#ff0000" }, "#000000")).toEqual([
      "match",
      ["get", "place_id"],
      "A",
      "#111111",
      "B",
      "#ff0000",
      "#000000",
    ]);
  });
  it("stylePaint: the one-colour mode ignores a ramp's colours; the fill and outline keep their own fallbacks", () => {
    const r = resolveStyle(A, 0, { places: { A: "#ff0000" } });
    expect(stylePaint(r, new Map([["B", "#123456"]]))).toEqual({
      fill: ["match", ["get", "place_id"], "A", "#ff0000", "#e08a1e"],
      line: ["match", ["get", "place_id"], "A", "#ff0000", "#a85f00"],
    });
  });
  it("the specs carry the paint, and the composed style validates against the MapLibre spec", () => {
    const specs = overlaySpecs(
      [A, B],
      ["aa", "bb"],
      {},
      {
        aa: { ramp: "okabe", places: { "P:2": "#000000" }, fill: 2 },
        bb: { color: "#abcdef", width: 3 },
      },
      { aa: { ramp: "okabe", colors: rampPlaceColors("okabe", PLACES)! } },
    );
    expect(specs[0].fillPaint).toEqual([
      "match",
      ["get", "place_id"],
      "P:1",
      OKABE[0],
      "P:2",
      "#000000",
      "P:3",
      OKABE[2],
      "#e08a1e",
    ]);
    expect(specs[0].fillOpacity).toBe(0.35);
    expect(specs[1]).toMatchObject({ fillColor: "#abcdef", lineColor: "#abcdef", lineWidth: 4 });
    const layers = overlayLayers(specs[0]);
    expect(layers[0].layer.paint).toMatchObject({
      "fill-color": specs[0].fillPaint,
      "fill-opacity": 0.35,
    });
    expect(layers[1].layer.paint).toMatchObject({ "line-color": specs[0].linePaint });
    const style = composeStyle({
      theme: "paper",
      basemapStyle: { sources: {}, layers: [] },
      placeOverlays: specs,
    });
    expect(validateStyleMin(style as never)).toEqual([]);
  });
  it("a point collection: the width step is its circle's ring", () => {
    const pts = overlayLayerOf(row("pts", { geom_type: "Point" }));
    const [spec] = overlaySpecs([pts], ["pts"], {}, { pts: { width: 2 } });
    expect(overlayLayers(spec)[0].layer.paint).toMatchObject({ "circle-stroke-width": 2.5 });
  });
});

describe("the row's swatch and words", () => {
  it("one colour: the outline colour", () => {
    expect(swatchBackground(resolveStyle(A, 0, { color: "#123456" }))).toBe("#123456");
  });
  it("a data ramp: a smooth gradient of its 11 stops", () => {
    const bg = swatchBackground(resolveStyle(A, 0, { ramp: "viridis" }));
    expect(bg.startsWith("linear-gradient(to right, #440154, ")).toBe(true);
    expect(bg.endsWith(", #fde725)")).toBe(true);
    expect(bg.split("#")).toHaveLength(12);
  });
  it("the palette: hard steps", () => {
    expect(swatchBackground(resolveStyle(A, 0, { ramp: "okabe" }))).toBe(
      "linear-gradient(to right, #56b4e9 0% 14.29%, #009e73 14.29% 28.57%, #cc79a7 28.57% 42.86%, " +
        "#f0e442 42.86% 57.14%, #d55e00 57.14% 71.43%, #0072b2 71.43% 85.71%, #e69f00 85.71% 100%)",
    );
  });
  it("styleWords names the mode and what differs from the default", () => {
    expect(styleWords(resolveStyle(A, 0, undefined))).toBe("one colour");
    expect(
      styleWords(
        resolveStyle(A, 0, { ramp: "cividis", places: { a: "#000000" }, width: 3, fill: 0 }),
      ),
    ).toBe("from Cividis, 1 place in their own colour, thick outline, fill none");
    expect(styleWords(resolveStyle(A, 0, { places: { a: "#000000", b: "#000000" } }))).toBe(
      "one colour, 2 places in their own colour",
    );
  });
  it(`placeCapWords: the count, and at ${MAX_PLACE_COLORS} what happens next`, () => {
    expect(placeCapWords(0)).toBe("Up to 20 places can have their own colour.");
    expect(placeCapWords(3)).toBe("3 of 20 places have their own colour.");
    expect(placeCapWords(20)).toBe(
      "20 of 20 places have their own colour, the most a link holds. Remove one to colour another.",
    );
  });
});

describe("which ramps are still to make (overlayStyleRuntime.rampTargets)", () => {
  it("a drawn collection with a ramp and no colours made for that ramp, not over the cap", async () => {
    const { rampTargets } = await import("../../src/places/overlayStyleRuntime");
    const drawn = [
      { slug: "a", n: 3 },
      { slug: "b", n: 3 },
      { slug: "c", n: RAMP_MAX_PLACES + 1 },
      { slug: "d", n: null },
      { slug: "e", n: 3 },
    ];
    const styles = {
      a: { ramp: "viridis" as const },
      b: { ramp: "magma" as const },
      c: { ramp: "viridis" as const },
      d: { ramp: "okabe" as const },
      e: { color: "#000000" },
    };
    const made = {
      b: { ramp: "magma", colors: new Map() },
      a: { ramp: "cividis", colors: new Map() },
    };
    expect(rampTargets(drawn, styles, made)).toEqual([
      { slug: "a", ramp: "viridis" },
      { slug: "d", ramp: "okabe" },
    ]);
  });
});

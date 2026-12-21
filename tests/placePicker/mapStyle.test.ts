// the map half of the place picker: the picker's source and layers, the hit test and the feature-state changes. One test
// per rule. The rules were the Atlas's own (`src/lib/placePicker/mapStyle.ts` until 0.13.0) and are
// `@oceanmetrics/places-ui/map`'s since 0.14.0, held here to them; `withPicker` (the binding's source and layers folded
// into one composed style) is this app's, `src/places/pickerMap.ts`.
import { validateStyleMin } from "@maplibre/maplibre-gl-style-spec";
import { describe, expect, it } from "vitest";
import {
  PICKER_CIRCLE_ID,
  PICKER_FILL_ID,
  PICKER_FILL_OPACITY,
  PICKER_LINE_ID,
  PICKER_LINE_WIDTH,
  PICKER_SOURCE_ID,
  pickerHitLayerId,
  pickerLayers,
  pickerSource,
  hitQueries,
  PICKER_HIT_SLACK,
  placeOfFeatures,
  stateChanges,
  type PickerMapSpec,
  type PickerPaint,
  type PickerStyle,
} from "@oceanmetrics/places-ui/map";
import { withPicker } from "../../src/places/pickerMap";

const SPEC: PickerMapSpec = {
  pmtiles: "https://data.example/gazetteer/noaa_sanctuaries/places.pmtiles",
  sourceLayer: "noaa_sanctuaries",
  kind: "polygon",
  attribution: "ONMS credit.",
};
const PAINT: PickerPaint = {
  line: "#a85f00",
  fill: "#e08a1e",
  chosen: "#ff00aa",
  hover: "#001a57",
};
const ON = ["boolean", ["feature-state", "on"], false];
const HOVER = ["boolean", ["feature-state", "hover"], false];

describe("pickerSource", () => {
  it("reads the collection's PMTiles and promotes place_id to the feature id, so a state can be set by id", () => {
    expect(pickerSource({ ...SPEC, attribution: null })).toEqual({
      type: "vector",
      url: "pmtiles://https://data.example/gazetteer/noaa_sanctuaries/places.pmtiles",
      promoteId: { noaa_sanctuaries: "place_id" },
    });
  });

  it("carries the collection's credit (places-ui 0.2.0; the Atlas added it itself before)", () => {
    expect(pickerSource(SPEC)).toMatchObject({ attribution: "ONMS credit." });
  });
});

describe("pickerLayers", () => {
  it("a polygon collection is a fill under a line, both on the picker's source and source layer", () => {
    const layers = pickerLayers(SPEC, PAINT);
    expect(layers.map((l) => [l.id, l.type])).toEqual([
      [PICKER_FILL_ID, "fill"],
      [PICKER_LINE_ID, "line"],
    ]);
    for (const l of layers) {
      expect(l).toMatchObject({ source: PICKER_SOURCE_ID, "source-layer": "noaa_sanctuaries" });
    }
  });

  it("a chosen place takes the chosen colour; the pointer changes the outline and the opacity, never the fill colour", () => {
    const [fill, line] = pickerLayers(SPEC, PAINT) as unknown as {
      paint: Record<string, unknown>;
    }[];
    expect(fill.paint["fill-color"]).toEqual(["case", ON, "#ff00aa", "#e08a1e"]);
    expect(fill.paint["fill-opacity"]).toEqual([
      "case",
      HOVER,
      ["case", ON, PICKER_FILL_OPACITY.chosenHover, PICKER_FILL_OPACITY.hover],
      ON,
      PICKER_FILL_OPACITY.chosen,
      PICKER_FILL_OPACITY.rest,
    ]);
    expect(line.paint["line-color"]).toEqual(["case", HOVER, "#001a57", ON, "#ff00aa", "#a85f00"]);
    expect(line.paint["line-width"]).toEqual([
      "case",
      HOVER,
      PICKER_LINE_WIDTH.hover,
      ON,
      PICKER_LINE_WIDTH.chosen,
      PICKER_LINE_WIDTH.rest,
    ]);
  });

  it("a line collection is one line, a point collection one circle", () => {
    expect(pickerLayers({ ...SPEC, kind: "line" }, PAINT).map((l) => l.id)).toEqual([
      PICKER_LINE_ID,
    ]);
    const [circle] = pickerLayers({ ...SPEC, kind: "point" }, PAINT);
    expect(circle).toMatchObject({ id: PICKER_CIRCLE_ID, type: "circle" });
  });

  it("the hit layer is the fill of polygons, the line of lines, the circle of points", () => {
    expect(pickerHitLayerId("polygon")).toBe(PICKER_FILL_ID);
    expect(pickerHitLayerId("line")).toBe(PICKER_LINE_ID);
    expect(pickerHitLayerId("point")).toBe(PICKER_CIRCLE_ID);
  });
});

describe("withPicker", () => {
  const base = {
    version: 8 as const,
    sources: { carto: { type: "vector" as const, url: "https://tiles.example/carto.json" } },
    layers: [{ id: "background", type: "background" as const, paint: {} }],
  };
  /** what `bindPickerMap(..., { addLayers: false })` hands `onstyle` for a collection */
  const styleOf = (spec: PickerMapSpec): PickerStyle => ({
    sourceId: PICKER_SOURCE_ID,
    source: pickerSource(spec),
    layers: pickerLayers(spec, PAINT),
  });

  it("puts the picker's source and layers on top of the host's style, for every kind, as a valid style", () => {
    for (const kind of ["polygon", "line", "point"] as const) {
      const style = withPicker(base, styleOf({ ...SPEC, kind }));
      expect(Object.keys(style.sources)).toEqual(["carto", PICKER_SOURCE_ID]);
      expect(style.layers[0].id).toBe("background");
      expect(style.layers.slice(1).map((l) => l.id)).toEqual(
        pickerLayers({ ...SPEC, kind }, PAINT).map((l) => l.id),
      );
      expect(validateStyleMin(style as never)).toEqual([]);
    }
  });

  it("the picker's source carries the collection's credit (the package's), and none when it has none", () => {
    expect(withPicker(base, styleOf(SPEC)).sources[PICKER_SOURCE_ID]).toEqual({
      type: "vector",
      url: "pmtiles://https://data.example/gazetteer/noaa_sanctuaries/places.pmtiles",
      promoteId: { noaa_sanctuaries: "place_id" },
      attribution: "ONMS credit.",
    });
    expect(
      withPicker(base, styleOf({ ...SPEC, attribution: "" })).sources[PICKER_SOURCE_ID],
    ).not.toHaveProperty("attribution");
  });

  it("replaces an earlier picker collection, never doubles it", () => {
    const first = withPicker(base, styleOf(SPEC));
    const second = withPicker(
      first,
      styleOf({ ...SPEC, pmtiles: "https://data.example/other.pmtiles", kind: "point" }),
    );
    expect(second.layers.map((l) => l.id)).toEqual(["background", PICKER_CIRCLE_ID]);
    expect(second.sources[PICKER_SOURCE_ID]).toMatchObject({
      url: "pmtiles://https://data.example/other.pmtiles",
    });
  });

  it("without a collection it is the host's style, less any picker parts", () => {
    const style = withPicker(withPicker(base, styleOf(SPEC)), null);
    expect(style.layers.map((l) => l.id)).toEqual(["background"]);
    expect(Object.keys(style.sources)).toEqual(["carto"]);
  });

  it("does not change the style it was given", () => {
    const copy = JSON.parse(JSON.stringify(base));
    withPicker(base, styleOf(SPEC));
    expect(base).toEqual(copy);
  });
});

describe("hitQueries: what the pointer asks the map", () => {
  it("an area or a point: the pointer itself first, then a box of the slack around it", () => {
    expect(hitQueries({ x: 100, y: 50 }, "polygon")).toEqual([
      [100, 50],
      [
        [100 - PICKER_HIT_SLACK, 50 - PICKER_HIT_SLACK],
        [100 + PICKER_HIT_SLACK, 50 + PICKER_HIT_SLACK],
      ],
    ]);
    expect(hitQueries({ x: 100, y: 50 }, "point")).toHaveLength(2);
  });

  it("a line is too thin to be under the pointer: the box alone", () => {
    expect(hitQueries({ x: 10, y: 20 }, "line", 4)).toEqual([
      [
        [6, 16],
        [14, 24],
      ],
    ]);
  });

  it("without slack only the pointer itself", () => {
    expect(hitQueries({ x: 10, y: 20 }, "polygon", 0)).toEqual([[10, 20]]);
    expect(hitQueries({ x: 10, y: 20 }, "line", 0)).toEqual([[10, 20]]);
  });

  it("every query is an array, never a plain {x, y} (which MapLibre reads as the whole viewport)", () => {
    for (const kind of ["polygon", "line", "point"] as const) {
      for (const q of hitQueries({ x: 1, y: 2 }, kind)) expect(Array.isArray(q)).toBe(true);
    }
  });
});

describe("placeOfFeatures", () => {
  it("is the first feature that carries a place_id, with its name", () => {
    expect(
      placeOfFeatures([
        { properties: { name: "No id" } },
        { properties: { place_id: "ONMS:FKNMS", name: "Florida Keys" } },
        { properties: { place_id: "ONMS:CINMS", name: "Channel Islands" } },
      ]),
    ).toEqual({ id: "ONMS:FKNMS", name: "Florida Keys" });
  });

  it("a feature without a usable id cannot be chosen; a missing name is empty", () => {
    expect(placeOfFeatures([])).toBeNull();
    expect(placeOfFeatures([{ properties: null }, { properties: { place_id: "" } }])).toBeNull();
    expect(placeOfFeatures([{ properties: { place_id: 12 } }])).toBeNull();
    expect(placeOfFeatures([{ properties: { place_id: "X:1" } }])).toEqual({ id: "X:1", name: "" });
  });
});

describe("stateChanges", () => {
  it("lists only what changed, so a click costs one state and a large selection is not set again", () => {
    expect(stateChanges(new Set(["A", "B"]), new Set(["B", "C"]))).toEqual({
      on: ["C"],
      off: ["A"],
    });
    const big = new Set(Array.from({ length: 13_061 }, (_, i) => `P:${i}`));
    expect(stateChanges(big, new Set([...big, "NEW"]))).toEqual({ on: ["NEW"], off: [] });
    expect(stateChanges(big, big)).toEqual({ on: [], off: [] });
  });
});

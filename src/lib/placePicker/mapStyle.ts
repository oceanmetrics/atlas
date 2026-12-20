// placePicker/mapStyle.ts -- the map half of the place picker: one gazetteer collection's PMTiles as the picker's
// own source and layers, painted by feature state (`on` = chosen, `hover` = under the pointer or the table row
// under it). Plain data in, plain style objects out: the host folds them into the ONE style of the picker's map
// (never `addLayer`), and afterwards only feature states change, so a collection of thousands of places costs a
// state per chosen place and no restyle. `promoteId` makes a feature's `place_id` its id.
import type { LayerSpecification, SourceSpecification, StyleSpecification } from "maplibre-gl";

/** the collection the picker's map draws. */
export interface PickerMapSpec {
  /** absolute https PMTiles URL (the host registers `pmtiles://`). */
  pmtiles: string;
  /** the vector layer inside the archive. */
  sourceLayer: string;
  kind: "polygon" | "line" | "point";
  attribution?: string;
}

/** the colours, from the host (a map colour is the host's to name). */
export interface PickerPaint {
  /** a place that is not chosen: its outline and its faint fill. */
  line: string;
  fill: string;
  /** a chosen place. */
  chosen: string;
  /** the place under the pointer. */
  hover: string;
}

export const PICKER_SOURCE_ID = "picker";
export const PICKER_FILL_ID = "picker-fill";
export const PICKER_LINE_ID = "picker-line";
export const PICKER_CIRCLE_ID = "picker-circle";
/** the tile property that is a place's id (every gazetteer collection's own column). */
export const PICKER_ID_PROPERTY = "place_id";
export const PICKER_NAME_PROPERTY = "name";

/** a place at rest, chosen, and each of the two under the pointer. */
export const PICKER_FILL_OPACITY = {
  rest: 0.12,
  chosen: 0.4,
  hover: 0.3,
  chosenHover: 0.6,
} as const;
export const PICKER_LINE_WIDTH = { rest: 1, chosen: 2.5, hover: 3.5 } as const;
export const PICKER_CIRCLE_RADIUS = { rest: 4, chosen: 6, hover: 8 } as const;

const state = (name: "on" | "hover") => ["boolean", ["feature-state", name], false];
/** by whether the place is chosen: the colour of its fill never follows the pointer. */
const byChosen = <T>(chosen: T, rest: T) => ["case", state("on"), chosen, rest];
/** the place under the pointer first, then a chosen one, then the resting look. */
const byHover = <T>(hover: T, chosen: T, rest: T) => [
  "case",
  state("hover"),
  hover,
  state("on"),
  chosen,
  rest,
];

export function pickerSource(spec: PickerMapSpec): SourceSpecification {
  return {
    type: "vector",
    url: `pmtiles://${spec.pmtiles}`,
    promoteId: { [spec.sourceLayer]: PICKER_ID_PROPERTY },
    ...(spec.attribution ? { attribution: spec.attribution } : {}),
  };
}

/** the picker's layers in draw order: a fill under a line (polygons), a line (lines) or circles (points). */
export function pickerLayers(spec: PickerMapSpec, paint: PickerPaint): LayerSpecification[] {
  const on = { source: PICKER_SOURCE_ID, "source-layer": spec.sourceLayer };
  const lineColor = byHover(paint.hover, paint.chosen, paint.line);
  const line = {
    id: PICKER_LINE_ID,
    type: "line",
    ...on,
    paint: {
      "line-color": lineColor,
      "line-width": byHover(
        PICKER_LINE_WIDTH.hover,
        PICKER_LINE_WIDTH.chosen,
        PICKER_LINE_WIDTH.rest,
      ),
    },
  } as unknown as LayerSpecification;
  if (spec.kind === "line") return [line];
  if (spec.kind === "point") {
    return [
      {
        id: PICKER_CIRCLE_ID,
        type: "circle",
        ...on,
        paint: {
          "circle-color": byChosen(paint.chosen, paint.fill),
          "circle-radius": byHover(
            PICKER_CIRCLE_RADIUS.hover,
            PICKER_CIRCLE_RADIUS.chosen,
            PICKER_CIRCLE_RADIUS.rest,
          ),
          "circle-stroke-color": lineColor,
          "circle-stroke-width": byHover(2, 1, 1),
        },
      } as unknown as LayerSpecification,
    ];
  }
  return [
    {
      id: PICKER_FILL_ID,
      type: "fill",
      ...on,
      paint: {
        "fill-color": byChosen(paint.chosen, paint.fill),
        "fill-opacity": [
          "case",
          state("hover"),
          byChosen(PICKER_FILL_OPACITY.chosenHover, PICKER_FILL_OPACITY.hover),
          state("on"),
          PICKER_FILL_OPACITY.chosen,
          PICKER_FILL_OPACITY.rest,
        ],
      },
    } as unknown as LayerSpecification,
    line,
  ];
}

/** the layer a hover or a click is tested on: the fill of a polygon, the line of a line, the circle of a point. */
export function pickerHitLayerId(kind: PickerMapSpec["kind"]): string {
  return kind === "point" ? PICKER_CIRCLE_ID : kind === "line" ? PICKER_LINE_ID : PICKER_FILL_ID;
}

/**
 * `base` (the host's composed style: its basemap) with the picker's source and layers on top; without a spec,
 * `base` as it is. An earlier picker source and its layers in `base` are replaced, never doubled.
 */
export function withPicker(
  base: StyleSpecification,
  spec: PickerMapSpec | null,
  paint: PickerPaint,
): StyleSpecification {
  const ours = new Set([PICKER_FILL_ID, PICKER_LINE_ID, PICKER_CIRCLE_ID]);
  const layers = base.layers.filter((l) => !ours.has(l.id));
  const sources = { ...base.sources };
  delete sources[PICKER_SOURCE_ID];
  if (!spec) return { ...base, sources, layers };
  return {
    ...base,
    sources: { ...sources, [PICKER_SOURCE_ID]: pickerSource(spec) },
    layers: [...layers, ...pickerLayers(spec, paint)],
  };
}

/** how far from a place the pointer still answers, in pixels: a place a few pixels wide can be clicked or tapped. */
export const PICKER_HIT_SLACK = 5;

/** a hit test's geometry: a point, or a box by two corners. Always an ARRAY (MapLibre reads a plain `{x, y}`
 * as no geometry at all, i.e. the whole viewport). */
export type PickerHitQuery = [number, number] | [[number, number], [number, number]];

/**
 * The hit tests to try for a pointer at `point`, in order, the first that finds a place wins: the point
 * itself, so the place under the pointer is the one chosen where two lie close; then a box of
 * `PICKER_HIT_SLACK` around it, so a small place answers a near miss. A line is too thin to be under the
 * pointer: it starts with the box.
 */
export function hitQueries(
  point: { x: number; y: number },
  kind: PickerMapSpec["kind"],
  slack = PICKER_HIT_SLACK,
): PickerHitQuery[] {
  const exact: PickerHitQuery = [point.x, point.y];
  if (!(slack > 0)) return [exact];
  const box: PickerHitQuery = [
    [point.x - slack, point.y - slack],
    [point.x + slack, point.y + slack],
  ];
  return kind === "line" ? [box] : [exact, box];
}

/** a feature as a hit test returns it. */
export interface PickerFeatureLike {
  properties?: Record<string, unknown> | null;
}

/** the place of the first feature that carries a `place_id` (a feature without one cannot be chosen). */
export function placeOfFeatures(
  features: readonly PickerFeatureLike[],
): { id: string; name: string } | null {
  for (const f of features) {
    const id = f.properties?.[PICKER_ID_PROPERTY];
    if (typeof id === "string" && id) {
      const name = f.properties?.[PICKER_NAME_PROPERTY];
      return { id, name: typeof name === "string" ? name : "" };
    }
  }
  return null;
}

/** the feature-state changes that take the map from one selection to the next: what to switch on and off. */
export function stateChanges(
  before: ReadonlySet<string>,
  after: ReadonlySet<string>,
): { on: string[]; off: string[] } {
  const on: string[] = [];
  const off: string[] = [];
  for (const id of after) if (!before.has(id)) on.push(id);
  for (const id of before) if (!after.has(id)) off.push(id);
  return { on, off };
}

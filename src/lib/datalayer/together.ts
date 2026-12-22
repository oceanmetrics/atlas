// the Atlas layer and the environmental layer together (0.21.0): their names, the order the one legend lists them in
// (the phone's small tabs move by `lib/ui/tabsKeys.ts`, as every tab bar of the Atlas), and the environmental layer's value at a click in `@oceanmetrics/map/layers`'
// words (`cellWords`, `tileCellLines`, shared with the places site and the Dashboards). plain functions: no map, no
// Svelte, no DOM.
import {
  cellWords,
  levelLabel,
  stepLabel,
  tileCellLines,
  type ClickedCell,
  type TileValue,
} from "@oceanmetrics/map/layers";
import type { Sliced } from "./rules";

// ---- the names ----

/** the Atlas's own layer (the species model, the collection's layer, the scores), in the Layers tab, the swipe, the
 * legend and the popup ("Data" before 0.21.0) */
export const ATLAS_LAYER = "Atlas layer";
/** the layer from another server ("Data layer" in 0.20.0) */
export const ENV_LAYER = "Environmental layer";

export type Part = "atlas" | "env";

/** the legend's sections and the tabs, the layer drawn on top first (`lpos=over`: the environmental layer) */
export const partsInOrder = (over: boolean, atlas = true): Part[] =>
  !atlas ? ["env"] : over ? ["env", "atlas"] : ["atlas", "env"];

/** a section's heading: its name, and in side by side the map it is on (the Atlas's left, the other right) */
export const partHeading = (p: Part, side: boolean): string =>
  (p === "atlas" ? ATLAS_LAYER : ENV_LAYER) +
  (side ? (p === "atlas" ? " · left map" : " · right map") : "");

/** a tab's accessible name: the part's name, then the short name the tab shows (WCAG 2.5.3: the shown words are in it) */
export const tabLabel = (p: Part, shown: string | null): string =>
  shown
    ? `${p === "atlas" ? ATLAS_LAYER : ENV_LAYER}: ${shown}`
    : p === "atlas"
      ? ATLAS_LAYER
      : ENV_LAYER;

// ---- the value popup ----

/** the class of a popup opened for the environmental value alone */
export const OWN_POPUP = "dl-own";

/** a popup a click opened in the Atlas: one of `createPopup()`'s (`atlas-popup`) with its close button (a hover popup has
 * none), and not the value popup's own */
export const isClickPopup = (el: {
  classList?: { contains(c: string): boolean };
  querySelector?(s: string): unknown;
}): boolean =>
  !!el.classList?.contains("atlas-popup") &&
  !el.classList.contains(OWN_POPUP) &&
  !!el.querySelector?.(".maplibregl-popup-close-button");

/**
 * where a click's environmental value goes: into the Atlas popup of that click when there is one ("join"), else a popup
 * of its own once the value is back and there is one ("own"), else nowhere yet ("wait": no value, or still asked)
 */
export function valuePlace(o: {
  host: boolean;
  known: boolean;
  has: boolean;
  own: boolean;
}): "join" | "own" | "wait" {
  if (o.host) return "join";
  return o.known && o.has && !o.own ? "own" : "wait";
}

// ---- the value at a click ----

/** the environmental layer's lines for a click: the first is the value (or why there is none); `has` when there is one */
export interface ValueLines {
  lines: string[];
  has: boolean;
}

/**
 * an ERDDAP grid's cell under a click (`GridSlot.cellAt`), in `cellWords`' words: the value with its unit, the step and
 * the depth ("in Jul 2024 · at 47 m depth"), the cell's centre, and with a slice per place the share of the cell inside
 * it. no cell: one short phrase, why
 */
export function gridValueLines(o: {
  cell: ClickedCell | null;
  units: string | null;
  /** the step drawn (the slice's) and how the layer's steps go */
  step: { day: string } | null;
  kind: "month" | "day";
  /** metres down, for a grid read at one level of a depth axis */
  depth: number | null;
  sliced: Sliced | null;
  loading: boolean;
}): ValueLines {
  if (o.sliced?.kind === "held") return { lines: ["Not drawn at this zoom"], has: false };
  if (!o.cell)
    return {
      lines: [o.loading ? "The slice is still loading" : "Outside the cells sliced"],
      has: false,
    };
  const w = cellWords({
    cell: o.cell,
    units: o.units,
    when: o.step ? stepLabel(o.step.day, o.kind) : null,
  });
  const when = [
    w.when ? `${o.kind === "month" ? "in" : "on"} ${w.when}` : "",
    o.depth != null ? `at ${levelLabel(o.depth, false)} depth` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return {
    lines: [w.value, when, w.where, o.sliced?.kind === "places" ? w.share : ""].filter(Boolean),
    has: o.cell.value !== null && Number.isFinite(o.cell.value),
  };
}

/** a point of Copernicus Marine's tiles (`CmemsSlot.valueAt`, at the month and depth drawn), in `tileCellLines`' words */
export const tileValueLines = (o: {
  value: TileValue | null;
  failed?: boolean;
  units: string | null;
  month: string | null;
  level: string;
}): ValueLines => ({
  lines: tileCellLines(o),
  has: !o.failed && !!o.value && Number.isFinite(o.value.value),
});

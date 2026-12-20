// places/overlayStyle.ts -- how a drawn boundary collection is coloured (0.11.0): the rules behind the Boundaries
// row's style control and the map's paint. Static (a link's style is painted at start), so it stays small; the
// editor that changes a style is the lazy `OverlayStyleEditor.svelte`.
//
// Three ways to colour a collection, stored in `?ovs=` (`lib/gazetteer/overlayStyleUrl.ts`):
//   1. one colour for every place: by default the first collection drawn keeps its published colours (a link from
//      before 0.11.0 draws as it did) and each one after it takes the next colour of the categorical palette, so
//      two collections differ without anyone doing anything;
//   2. from a ramp or palette: each place its own colour, by its position among ALL the collection's places in
//      A to Z order of their names, so a place keeps its colour whatever is ticked; the tiles carry only strings
//      (`place_id`, `name`, ...; the gazetteer's `TILE_PROPERTIES`), so the paint is one `match` entry per place
//      and a collection over `RAMP_MAX_PLACES` is refused with a reason;
//   3. places in their own colour, on top of 1 or 2 (at most `MAX_PLACE_COLORS` a collection).
// Plus the outline (thin, medium, thick) and the fill (none, faint, medium). No map, no DOM, no network.
import {
  MAX_PLACE_COLORS,
  type OvFill,
  type OvRamp,
  type OvStyle,
  type OvWidth,
} from "../lib/gazetteer/overlayStyleUrl";
import { OVERLAY_FILL_OPACITY, OVERLAY_ID_PROPERTY } from "../lib/map/layers/overlays";
import { sortPickRows } from "../lib/placePicker/rows";
import {
  BOUNDARY_PALETTE_NAMES,
  boundaryPalette,
  colorForValue,
  paletteStopsWithFallback,
  type PaletteStops,
} from "../lib/raster/ramps";
import type { OverlayLayer } from "./overlays";

export { MAX_PLACE_COLORS };

/** the most places a collection may have for "From a ramp": the map's paint holds one entry per place (about 25
 * bytes each, in the fill and in the outline), restyled on every change; 1,000 keeps that under 50 KB. Six of the
 * gazetteer's 52 collections are larger (2026-12-20: up to 13,061 places). */
export const RAMP_MAX_PLACES = 1000;

/** what each ramp is called in the control. */
export const RAMP_LABEL: Readonly<Record<OvRamp, string>> = {
  okabe: "Distinct colours",
  viridis: "Viridis",
  cividis: "Cividis",
  magma: "Magma",
  spectral_r: "Spectral",
};

/** outline widths of the medium and thick steps (thin is the collection's own width). */
export const OUTLINE_WIDTHS: Readonly<Record<2 | 3, number>> = { 2: 2.5, 3: 4 };
/** the fill opacity of each fill step. */
export const FILL_OPACITIES: Readonly<Record<OvFill, number>> = {
  0: 0,
  1: OVERLAY_FILL_OPACITY,
  2: 0.35,
};
export const WIDTH_WORDS: Readonly<Record<OvWidth, string>> = {
  1: "Thin",
  2: "Medium",
  3: "Thick",
};
export const FILL_WORDS: Readonly<Record<OvFill, string>> = { 0: "None", 1: "Faint", 2: "Medium" };

// --- default colours ---------------------------------------------------------------------------------------

/**
 * The default colour of the collection drawn at `index` (its position among the boundaries drawn, the link's
 * order): `null` for the first (it keeps its published colours), then the palette's colours in turn.
 */
export function defaultColorAt(index: number): string | null {
  if (index <= 0) return null;
  const palette = boundaryPalette();
  return palette[(index - 1) % palette.length];
}

/** the palette's colours with their names, for the control's swatches. */
export function paletteSwatches(): { color: string; name: string }[] {
  return boundaryPalette().map((color, i) => ({ color, name: BOUNDARY_PALETTE_NAMES[i] ?? color }));
}

// --- ramps ---------------------------------------------------------------------------------------------------

/** the colours of a ramp, low to high (the categorical palette as it is). */
export function rampStops(ramp: OvRamp): PaletteStops {
  if (ramp === "okabe") return boundaryPalette();
  return paletteStopsWithFallback(null, ramp) ?? boundaryPalette();
}

/** a ramp's middle colour: what its places are drawn in until the collection's place list is read. */
export function rampMiddle(ramp: OvRamp): string {
  const stops = rampStops(ramp);
  return ramp === "okabe" ? stops[0] : colorForValue(stops, 1, 0, 2);
}

/**
 * Each place's colour along `ramp`: the places in A to Z order of their names (then ids), the first at the
 * ramp's low end and the last at its high end (one place: the middle); the categorical palette in turn. The
 * position is among every place of the collection, never the ones drawn, so a place keeps its colour whatever is
 * ticked. `null` for a collection over `RAMP_MAX_PLACES` (it is drawn in `rampMiddle`).
 */
export function rampPlaceColors(
  ramp: OvRamp,
  rows: readonly { id: string; name: string }[],
): Map<string, string> | null {
  if (rows.length > RAMP_MAX_PLACES) return null;
  const sorted = sortPickRows(rows.map((r) => ({ ...r, areaKm2: null, bbox: null })));
  const stops = rampStops(ramp);
  const out = new Map<string, string>();
  const n = sorted.length;
  sorted.forEach((r, i) => {
    if (out.has(r.id)) return;
    const color =
      ramp === "okabe"
        ? stops[i % stops.length]
        : n === 1
          ? colorForValue(stops, 1, 0, 2)
          : colorForValue(stops, i, 0, n - 1);
    out.set(r.id, color);
  });
  return out;
}

/** why "From a ramp" cannot be chosen for a collection, or `null` when it can. */
export function rampRefusal(n: number | null): string | null {
  if (n === null || n <= RAMP_MAX_PLACES) return null;
  return (
    `A ramp gives each place its own entry in the map's paint, at most ` +
    `${RAMP_MAX_PLACES.toLocaleString("en-US")}; this collection has ${n.toLocaleString("en-US")} places. ` +
    `Use one colour, or colour single places.`
  );
}

// --- the resolved style --------------------------------------------------------------------------------------

/** one collection's style with every default filled in: what the map paints and the row shows. */
export interface ResolvedStyle {
  mode: "one" | "ramp";
  ramp: OvRamp | null;
  /** the uniform colours: one colour's, or (a ramp) its middle colour, for a place the list does not hold. */
  fill: string;
  line: string;
  widthStep: OvWidth;
  width: number;
  fillStep: OvFill;
  fillOpacity: number;
  /** place id -> colour: the places in their own colour. */
  places: Readonly<Record<string, string>>;
  /** true when the link says nothing of this collection's style. */
  isDefault: boolean;
}

/** `layer`'s style at draw position `index`, from the link's `style` (absent: the default). */
export function resolveStyle(
  layer: Pick<OverlayLayer, "fillColor" | "lineColor" | "lineWidth">,
  index: number,
  style: OvStyle | undefined,
): ResolvedStyle {
  const s = style ?? {};
  const own = s.color ?? defaultColorAt(index);
  const middle = s.ramp ? rampMiddle(s.ramp) : null;
  const widthStep: OvWidth = s.width ?? 1;
  const fillStep: OvFill = s.fill ?? 1;
  return {
    mode: s.ramp ? "ramp" : "one",
    ramp: s.ramp ?? null,
    fill: middle ?? own ?? layer.fillColor,
    line: middle ?? own ?? layer.lineColor,
    widthStep,
    width: widthStep === 1 ? layer.lineWidth : OUTLINE_WIDTHS[widthStep],
    fillStep,
    fillOpacity: FILL_OPACITIES[fillStep],
    places: s.places ?? {},
    isDefault: style === undefined,
  };
}

/**
 * The colour paint of one part (fill or outline): `fallback` as it is when no place has a colour of its own,
 * else `["match", ["get", "place_id"], id, colour, ..., fallback]` (the ramp's colours first, then the places'
 * own colours over them; one entry per id, as `match` requires).
 */
export function placeColorPaint(
  rampColors: ReadonlyMap<string, string> | null,
  places: Readonly<Record<string, string>>,
  fallback: string,
): string | unknown[] {
  const merged = new Map(rampColors ?? []);
  for (const [id, c] of Object.entries(places)) merged.set(id, c);
  if (merged.size === 0) return fallback;
  const pairs: string[] = [];
  for (const [id, c] of merged) pairs.push(id, c);
  return ["match", ["get", OVERLAY_ID_PROPERTY], ...pairs, fallback];
}

/** the fill and outline colour paint of a resolved style (`rampColors` once the place list is read). */
export function stylePaint(
  r: ResolvedStyle,
  rampColors: ReadonlyMap<string, string> | null,
): { fill: string | unknown[]; line: string | unknown[] } {
  const ramp = r.mode === "ramp" ? rampColors : null;
  return {
    fill: placeColorPaint(ramp, r.places, r.fill),
    line: placeColorPaint(ramp, r.places, r.line),
  };
}

// --- the row's swatch and words -------------------------------------------------------------------------------

/** the CSS background of the row's swatch: the outline colour, or the ramp as a small gradient (the palette in
 * hard steps). */
export function swatchBackground(r: ResolvedStyle): string {
  if (r.mode === "one" || !r.ramp) return r.line;
  const stops = rampStops(r.ramp);
  if (r.ramp !== "okabe") return `linear-gradient(to right, ${stops.join(", ")})`;
  const w = 100 / stops.length;
  const parts = stops.map((c, i) => `${c} ${+(i * w).toFixed(2)}% ${+((i + 1) * w).toFixed(2)}%`);
  return `linear-gradient(to right, ${parts.join(", ")})`;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** the style in words (the swatch button's name; colour is never the only sign): "one colour", "from Viridis",
 * then ", 2 places in their own colour" and the outline and fill when they are not the default. */
export function styleWords(r: ResolvedStyle): string {
  const parts = [r.mode === "ramp" && r.ramp ? `from ${RAMP_LABEL[r.ramp]}` : "one colour"];
  const own = Object.keys(r.places).length;
  if (own) parts.push(`${plural(own, "place", "places")} in their own colour`);
  if (r.widthStep !== 1) parts.push(`${WIDTH_WORDS[r.widthStep].toLowerCase()} outline`);
  if (r.fillStep !== 1) parts.push(`fill ${FILL_WORDS[r.fillStep].toLowerCase()}`);
  return parts.join(", ");
}

/** the line under the single places: how many have their own colour, and what happens at the cap. */
export function placeCapWords(count: number, max = MAX_PLACE_COLORS): string {
  if (count >= max)
    return `${count} of ${max} places have their own colour, the most a link holds. Remove one to colour another.`;
  return count === 0
    ? `Up to ${max} places can have their own colour.`
    : `${count} of ${max} places have their own colour.`;
}

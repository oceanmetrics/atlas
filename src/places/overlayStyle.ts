// places/overlayStyle.ts -- how a drawn boundary collection is coloured (0.11.0): the rules behind the Boundaries
// row's style control and the map's paint. Static (a link's style is painted at start), so it holds only what the
// paint needs; the ramps, the swatch and the words are `overlayLook.ts` (loaded with the lens and the place list),
// and the editor that changes a style is the lazy `OverlayStyleEditor.svelte`.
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
import type { OvFill, OvRamp, OvStyle, OvWidth } from "../lib/gazetteer/overlayStyleUrl";
import { OVERLAY_FILL_OPACITY, OVERLAY_ID_PROPERTY } from "../lib/map/layers/overlays";
import { boundaryPalette } from "../lib/raster/categorical";
import type { OverlayLayer } from "./overlays";

/** the most places a collection may have for "From a ramp": the map's paint holds one entry per place (about 25
 * bytes each, in the fill and in the outline), restyled on every change; 1,000 keeps that under 50 KB. Six of the
 * gazetteer's 52 collections are larger (2026-12-20: up to 13,061 places). */
export const RAMP_MAX_PLACES = 1000;

/** outline widths of the medium and thick steps (thin is the collection's own width). */
export const OUTLINE_WIDTHS: Readonly<Record<2 | 3, number>> = { 2: 2.5, 3: 4 };
/** the fill opacity of each fill step. */
export const FILL_OPACITIES: Readonly<Record<OvFill, number>> = {
  0: 0,
  1: OVERLAY_FILL_OPACITY,
  2: 0.35,
};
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

// --- the resolved style --------------------------------------------------------------------------------------

/** one collection's style with every default filled in: what the map paints and the row shows. */
export interface ResolvedStyle {
  mode: "one" | "ramp";
  ramp: OvRamp | null;
  /** the uniform colours (one colour's, else the collection's default): a ramp's places are drawn in them until
   * the place list is read, and so is a place the list does not hold. */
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
  const widthStep: OvWidth = s.width ?? 1;
  const fillStep: OvFill = s.fill ?? 1;
  return {
    mode: s.ramp ? "ramp" : "one",
    ramp: s.ramp ?? null,
    fill: own ?? layer.fillColor,
    line: own ?? layer.lineColor,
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

// places/overlayLook.ts -- the boundary style's ramps, swatch and words (0.11.0): what a ramp colours each place,
// why a collection is refused one, the row's swatch and the words that name a style. Not on the first load: the
// lens's Boundaries list, the style editor and the ramp's place list import it (`overlayStyle.ts` holds the static
// paint rules). No map, no DOM, no network.
import {
  MAX_PLACE_COLORS,
  type OvFill,
  type OvRamp,
  type OvWidth,
} from "../lib/gazetteer/overlayStyleUrl";
import { sortPickRows } from "../lib/placePicker/rows";
import { boundaryPalette } from "../lib/raster/categorical";
import { colorForValue, paletteStopsWithFallback, type PaletteStops } from "../lib/raster/ramps";
import { RAMP_MAX_PLACES, type ResolvedStyle } from "./overlayStyle";

export { MAX_PLACE_COLORS, RAMP_MAX_PLACES };

/** the names of `boundaryPalette()`'s colours, in its order: what a swatch is called, never its colour alone. */
export const BOUNDARY_PALETTE_NAMES: readonly string[] = [
  "sky blue",
  "bluish green",
  "reddish purple",
  "yellow",
  "vermillion",
  "blue",
  "orange",
];

/** what each ramp is called in the control. */
export const RAMP_LABEL: Readonly<Record<OvRamp, string>> = {
  okabe: "Distinct colours",
  viridis: "Viridis",
  cividis: "Cividis",
  magma: "Magma",
  spectral_r: "Spectral",
};

export const WIDTH_WORDS: Readonly<Record<OvWidth, string>> = {
  1: "Thin",
  2: "Medium",
  3: "Thick",
};
export const FILL_WORDS: Readonly<Record<OvFill, string>> = { 0: "None", 1: "Faint", 2: "Medium" };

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

/** a ramp's middle colour (a ramp of one place takes it). */
export function rampMiddle(ramp: OvRamp): string {
  const stops = rampStops(ramp);
  return ramp === "okabe" ? stops[0] : colorForValue(stops, 1, 0, 2);
}

/**
 * Each place's colour along `ramp`: the places in A to Z order of their names (then ids), the first at the
 * ramp's low end and the last at its high end (one place: the middle); the categorical palette in turn. The
 * position is among every place of the collection, never the ones drawn, so a place keeps its colour whatever is
 * ticked. `null` for a collection over `RAMP_MAX_PLACES` (it is drawn in its one colour).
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

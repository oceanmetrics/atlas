// the Atlas layer's palette (0.23.0, `apal=`): what its legend's `<om-ramp>` chooser offers and which palette is drawn. one
// chooser in every app (map 0.10's `<om-ramp>`: a click or a tap on the bar opens the palettes and Reversed, as under the
// environmental layer, on the places pages and on the Dashboards Map). a layer drawn in the browser (the hexagons of a values
// collection, an H3 release, a COG through cogSlot) takes any of the package's palettes, reversed too; a raster titiler draws
// takes the four colormaps the app has always asked it for (`PALETTES`), without Reversed (no `_r` is asked of it). absent,
// the layer's own: its style's ramp, its asset's colormap or the release's. `pal=` stays the Scores lens's (its default,
// spectral_r, is written as no key, so it cannot say "the layer's own"). plain TS on the first load (the collection lens's map
// inputs), so it imports only the palette list; naming a style's own colours (nearestPalette.ts) is the legend's lazy chunk's.

/** the colormaps titiler is asked for: the app's four (`PALETTES` in state/types.ts, pinned equal by a test; not imported, so
 * this module does not split state/types.ts into a first-load chunk of its own) */
export const TITILER_PALETTES: readonly string[] = ["spectral_r", "viridis", "cividis", "magma"];

/** who draws the layer: the browser (any palette) or titiler (its named colormaps) */
export type PaletteDraw = "browser" | "titiler";

/** what the legend's `<om-ramp>` is handed: the palette drawn ('' = the layer's own), the layer's own, the choices */
export interface LayerPalette {
  /** the palette chosen and drawn, '' for the layer's own */
  palette: string;
  /** the layer's own, by name (the chooser's first entry); '' while a style's own colours are unnamed (`ownColors`) */
  defaultPalette: string;
  /** a style's own colours, which have no name: the legend names them by the nearest palette (nearestPalette.ts) */
  ownColors?: readonly string[];
  /** the palettes offered; null = every one of the package's */
  palettes: readonly string[] | null;
  noReverse: boolean;
}

/** the palette chosen, if the drawer can draw it, else null (the layer's own) */
export function chosenPalette(draw: PaletteDraw, apal: string | null | undefined): string | null {
  if (!apal) return null;
  if (draw === "titiler") return TITILER_PALETTES.includes(apal) ? apal : null;
  return apal;
}

/** the chooser's state for a layer whose own palette is `own` (a package id) */
export function layerPalette(
  draw: PaletteDraw,
  apal: string | null | undefined,
  own: string,
): LayerPalette {
  return {
    palette: chosenPalette(draw, apal) ?? "",
    defaultPalette: own,
    palettes: draw === "titiler" ? TITILER_PALETTES : null,
    noReverse: draw === "titiler",
  };
}

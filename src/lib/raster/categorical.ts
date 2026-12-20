// THE ONLY place a categorical palette is defined (0.11.0), the twin of `ramps.ts` for colours that are distinct
// rather than ordered. Its own file, not a table in `ramps.ts`, because the Boundaries paint a link's default
// colours at start: this is static and tiny, while `ramps.ts` loads with the lens. `tests/raster/ramps.wiring.test.ts`
// exempts this file by path and checks that its hex literals live only inside `CATEGORICAL_PALETTES`.
import type { PaletteStops } from "./ramps";

// A boundary collection drawn beside another takes the next colour of this list, and "From a palette" colours
// each place of a collection from it (`places/overlayStyle.ts`). Okabe and Ito's colour-blind-safe set
// (Color Universal Design, 2008) without its black, which vanishes on the navy basemap; ordered so the first
// colours stand apart from the gazetteer's own orange (what the first boundary keeps drawing in).
// Not a ramp: distinct colours in no order of value, never interpolated.
const CATEGORICAL_PALETTES = {
  okabe: ["#56b4e9", "#009e73", "#cc79a7", "#f0e442", "#d55e00", "#0072b2", "#e69f00"],
};

/** the boundaries' categorical palette (Okabe-Ito without black), `#rrggbb` lowercase. */
export function boundaryPalette(): PaletteStops {
  return CATEGORICAL_PALETTES.okabe;
}

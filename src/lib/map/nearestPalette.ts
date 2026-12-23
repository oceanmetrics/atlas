// the package's palette nearest a ramp of colours (0.23.0): a collection style's own ramp has no name, and the Atlas layer's
// chooser (`<om-ramp>`) names "the layer's own" entry by a palette id. the legend's lazy chunk (CollectionLegend.svelte) calls
// it, so the package's ramp table stays off the first load's code.
import { RAMP_IDS, rampColors } from "@oceanmetrics/map";

const rgbOf = (hex: string): [number, number, number] | null => {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : null;
};

/** the colour at t in [0, 1] along evenly spaced stops */
function at(stops: readonly (readonly number[])[], t: number): number[] {
  const x = Math.min(1, Math.max(0, t)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  const f = x - i;
  return stops[i].map((v, k) => v + (stops[i + 1][k] - v) * f);
}

/**
 * the package's palette nearest a ramp of colours (a collection style's own, which has no name): the least mean squared
 * distance over nine points along both. its name is the chooser's "the layer's own" entry; the map still draws the style's
 * own colours until another palette is chosen. reversed palettes are candidates too.
 */
export function nearestPalette(colors: readonly string[]): string {
  const own = colors.map(rgbOf).filter((c): c is [number, number, number] => !!c);
  if (own.length < 2) return "viridis";
  let best = "viridis",
    bestD = Infinity;
  for (const base of RAMP_IDS)
    for (const id of [base, `${base}_r`]) {
      const stops = rampColors(id);
      let d = 0;
      for (let i = 0; i < 9; i++) {
        const a = at(own, i / 8),
          b = at(stops, i / 8);
        d += (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
      }
      if (d < bestD) [best, bestD] = [id, d];
    }
  return best;
}

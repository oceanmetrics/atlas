// The geometry of the diagnostics panel's charts (a response curve with its interval band and training-density
// strip, the ROC curve, the importance bars), on the scales and paths of `chartGeometry.ts`. Its own module
// because only the lazy diagnostics chunk draws these: the first load carries the profile chart's geometry alone.
// Pure, as `chartGeometry.ts` is.
import {
  bandCenters,
  bandPath,
  linePath,
  linearScale,
  niceTicks,
  plotBottom,
  plotLeft,
  plotRight,
  plotTop,
  type ChartBox,
} from "./chartGeometry";

// ---- the response curve ------------------------------------------------------------------------------

export interface CurveInput {
  categorical: boolean;
  x: readonly (number | string)[];
  y: readonly (number | null)[];
  lower?: readonly (number | null)[];
  upper?: readonly (number | null)[];
  density?: readonly (number | null)[];
}

export interface CurveGeometry {
  xTicks: { label: string; x: number }[];
  yTicks: { value: number; y: number }[];
  /** the response line (a numeric curve), broken around positions with no estimate. */
  path: string;
  /** the interval band between `lower` and `upper`; "" when the curve has none. */
  band: string;
  /** a categorical curve's points: one per category with an estimate, with its interval's ends when given. */
  points: { x: number; y: number; lower: number | null; upper: number | null }[];
  /** the training-density strip under the plot: one rectangle per x, its opacity the density relative to the
   * densest position (0..1); empty when the curve gives no density. */
  strip: { x: number; width: number; opacity: number }[];
  /** the y range the axis spans. */
  yDomain: [number, number];
  /** the x of a value on this curve's axis (a numeric curve), or of a category index (a categorical one). */
  xOf: (v: number) => number;
  yOf: (v: number) => number;
}

/** the y axis of a curve: its values and interval, widened to round ends, and to [0, 1] when everything lies in
 * it (a probability reads against the whole scale). */
export function curveYDomain(c: CurveInput): [number, number] {
  const all = [...c.y, ...(c.lower ?? []), ...(c.upper ?? [])].filter(
    (v): v is number => typeof v === "number" && Number.isFinite(v),
  );
  if (all.length === 0) return [0, 1];
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  if (lo >= 0 && hi <= 1) return [0, 1];
  const ticks = niceTicks(lo, hi, 4);
  const step = ticks.length > 1 ? ticks[1] - ticks[0] : Math.abs(hi - lo) || 1;
  const d0 = Math.floor(lo / step) * step;
  const d1 = Math.ceil(hi / step) * step;
  return d1 > d0 ? [d0, d1] : [d0, d0 + 1];
}

/**
 * A response curve placed in `box`: the line, the interval band, and the density strip (drawn by the component
 * in the bottom margin). A numeric curve's x axis spans its first to last x; a categorical one places its
 * categories in equal bands.
 */
export function curveGeometry(c: CurveInput, box: ChartBox): CurveGeometry {
  const yDomain = curveYDomain(c);
  const yOf = linearScale(yDomain, [plotBottom(box), plotTop(box)]);
  const yTicks = niceTicks(yDomain[0], yDomain[1], 4).map((value) => ({ value, y: yOf(value) }));
  const ok = (v: number | null | undefined): v is number =>
    typeof v === "number" && Number.isFinite(v);
  const dens = (c.density ?? []).filter(ok);
  const maxDensity = dens.length > 0 ? Math.max(...dens) : 0;

  if (c.categorical) {
    const { centers, band } = bandCenters(c.x.length, plotLeft(box), plotRight(box));
    return {
      xTicks: c.x.map((label, i) => ({ label: String(label), x: centers[i] })),
      yTicks,
      path: "",
      band: "",
      points: c.x.flatMap((_, i) =>
        ok(c.y[i])
          ? [
              {
                x: centers[i],
                y: yOf(c.y[i] as number),
                lower: ok(c.lower?.[i]) ? yOf(c.lower![i] as number) : null,
                upper: ok(c.upper?.[i]) ? yOf(c.upper![i] as number) : null,
              },
            ]
          : [],
      ),
      strip:
        maxDensity > 0
          ? c.x.map((_, i) => ({
              x: centers[i] - band / 2,
              width: band,
              opacity: ok(c.density?.[i]) ? (c.density![i] as number) / maxDensity : 0,
            }))
          : [],
      yDomain,
      xOf: (i) =>
        centers[Math.max(0, Math.min(centers.length - 1, Math.round(i)))] ?? plotLeft(box),
      yOf,
    };
  }

  const xs = c.x as readonly number[];
  const xOf = linearScale([xs[0], xs[xs.length - 1]], [plotLeft(box), plotRight(box)]);
  const px = xs.map(xOf);
  // each x owns the strip from the midpoint to its left neighbour to the midpoint to its right one
  const edges = px.map((x, i) => [
    i === 0 ? plotLeft(box) : (px[i - 1] + x) / 2,
    i === px.length - 1 ? plotRight(box) : (x + px[i + 1]) / 2,
  ]);
  return {
    xTicks: niceTicks(xs[0], xs[xs.length - 1], 4).map((v) => ({ label: String(v), x: xOf(v) })),
    yTicks,
    path: linePath(
      xs.map((_, i) => (ok(c.y[i]) ? ([px[i], yOf(c.y[i] as number)] as const) : null)),
    ),
    band:
      c.lower && c.upper
        ? bandPath(
            px,
            c.lower.map((v) => (ok(v) ? yOf(v) : null)),
            c.upper.map((v) => (ok(v) ? yOf(v) : null)),
          )
        : "",
    points: [],
    strip:
      maxDensity > 0
        ? edges.map(([a, b], i) => ({
            x: a,
            width: Math.max(0, b - a),
            opacity: ok(c.density?.[i]) ? (c.density![i] as number) / maxDensity : 0,
          }))
        : [],
    yDomain,
    xOf,
    yOf,
  };
}

// ---- the ROC curve and the importance bars -----------------------------------------------------------

/** a ROC curve in the unit square of `box`: the curve through its points in ascending false positive rate, and
 * the chance diagonal. */
export function rocGeometry(
  roc: { fpr: readonly number[]; tpr: readonly number[] },
  box: ChartBox,
): { path: string; diagonal: string; xOf: (v: number) => number; yOf: (v: number) => number } {
  const xOf = linearScale([0, 1], [plotLeft(box), plotRight(box)]);
  const yOf = linearScale([0, 1], [plotBottom(box), plotTop(box)]);
  const pts = roc.fpr
    .map((f, i) => [f, roc.tpr[i]] as const)
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return {
    path: linePath(pts.map(([f, t]) => [xOf(f), yOf(t)] as const)),
    diagonal: linePath([
      [xOf(0), yOf(0)],
      [xOf(1), yOf(1)],
    ]),
    xOf,
    yOf,
  };
}

export interface ImportanceRow {
  predictor: string;
  value: number;
  /** the bar's length as a share of the longest (0..1); a negative value has no bar. */
  share: number;
  /** the whisker of one standard deviation either side, as shares of the same scale; null without `sd`. */
  whisker: { from: number; to: number } | null;
}

/** importance values as horizontal bars, the largest first; the scale ends at the largest value plus its sd. */
export function importanceRows(
  rows: readonly { predictor: string; value: number; sd?: number }[],
): ImportanceRow[] {
  const top = Math.max(0, ...rows.map((r) => r.value + (r.sd ?? 0)));
  const share = (v: number): number => (top > 0 ? Math.max(0, Math.min(1, v / top)) : 0);
  return [...rows]
    .map((r, i) => ({ r, i }))
    .sort((a, b) => b.r.value - a.r.value || a.i - b.i)
    .map(({ r }) => ({
      predictor: r.predictor,
      value: r.value,
      share: share(r.value),
      whisker:
        typeof r.sd === "number" && r.sd > 0
          ? { from: share(r.value - r.sd), to: share(r.value + r.sd) }
          : null,
    }));
}

// The geometry of the app's small hand-drawn SVG charts: scales, ticks and path strings, and the profile's line
// and bars (the response curves, the importance bars and the ROC curve of the lazy diagnostics panel build on
// these in `curveGeometry.ts`, so they stay out of the first load), as PURE functions of the data and a box, so
// the components only place what is computed here and a test can assert it without a DOM (the same division as
// `flowerGeometry.ts` and `treemapLayout.ts`). No chart library: these are a few lines and a few rectangles.
//
// Coordinates are SVG user units in a `0 0 width height` viewBox, y down. A null value is a GAP, never a zero:
// a line breaks around it, a bar is not drawn for it.

export interface ChartBox {
  width: number;
  height: number;
  /** the margins around the plot area (axis labels live in them). */
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export const plotLeft = (b: ChartBox): number => b.left;
export const plotRight = (b: ChartBox): number => b.width - b.right;
export const plotTop = (b: ChartBox): number => b.top;
export const plotBottom = (b: ChartBox): number => b.height - b.bottom;

/** a linear map of [d0, d1] onto [r0, r1]; a degenerate domain maps everything to the middle of the range. */
export function linearScale(
  domain: readonly [number, number],
  range: readonly [number, number],
): (v: number) => number {
  const [d0, d1] = domain;
  const [r0, r1] = range;
  if (d1 === d0) return () => (r0 + r1) / 2;
  return (v) => r0 + ((v - d0) / (d1 - d0)) * (r1 - r0);
}

/**
 * About `count` round tick values covering [min, max] (steps of 1, 2 or 5 times a power of ten), ascending, all
 * inside the interval. A degenerate interval answers its one value.
 */
export function niceTicks(min: number, max: number, count = 4): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [];
  if (max < min) [min, max] = [max, min];
  if (max === min) return [min];
  const raw = (max - min) / Math.max(1, count);
  const pow = 10 ** Math.floor(Math.log10(raw));
  const frac = raw / pow;
  const step = (frac <= 1 ? 1 : frac <= 2 ? 2 : frac <= 5 ? 5 : 10) * pow;
  const out: number[] = [];
  const eps = step * 1e-9;
  for (let k = Math.ceil((min - eps) / step); k * step <= max + eps; k++) {
    // round away the float noise of k * step (0.30000000000000004)
    out.push(Number((k * step).toPrecision(12)));
  }
  return out;
}

const fmt = (n: number): string => String(Number(n.toFixed(2)));

/** an SVG path through `points` in order, broken (a new `M`) around every null; "" when no point is drawable. */
export function linePath(points: readonly (readonly [number, number] | null)[]): string {
  let d = "";
  let pen = false;
  for (const p of points) {
    if (!p || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) {
      pen = false;
      continue;
    }
    d += `${pen ? "L" : "M"}${fmt(p[0])},${fmt(p[1])}`;
    pen = true;
  }
  return d;
}

/**
 * The closed area between an upper and a lower line over the same xs, one sub-path per run of positions where
 * both bounds exist ("" when there is none). A run of a single position has no area and is skipped.
 */
export function bandPath(
  xs: readonly number[],
  lower: readonly (number | null)[],
  upper: readonly (number | null)[],
): string {
  let d = "";
  let run: number[] = [];
  const flush = () => {
    if (run.length > 1) {
      const up = run.map((i) => `${fmt(xs[i])},${fmt(upper[i] as number)}`);
      const down = [...run].reverse().map((i) => `${fmt(xs[i])},${fmt(lower[i] as number)}`);
      d += `M${up.join("L")}L${down.join("L")}Z`;
    }
    run = [];
  };
  for (let i = 0; i < xs.length; i++) {
    const ok =
      typeof lower[i] === "number" &&
      typeof upper[i] === "number" &&
      Number.isFinite(lower[i]) &&
      Number.isFinite(upper[i]);
    if (ok) run.push(i);
    else flush();
  }
  flush();
  return d;
}

/** the centres of `n` equal bands across [x0, x1], and the width of one band. */
export function bandCenters(
  n: number,
  x0: number,
  x1: number,
): { centers: number[]; band: number } {
  if (n <= 0) return { centers: [], band: 0 };
  const band = (x1 - x0) / n;
  return { centers: Array.from({ length: n }, (_, i) => x0 + band * (i + 0.5)), band };
}

// ---- the profile chart (line and bars over an ordinal dimension) ------------------------------------

export interface OrdinalChartGeometry {
  /** the y ticks: the value and its y. */
  ticks: { value: number; y: number }[];
  /** the y of the value 0 when the domain holds it, else the bottom of the plot: where bars stand. */
  baseline: number;
  /** one per input value, in order: its x centre and, when it has a value, its y. */
  marks: { x: number; y: number | null }[];
  /** the line through the marks, broken around nulls. */
  path: string;
  /** one per input value: the bar's rectangle, null for no value. */
  bars: ({ x: number; y: number; width: number; height: number } | null)[];
  /** the width of one band (a label's room). */
  band: number;
  /** the y of the reference value (a composite), or null. */
  reference: number | null;
}

/**
 * `values` (null = no data) placed across the plot area in order, on a y axis spanning `domain`. Bars stand on
 * the zero line (or the plot's bottom when the domain does not hold zero) and take 70% of their band.
 */
export function ordinalChartGeometry(
  values: readonly (number | null)[],
  domain: readonly [number, number],
  box: ChartBox,
  reference: number | null = null,
): OrdinalChartGeometry {
  const y = linearScale(domain, [plotBottom(box), plotTop(box)]);
  const { centers, band } = bandCenters(values.length, plotLeft(box), plotRight(box));
  const zero = domain[0] <= 0 && domain[1] >= 0 ? y(0) : plotBottom(box);
  const ok = (v: number | null): v is number => typeof v === "number" && Number.isFinite(v);
  const marks = values.map((v, i) => ({ x: centers[i], y: ok(v) ? y(v) : null }));
  const w = band * 0.7;
  return {
    ticks: niceTicks(domain[0], domain[1]).map((value) => ({ value, y: y(value) })),
    baseline: zero,
    marks,
    path: linePath(marks.map((m) => (m.y === null ? null : ([m.x, m.y] as const)))),
    bars: marks.map((m) =>
      m.y === null
        ? null
        : {
            x: m.x - w / 2,
            y: Math.min(m.y, zero),
            width: w,
            height: Math.abs(zero - m.y),
          },
    ),
    band,
    reference: ok(reference) ? y(reference) : null,
  };
}

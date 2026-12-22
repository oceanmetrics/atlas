// the data layer's own rules (0.20.0), in plain functions: what an ERDDAP grid is sliced over (the places drawn, or
// the view), the stride of a slice of the view, the words of the legend and the credits, and the compare choices.
// the layer's menu, period, depth, paste and palette rules are `@oceanmetrics/map/layers` and `/cmems`', shared with
// the places site; the swipe's and side by side's are `@oceanmetrics/map/compare`'s. no map, no Svelte, no engine.
import { SIDE_BY_SIDE_MIN_WIDTH, sideBySideFits } from "@oceanmetrics/map/compare";

export type Box = [number, number, number, number];

// ---- what a grid is sliced over ----

/** at most this many places are sliced at once (the list's first, then the drawn boundaries' in view) */
export const MAX_SLICE_PLACES = 12;
/** a slice of the view holds at most this many cells: a coarser stride past it */
export const VIEW_CELLS = 40_000;

/** a place the slice may be cut to: its id, its collection (for the gazetteer read) and its box ([w, s, e, n]) */
export interface SliceCandidate {
  id: string;
  name: string;
  slug?: string;
  bbox: Box | null;
  /** the list's own places come first and are kept whatever the view */
  listed?: boolean;
}

/** two boxes meet (a box east of 180 is also tried a turn west, and the other way round) */
export function boxesMeet(a: Box, b: Box): boolean {
  const meet = (x: Box, y: Box) => x[0] <= y[2] && y[0] <= x[2] && x[1] <= y[3] && y[1] <= x[3];
  const shift = (x: Box, d: number): Box => [x[0] + d, x[1], x[2] + d, x[3]];
  return meet(a, b) || meet(shift(a, 360), b) || meet(shift(a, -360), b);
}

/**
 * the places a grid is sliced over: the list's own (all of them, first), then the drawn boundaries' whose box meets the
 * view, at most `max`. `inView` counts every candidate the view holds, so the legend can say "12 of 30"
 */
export function slicePlaces(
  candidates: readonly SliceCandidate[],
  view: Box,
  max = MAX_SLICE_PLACES,
): { chosen: SliceCandidate[]; inView: number } {
  const seen = new Set<string>();
  const fit = candidates.filter((c) => {
    if (seen.has(c.id)) return false;
    seen.add(c.id);
    return c.listed || (c.bbox !== null && boxesMeet(c.bbox, view));
  });
  const ordered = [...fit.filter((c) => c.listed), ...fit.filter((c) => !c.listed)];
  return { chosen: ordered.slice(0, max), inView: ordered.length };
}

/**
 * the view's box for a slice: latitudes kept inside +/-85 (a globe at a low zoom reaches past the poles), a box wider
 * than a turn is the whole world, and a box that crosses 180 is kept as it is ([170, ..., 190, ...]): `viewLobes` cuts it
 */
export function viewBox(b: { west: number; south: number; east: number; north: number }): Box {
  const s = Math.max(-85, Math.min(b.south, b.north));
  const n = Math.min(85, Math.max(b.south, b.north));
  if (!(b.east - b.west < 360)) return [-180, s, 180, n];
  // the west edge in [-180, 180), the east edge after it
  const w = ((((b.west + 180) % 360) + 360) % 360) - 180;
  return [w, s, w + (b.east - b.west), n];
}

/** the view's box as polygons the engine's lobes take: one, or two either side of 180 */
export function viewPolygons(box: Box): Box[] {
  const [w, s, e, n] = box;
  if (e <= 180) return [box];
  return [
    [w, s, 180, n],
    [-180, s, e - 360, n],
  ];
}

/** the stride (every k-th cell on both axes) that keeps a slice of `cells` axis cells within `cap` */
export function viewStride(cells: number, cap = VIEW_CELLS): number {
  return cells > cap ? Math.ceil(Math.sqrt(cells / cap)) : 1;
}

/** every k-th value of an axis, from its first (ERDDAP's `[(a):k:(b)]` starts at `a`, the axis' first value as asked) */
export const strided = <T>(axis: readonly T[], k: number): T[] =>
  axis.filter((_, i) => i % k === 0);

/**
 * a griddap request at a stride: each numeric constraint `[(a):1:(b)]` asks for every k-th value. one-value constraints
 * (the time step, the depth) give the same value at any stride; the time is not numeric and is left as it is
 */
export function strideUrl(url: string, k: number): string {
  if (k <= 1) return url;
  // the engine writes `%5B(lo):1:(hi)%5D` (griddapUrl: brackets encoded, colons not); a colon encoded is read too.
  // only numeric bounds: the time's `(last)` stays as it is
  return url.replace(
    /%5B\((-?[\d.]+)\)(:|%3A)1(:|%3A)\((-?[\d.]+)\)%5D/gi,
    (_, a: string, c1: string, c2: string, b: string) => `%5B(${a})${c1}${k}${c2}(${b})%5D`,
  );
}

// ---- the words ----

export type Sliced =
  | { kind: "places"; names: readonly string[]; inView: number; skipped: number }
  | { kind: "view"; stride: number; cells: number }
  // the view was not sliced: its stride is over MAX_VIEW_STRIDE (until "Slice anyway")
  | { kind: "held"; stride: number };

/**
 * the coarsest stride the view is sliced at on its own. Measured 2026-12-22 on CoastWatch's MUR monthly
 * (`jplMURSST41mday`, 0.01 degrees), on a laptop against vite preview, 1440 x 900, the slab's request and the slice in
 * the browser, by stride: 7th cell 2.0 s, 15th 2.9 s, 27th 4.0 s, 34th 4.1 and 4.6 s, 35th 4.1 s, 38th 5.1 and 5.3 s,
 * 51st 6.3 s, 59th 7.7 s, 106th 24 s, 107th 25 s. ERDDAP's strided read grows with the area it walks, not with the
 * cells it returns (about 40,000 at every stride). The largest stride under about 5 s is 35: coarser, the view waits
 * for "Slice anyway", and the places drawn are sliced as before
 */
export const MAX_VIEW_STRIDE = 35;

/** whether the view at stride `k` is held, not sliced; `forced` is "Slice anyway" for this view */
export const viewHeld = (k: number, forced = false): boolean => k > MAX_VIEW_STRIDE && !forced;

/** what the legend says was sliced */
export function slicedLine(s: Sliced): string {
  if (s.kind === "held")
    return `This grid is too fine to slice for the whole view in a few seconds (it would take every ${ordinal(s.stride)} cell). Zoom in or draw places to see it.`;
  if (s.kind === "places") {
    const n = s.names.length;
    const which = n === 1 ? s.names[0] : `${n} places`;
    const more = s.inView > n ? ` (${n} of the ${s.inView} drawn here; zoom in for the rest)` : "";
    const big = s.skipped
      ? ` ${s.skipped === 1 ? "One place is" : `${s.skipped} places are`} too large to slice at this grid.`
      : "";
    return `Sliced for ${which}, each cut to its own boundary${more}.${big}`;
  }
  return s.stride > 1
    ? `Sliced for the view: every ${ordinal(s.stride)} cell of the grid, ${s.cells.toLocaleString("en-US")} cells. Zoom in for the full grid.`
    : `Sliced for the view at the grid's own resolution, ${s.cells.toLocaleString("en-US")} cells.`;
}

const ordinal = (n: number): string => {
  const tail = n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${tail}`;
};

/** where the layer is read, and whether Ocean Metrics hosts it: a server under oceanmetrics.io is ours, any other is not */
export function hostNote(host: string, licence?: string | null): string {
  const lic = (licence ?? "").replace(/\s+/g, " ").trim();
  const terms = lic ? ` Licence: ${lic.length > 280 ? `${lic.slice(0, 279)}…` : lic}` : "";
  const ours = /(^|\.)oceanmetrics\.io$/i.test(host);
  return ours
    ? `Read in your browser from ${host}.${terms}`
    : `Read in your browser from ${host}. Ocean Metrics does not host this data; its terms are its provider's.${terms}`;
}

/** the note under a Copernicus Marine layer: what server-drawn tiles are, and that they are not ours */
export const TILES_NOTE =
  "Copernicus Marine's server draws these tiles for the whole ocean, in its own colours and range. Ocean Metrics does not host this data.";

// ---- compare ----

export type CompareChoice = { value: "" | "swipe" | "side"; label: string };

/** the compare choices for a window `width` px wide: side by side only where two maps fit */
export function compareChoices(width: number): CompareChoice[] {
  const out: CompareChoice[] = [
    { value: "", label: "Off" },
    { value: "swipe", label: "Swipe" },
  ];
  if (sideBySideFits(width)) out.push({ value: "side", label: "Side by side" });
  return out;
}

/** why side by side is not offered (null when it is) */
export const sideBySideNote = (width: number): string | null =>
  sideBySideFits(width)
    ? null
    : `Side by side needs a window at least ${SIDE_BY_SIDE_MIN_WIDTH} px wide; the swipe works at any width.`;

/** the compare drawn: side by side falls back to the swipe in a narrow window (the link keeps what was asked) */
export const compareDrawn = (
  asked: "swipe" | "side" | undefined,
  width: number,
): "" | "swipe" | "side" =>
  asked === "side" ? (sideBySideFits(width) ? "side" : "swipe") : (asked ?? "");

/**
 * whether the view, settled at `next`, needs another slice: always when it leaves the last slice's box, and when it
 * zooms in to less than half the box of a slice drawn at a stride (the finer cells are worth a request); a pan or a zoom
 * inside a full-resolution slice draws what is there
 */
export function viewNeedsSlice(last: { box: Box; stride: number } | null, next: Box): boolean {
  if (!last) return true;
  const [w, s, e, n] = last.box;
  if (next[0] < w || next[2] > e || next[1] < s || next[3] > n) return true;
  const area = (b: Box) => (b[2] - b[0]) * (b[3] - b[1]);
  return last.stride > 1 && area(next) < area(last.box) / 2;
}

/**
 * the part of the map's width the swipe's divider may rest in, as fractions [lo, hi]: the map less what the panel and
 * the chrome cover (the map's standing padding, `MapHandle.padding()`), kept off its edges by 2 %
 */
export function swipeRange(pad: { left: number; right: number }, width: number): [number, number] {
  if (!(width > 0)) return [0.02, 0.98];
  const lo = Math.min(0.9, Math.max(0, pad.left) / width) + 0.02;
  const hi = Math.max(lo + 0.06, 1 - Math.max(0, pad.right) / width - 0.02);
  return [lo, Math.min(0.98, hi)];
}

/** a divider's place kept in the range; with none asked (`swipe=` absent), the middle of the range */
export const swipeIn = (f: number | undefined, [lo, hi]: [number, number]): number =>
  f === undefined || !Number.isFinite(f) ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, f));

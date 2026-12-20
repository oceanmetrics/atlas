// placePicker/rows.ts -- the table half of the place picker: the rows of one gazetteer collection, the filter
// box, the order, the pages and the box that frames them on the picker's map. Plain functions: no DOM, no map,
// no network, nothing of this app (the picker is written to move to a shared package; the dialog only wires these).

/** one place of a collection as the picker lists it. */
export interface PickRow {
  id: string;
  name: string;
  /** km2, `null` when the index has none (a point or a line). */
  areaKm2: number | null;
  /** `[west, south, east, north]`; east may exceed 180 for a place cut at the antimeridian. */
  bbox: readonly [number, number, number, number] | null;
}

/** lower case, accents folded: what the filter compares. */
export function fold(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/** the rows in the picker's order: by name (accents and case ignored), a nameless place by its id, then by id. */
export function sortPickRows<T extends PickRow>(rows: readonly T[]): T[] {
  const key = (r: PickRow) => fold(r.name || r.id);
  return [...rows].sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    return ka < kb ? -1 : ka > kb ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

/**
 * The filter box: every whitespace-separated word of `q` must occur in the place's name or id (case and
 * accents ignored). An empty box keeps every row. With `only` (the "chosen only" switch) a row must also be one
 * of those ids. The order of `rows` is kept.
 */
export function filterPickRows<T extends PickRow>(
  rows: readonly T[],
  q: string,
  only?: ReadonlySet<string> | null,
): T[] {
  const words = fold(q).split(/\s+/).filter(Boolean);
  const kept = only ? rows.filter((r) => only.has(r.id)) : [...rows];
  if (!words.length) return kept;
  return kept.filter((r) => {
    const hay = `${fold(r.name)} ${fold(r.id)}`;
    return words.every((w) => hay.includes(w));
  });
}

/** the page that holds the row `id` of `rows`, or -1 when the list does not hold it. */
export function pageHolding(
  rows: readonly Pick<PickRow, "id">[],
  id: string,
  size = PICK_PAGE_SIZE,
): number {
  const i = rows.findIndex((r) => r.id === id);
  return i < 0 ? -1 : Math.floor(i / size);
}

/** rows on one page of the table: a collection of 13,000 places is never drawn whole. */
export const PICK_PAGE_SIZE = 100;

export interface PickPage<T> {
  rows: T[];
  /** the page shown, 0-based, clamped into the pages there are. */
  page: number;
  /** at least 1, so "page 1 of 1" holds for an empty list. */
  pages: number;
  /** 1-based positions of the first and last row shown; both 0 for an empty list. */
  from: number;
  to: number;
  total: number;
}

/** one page of `rows`; a page beyond the end (the filter just shortened the list) is the last one. */
export function pageOf<T>(rows: readonly T[], page: number, size = PICK_PAGE_SIZE): PickPage<T> {
  const total = rows.length;
  const pages = Math.max(1, Math.ceil(total / size));
  const p = Math.min(Math.max(0, Math.trunc(Number.isFinite(page) ? page : 0)), pages - 1);
  const start = p * size;
  const shown = rows.slice(start, start + size);
  return {
    rows: shown,
    page: p,
    pages,
    from: shown.length ? start + 1 : 0,
    to: start + shown.length,
    total,
  };
}

/** "1 to 100 of 13,061", "18 places", "1 place", "No places match". */
export function pageWords(p: Pick<PickPage<unknown>, "from" | "to" | "total" | "pages">): string {
  const n = (v: number) => v.toLocaleString("en-US");
  if (p.total === 0) return "No places match";
  if (p.pages === 1) return `${n(p.total)} ${p.total === 1 ? "place" : "places"}`;
  return `${n(p.from)} to ${n(p.to)} of ${n(p.total)}`;
}

/** `[[west, south], [east, north]]`; east may exceed 180 (an unwrapped frame, never an inverted box). */
export type PickBounds = readonly [readonly [number, number], readonly [number, number]];

/**
 * The box that frames `rows` on the map, or `null` when none has a bbox. Longitudes are taken in whichever of two
 * frames gives the narrower box: as they are, or with every place that lies wholly west of Greenwich moved by
 * +360 (so Hawaii at -160 sits beside a monument indexed 177..199 instead of a world apart). A box 360 degrees
 * wide or more is the whole world.
 */
export function unionBounds(rows: readonly Pick<PickRow, "bbox">[]): PickBounds | null {
  let s = Infinity;
  let n = -Infinity;
  let w0 = Infinity;
  let e0 = -Infinity;
  let w1 = Infinity;
  let e1 = -Infinity;
  for (const r of rows) {
    const b = r.bbox;
    if (!b || !b.every(Number.isFinite)) continue;
    const [w, south, e, north] = b;
    s = Math.min(s, south);
    n = Math.max(n, north);
    w0 = Math.min(w0, w);
    e0 = Math.max(e0, e);
    const shift = e < 0 ? 360 : 0;
    w1 = Math.min(w1, w + shift);
    e1 = Math.max(e1, e + shift);
  }
  if (!Number.isFinite(s)) return null;
  // the plain frame unless the other is really narrower (a single place west of Greenwich is as wide in both,
  // give or take the last bit of a float)
  const [west, east] = e1 - w1 < e0 - w0 - 1e-9 ? [w1, e1] : [w0, e0];
  if (east - west >= 360) {
    return [
      [-180, Math.max(s, -85)],
      [180, Math.min(n, 85)],
    ];
  }
  return [
    [west, s],
    [east, n],
  ];
}

/** the least a framed place spans, in degrees: a point-sized place is framed with its surroundings. */
export const MIN_ROW_SPAN = 0.2;

/**
 * The box of one row, for "show this place on the map"; `null` without a bbox. A place smaller than
 * `MIN_ROW_SPAN` either way is framed by a box of that span about its centre.
 */
export function rowBounds(row: Pick<PickRow, "bbox">, minSpan = MIN_ROW_SPAN): PickBounds | null {
  const b = unionBounds([row]);
  if (!b) return null;
  let [[w, s], [e, n]] = b;
  if (e - w < minSpan) {
    const c = (w + e) / 2;
    w = c - minSpan / 2;
    e = c + minSpan / 2;
  }
  if (n - s < minSpan) {
    const c = Math.min(Math.max((s + n) / 2, -85 + minSpan / 2), 85 - minSpan / 2);
    s = c - minSpan / 2;
    n = c + minSpan / 2;
  }
  return [
    [w, s],
    [e, n],
  ];
}

/**
 * The words of the two bulk buttons: of every place when the filter keeps them all, else of the rows the filter
 * shows ("Choose the 12 shown", "Drop the 12 shown").
 */
export function bulkWords(shown: number, total: number): { all: string; none: string } {
  if (shown >= total) return { all: "Choose all", none: "Choose none" };
  const n = shown.toLocaleString("en-US");
  return { all: `Choose the ${n} shown`, none: `Drop the ${n} shown` };
}

/** an area as the table says it: "11,773 km²", "4.2 km²", "< 0.1 km²" for one too small to round to a
 * tenth (never "0 km²": the place has an area), "" when the index has none. */
export function areaWords(km2: number | null): string {
  if (km2 === null || !Number.isFinite(km2) || km2 < 0) return "";
  if (km2 > 0 && km2 < 0.05) return "< 0.1 km²";
  const v = km2 >= 100 ? Math.round(km2) : Math.round(km2 * 10) / 10;
  return `${v.toLocaleString("en-US")} km²`;
}

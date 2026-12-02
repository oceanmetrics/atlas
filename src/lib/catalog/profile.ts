// The generic profile hook: "a value profiled across one dimension". A collection that declares
// `atlas:profile` (one object or a list) gets, for the clicked cell or point, the values of the sibling ITEMS
// across `dimension` for the current values of every other dimension, drawn in one of a closed list of layouts:
//
//   flower   petals around a centre (the `composite` value of the dimension, else the mean of the petals)
//   line     a line over the dimension's values in their cube order (a seasonal cycle over months, a forecast
//            over lead times)
//   bars     one bar per value (scenarios, taxon groups); also what an UNKNOWN layout degrades to
//
// `atlas:flower {dimension, composite}` (0.2.0) is the same view with `layout: "flower"` and stays readable as an
// alias: `profilesOf` answers it when the collection declares no `atlas:profile`.
//
// The hint only says HOW to draw. WHAT is drawn comes from structure every client can read: `cube:dimensions`
// (the values and their order), each Item's place in the cube, and the Item's own asset (a band of a COG read at
// the point, or its column of the values table read at the cell). `source.asset` optionally names ONE long table
// (key, dimension, value) that answers the whole profile in a single read; without it, or when it cannot be
// read, the sibling Items answer (the generic fallback).
//
// Pure: no DOM, no network, never a collection id.
import type { FlowerComponentInput } from "../ui/flowerGeometry";
import { ABSENT_NOTE, flowerColorFor, flowerSpecOf } from "./flower";
import { dimsOf, resolveItem, type DimSpec } from "./dims";
import type { StacAsset, StacCollection, StacItem } from "./types";

/** the collection property this module is the hook for (registered in `hooks.ts`). */
export const PROFILE_HOOK = "atlas:profile";

/** the layouts this build draws: a closed list owned by the viewer. */
export const PROFILE_LAYOUTS = ["flower", "line", "bars"] as const;
export type ProfileLayout = (typeof PROFILE_LAYOUTS)[number];
/** what a layout this build does not know is drawn as. */
export const PROFILE_FALLBACK_LAYOUT: ProfileLayout = "bars";

/** one long table that holds the whole profile: a row per (key, dimension value). */
export interface ProfileTableSource {
  /** the key of a Parquet asset of the collection. */
  asset: string;
  /** the column holding the dimension value; absent = the dimension's own key. */
  dimensionColumn?: string;
  /** the column holding the value; absent = the asset's `atlas:value_column`, else `value`. */
  valueColumn?: string;
}

export interface ProfileSpec {
  /** the `cube:dimensions` key the profile runs across. */
  dimension: string;
  layout: ProfileLayout;
  /** the layout the hint asked for, when this build does not know it (it is then drawn as bars). */
  unknownLayout?: string;
  /** the value of the dimension that is the whole (a flower's centre, a reference line); never a point. */
  composite?: string;
  /** a heading of the hint's own; absent = the dimension's label. */
  title?: string;
  source?: ProfileTableSource;
  /** true when the spec was read from the `atlas:flower` alias, which keeps its own drawing rules. */
  alias?: true;
}

const str = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() ? v.trim() : undefined;

function parseOne(raw: unknown): ProfileSpec | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const dimension = str(o.dimension);
  if (!dimension) return null;
  const asked = str(o.layout);
  const known = (PROFILE_LAYOUTS as readonly string[]).includes(asked ?? "");
  const src = o.source as Record<string, unknown> | undefined;
  const asset = src && typeof src === "object" ? str(src.asset) : undefined;
  const composite = str(o.composite);
  const title = str(o.title);
  const dimensionColumn = asset ? str(src!.dimension_column) : undefined;
  const valueColumn = asset ? str(src!.value_column) : undefined;
  return {
    dimension,
    layout: known ? (asked as ProfileLayout) : PROFILE_FALLBACK_LAYOUT,
    ...(asked && !known ? { unknownLayout: asked } : {}),
    ...(composite ? { composite } : {}),
    ...(title ? { title } : {}),
    ...(asset
      ? {
          source: {
            asset,
            ...(dimensionColumn ? { dimensionColumn } : {}),
            ...(valueColumn ? { valueColumn } : {}),
          },
        }
      : {}),
  };
}

/**
 * The collection's own `atlas:profile` hints (one object, or a list in panel order), or null when it declares
 * none usable. An entry without a `dimension` is dropped; an entry whose `layout` is absent or unknown is kept
 * and drawn as bars (`unknownLayout` says what was asked). The registry's parser: the `atlas:flower` alias is
 * NOT read here (it is its own registered hook), see `profilesOf`.
 */
export function parseProfileHint(
  collection: StacCollection | null | undefined,
): ProfileSpec[] | null {
  const raw = collection?.[PROFILE_HOOK];
  if (raw === undefined || raw === null) return null;
  const specs = (Array.isArray(raw) ? raw : [raw])
    .map(parseOne)
    .filter((s): s is ProfileSpec => s !== null);
  return specs.length > 0 ? specs : null;
}

/**
 * Every profile the collection asks for: its `atlas:profile` hints, else its `atlas:flower` as one profile with
 * `layout: "flower"` (the alias), else none. A collection that writes both is read by `atlas:profile` (an older
 * build of the atlas keeps reading `atlas:flower`).
 */
export function profilesOf(collection: StacCollection | null | undefined): ProfileSpec[] {
  const own = parseProfileHint(collection);
  if (own) return own;
  const flower = flowerSpecOf(collection);
  return flower
    ? [{ dimension: flower.dimension, layout: "flower", composite: flower.composite, alias: true }]
    : [];
}

// ---- the siblings: one Item per value of the dimension ---------------------------------------------

export interface ProfileSibling {
  value: string;
  label: string;
  /** the Item at this value of the dimension for the current other selections; null = none published. */
  item: StacItem | null;
}

/** the dimension of `spec` in the collection's cube, or null when the cube has none of that key. */
export function profileDimension(
  spec: ProfileSpec,
  collection: StacCollection | null,
  items: readonly StacItem[],
): DimSpec | null {
  return dimsOf(collection, items).find((d) => d.key === spec.dimension) ?? null;
}

/** one sibling per value of the profile's dimension (the composite included), in the cube's order. */
export function profileSiblings(
  dim: DimSpec,
  items: readonly StacItem[],
  selected: Readonly<Record<string, string>>,
): ProfileSibling[] {
  return dim.values.map((v) => ({
    value: v.value,
    label: v.label,
    item: resolveItem(items, { ...selected, [dim.key]: v.value }),
  }));
}

// ---- the view --------------------------------------------------------------------------------------

export interface ProfilePoint {
  /** the dimension value. */
  key: string;
  label: string;
  /** the value at the clicked place; null = no data. */
  value: number | null;
  /** why a null value is null ("(not in AquaMaps)"); absent = "No data". */
  note?: string;
  /** true for the value of the Item on the map. */
  current: boolean;
  /** the `--cat-*` token a flower petal is drawn with (never a resolved colour). */
  color: string;
}

export interface ProfileView {
  spec: ProfileSpec;
  /** the heading: the hint's `title`, else the dimension's label ("Month"). */
  title: string;
  /** the labels of the OTHER dimensions' current values, " · "-joined: what the profile is of. */
  subject: string;
  /** one per value of the dimension except the composite, in the cube's order. */
  points: ProfilePoint[];
  /** the whole: the composite Item's own value, or for a flower without one the mean of its petals. */
  composite: { label: string; value: number | null; derived: boolean } | null;
  /** true while some value has not been read yet (its point is null meanwhile). */
  loading: boolean;
}

/** the mean of the finite values, or null when there is none. */
export function meanOf(values: readonly (number | null)[]): number | null {
  const v = values.filter((x): x is number => typeof x === "number" && Number.isFinite(x));
  return v.length === 0 ? null : v.reduce((a, b) => a + b, 0) / v.length;
}

/**
 * The profile of one clicked place. `valueOf(sibling)` answers the sibling's value there: a number, `null` for no
 * data, or `undefined` when it has not been read yet (the view is then `loading`). An Item marked `atlas:absent`
 * is never asked: its point is null with its note (absent, not zero). `null` when the dimension is not in the
 * cube.
 */
export function profileViewOf(args: {
  spec: ProfileSpec;
  collection: StacCollection | null;
  items: readonly StacItem[];
  selected: Readonly<Record<string, string>>;
  valueOf: (sibling: ProfileSibling) => number | null | undefined;
}): ProfileView | null {
  const { spec, collection, items, selected, valueOf } = args;
  const dims = dimsOf(collection, items);
  const dim = dims.find((d) => d.key === spec.dimension);
  if (!dim) return null;
  let loading = false;
  const read = (s: ProfileSibling): number | null => {
    const v = valueOf(s);
    if (v === undefined) {
      loading = true;
      return null;
    }
    return typeof v === "number" && Number.isFinite(v) ? v : null;
  };
  const siblings = profileSiblings(dim, items, selected);
  const points: ProfilePoint[] = siblings
    .filter((s) => s.value !== spec.composite)
    .map((s) => {
      const base = {
        key: s.value,
        label: s.label,
        current: selected[spec.dimension] === s.value,
        color: flowerColorFor(s.value),
      };
      if (s.item?.properties?.["atlas:absent"] === true) {
        const own = s.item.properties["atlas:absent_note"];
        const note = typeof own === "string" && own.trim() ? own.trim() : ABSENT_NOTE;
        return { ...base, value: null, note };
      }
      return { ...base, value: read(s) };
    });
  const whole = spec.composite ? siblings.find((s) => s.value === spec.composite) : undefined;
  const composite = whole
    ? { label: whole.label, value: read(whole), derived: false }
    : spec.layout === "flower"
      ? { label: "Mean", value: meanOf(points.map((p) => p.value)), derived: true }
      : null;
  const subject = dims
    .filter((d) => d.key !== spec.dimension)
    .map((d) => d.values.find((v) => v.value === selected[d.key])?.label ?? selected[d.key])
    .filter((s): s is string => typeof s === "string" && s !== "")
    .join(" · ");
  return { spec, title: spec.title ?? dim.label, subject, points, composite, loading };
}

/** the scale the flower component draws: scores of 0 to 100. */
export const FLOWER_SCALE_TOP = 100;

/**
 * The top of the declared range a flower's values are rescaled FROM, or null when they are drawn as they are.
 * The flower draws scores of 0-100 (one decimal, a whole number at the centre), so an `atlas:profile` flower
 * over another declared range (a probability of 0-1) is drawn as percent of that range's top. The `atlas:flower`
 * alias is never rescaled (it draws what it always drew), nor is a profile without a declared range.
 */
export function flowerRescaleTop(
  spec: ProfileSpec,
  declared: readonly [number, number] | null | undefined,
): number | null {
  if (spec.alias || !declared) return null;
  const top = declared[1];
  return Number.isFinite(top) && top > 0 && top !== FLOWER_SCALE_TOP ? top : null;
}

/**
 * The view as the flower component takes it: one component per point, the composite at the centre. With
 * `rescaleTop` (see `flowerRescaleTop`) every value is given as percent of it.
 */
export function flowerInputsOf(
  view: ProfileView,
  rescaleTop: number | null = null,
): {
  components: FlowerComponentInput[];
  center: number | null;
  compositeLabel: string;
} {
  const scaled = (v: number | null): number | null =>
    v === null || rescaleTop === null ? v : (v / rescaleTop) * FLOWER_SCALE_TOP;
  return {
    components: view.points.map((p) => ({
      key: p.key,
      label: p.label,
      color: p.color,
      score: scaled(p.value),
      ...(p.note ? { note: p.note } : {}),
    })),
    center: scaled(view.composite?.value ?? null),
    compositeLabel: view.composite?.label ?? "",
  };
}

/** the [min, max] a chart of `view` spans: the declared range when given, widened to hold every value. */
export function profileDomain(
  view: ProfileView,
  declared: readonly [number, number] | null = null,
): [number, number] {
  const vals = [...view.points.map((p) => p.value), view.composite?.value ?? null].filter(
    (v): v is number => typeof v === "number" && Number.isFinite(v),
  );
  let lo = declared ? declared[0] : Math.min(0, ...vals);
  let hi = declared ? declared[1] : Math.max(...vals, 0);
  for (const v of vals) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return hi > lo ? [lo, hi] : [lo, lo + 1];
}

// ---- the table source ------------------------------------------------------------------------------

/**
 * The 1-based, row-major cell index of a position on a north-up raster grid (the numbering of the existing
 * `atlas:cell_species.grid`, and of terra's `cellFromXY`), from the projection extension's `proj:shape`
 * `[rows, cols]` and `proj:transform` `[xres, 0, x0, 0, -yres, y0]`. null outside the grid, or for a rotated or
 * malformed transform.
 */
export function gridCellOf(
  lon: number,
  lat: number,
  shape: unknown,
  transform: unknown,
): number | null {
  if (
    !Array.isArray(shape) ||
    shape.length < 2 ||
    !Array.isArray(transform) ||
    transform.length < 6
  )
    return null;
  const [nrow, ncol] = shape as number[];
  const [xres, rx, x0, ry, yres, y0] = transform as number[];
  const nums = [nrow, ncol, xres, rx, x0, ry, yres, y0];
  if (!nums.every((n) => typeof n === "number" && Number.isFinite(n))) return null;
  if (rx !== 0 || ry !== 0 || xres <= 0 || yres >= 0) return null;
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null;
  const col = Math.floor((lon - x0) / xres + 1e-9);
  const row = Math.floor((lat - y0) / yres + 1e-9);
  if (col < 0 || col >= ncol || row < 0 || row >= nrow) return null;
  return row * ncol + col + 1;
}

/** the grid of a COG asset (`proj:shape`, `proj:transform`), for `gridCellOf`; null when it states none. */
export function assetGridOf(asset: StacAsset | null | undefined): {
  shape: number[];
  transform: number[];
} | null {
  const shape = asset?.["proj:shape"];
  const transform = asset?.["proj:transform"];
  return Array.isArray(shape) && Array.isArray(transform)
    ? { shape: shape as number[], transform: transform as number[] }
    : null;
}

const num = (v: unknown): number | null => {
  if (v === null || v === undefined) return null;
  const n = typeof v === "bigint" ? Number(v) : typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};

/**
 * The profile of one key out of a long table: the rows whose `keyColumn` equals `key` and whose column for
 * every OTHER dimension (when the table has one of that name) equals the current selection, as dimension value
 * -> value. A dimension value with no row is absent from the map (no data); a null value stays null.
 */
export function profileFromRows(
  rows: readonly Record<string, unknown>[],
  opts: {
    key: number | string;
    keyColumn: string;
    dimensionColumn: string;
    valueColumn: string;
    /** the current value of every other dimension, by dimension key. */
    others?: Readonly<Record<string, string>>;
  },
): Map<string, number | null> {
  const out = new Map<string, number | null>();
  const others = Object.entries(opts.others ?? {}).filter(([k]) => k !== opts.dimensionColumn);
  const want = String(opts.key);
  for (const row of rows) {
    const k = row[opts.keyColumn];
    if (k === null || k === undefined || String(k) !== want) continue;
    if (!others.every(([col, v]) => !(col in row) || String(row[col]) === v)) continue;
    const d = row[opts.dimensionColumn];
    if (d === null || d === undefined) continue;
    out.set(String(d), num(row[opts.valueColumn]));
  }
  return out;
}

/** a one-line reading of the profile for a screen reader: "Month, Present: Jan 0.12, Feb 0.18, ...". */
export function profileSummary(view: ProfileView, format: (v: number) => string): string {
  const head = [view.title, view.subject].filter(Boolean).join(", ");
  const parts = view.points.map(
    (p) => `${p.label} ${p.value === null ? (p.note ?? "no data") : format(p.value)}`,
  );
  const whole = view.composite
    ? `; ${view.composite.label} ${view.composite.value === null ? "no data" : format(view.composite.value)}`
    : "";
  return `${head}: ${parts.join(", ")}${whole}`;
}

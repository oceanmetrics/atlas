// Predictor inspection (stac-sdm 1.1, README "Predictor Object"): where a clicked pixel sits on each predictor's
// response curve, in the manner of the "explain" tool of the Maxent desktop program.
//
//   predictorReadOf   which file and band holds a predictor's value for THIS Item, or why the viewer cannot read
//                     it. This build reads a `static` predictor (one layer) and a `climatology` at the step of the
//                     Item's `sdm:month` or `sdm:season`; a `dynamic` predictor, a data-cube variable and a link
//                     to a STAC document are described by the spec and not read yet: their curve is drawn without
//                     a marker, with the reason.
//   markerOnCurve     the marker of a read value on a response curve: x = the value, y = the response there
//                     (linear between the curve's points), never extrapolated beyond the curve.
//
// Pure: the read itself is the app's COG point reader (`raster/cogPoint.ts`), wired by the panel.
import { isCogAsset } from "../catalog/assets";
import { resolveHref } from "../catalog/base";
import { assetUrl } from "../catalog/load";
import type { StacAsset, StacCollection, StacItem } from "../catalog/types";
import type { ResponseCurve } from "./bundle";
import type { Predictor } from "./diagnostics";
import { primaryDataKey } from "./uncertainty";

/** the order of the bands of a seasonal climatology (the closed `sdm:season` vocabulary, in calendar order). */
export const SEASON_ORDER = ["winter", "spring", "summer", "fall"] as const;

export type PredictorRead =
  | {
      kind: "read";
      /** the absolute URL of the cloud-optimized GeoTIFF. */
      url: string;
      /** the 1-based band holding the value for this Item. */
      band: number;
      /** what chose the band, for the caption ("the layer of July"). */
      step: { by: "single" } | { by: "month"; month: number } | { by: "season"; season: string };
    }
  | { kind: "none"; reason: string };

const none = (reason: string): PredictorRead => ({ kind: "none", reason });

/** an Item field that the spec puts on the Item or on its data asset: the property, else the drawn data asset's. */
function stepField(item: StacItem | null, name: "sdm:month" | "sdm:season"): unknown {
  const own = item?.properties?.[name];
  if (own !== undefined && own !== null) return own;
  const key = primaryDataKey(item);
  return key ? item?.assets?.[key]?.[name] : undefined;
}

/** how many bands an asset declares (`raster:bands`, else STAC 1.1 `bands`); null when it does not say. */
function bandCount(asset: StacAsset | null): number | null {
  const bands = asset?.["raster:bands"] ?? asset?.["bands"];
  return Array.isArray(bands) && bands.length > 0 ? bands.length : null;
}

/** the file a predictor's surface is in: its `asset` (of the Item, else the Collection), else its `href`. */
function surfaceOf(
  p: Predictor,
  item: StacItem | null,
  collection: StacCollection | null,
): { url: string; asset: StacAsset | null } | { reason: string } {
  if (p.asset) {
    for (const owner of [item, collection]) {
      const asset = owner?.assets?.[p.asset];
      if (!owner || !asset) continue;
      const url = assetUrl(owner, asset);
      if (!url) continue;
      if (!isCogAsset(asset))
        return { reason: "Its surface is not a cloud-optimized GeoTIFF, so it is not read here." };
      return { url, asset };
    }
    return { reason: `Its asset "${p.asset}" is not in this layer or its collection.` };
  }
  if (p.href) {
    const owner = item ?? collection;
    const from = typeof owner?.["atlas:url"] === "string" ? (owner["atlas:url"] as string) : null;
    const url = from ? resolveHref(from, p.href) : /^https?:\/\//.test(p.href) ? p.href : null;
    if (!url) return { reason: "Its link could not be resolved." };
    if (!/\.tiff?$/i.test(new URL(url).pathname))
      return {
        reason: "Its surface is linked as a STAC document, which this viewer does not read yet.",
      };
    return { url, asset: null };
  }
  return { reason: "No surface is linked for it." };
}

/** how the viewer reads `p` at a point for `item`, or why it does not. */
export function predictorReadOf(
  p: Predictor,
  item: StacItem | null,
  collection: StacCollection | null,
): PredictorRead {
  if (p.temporal === "dynamic")
    return none(
      "It changes through time; this viewer reads static and climatological predictors only.",
    );
  if (p.variable) return none("It is a data-cube variable, which this viewer does not read yet.");
  const surface = surfaceOf(p, item, collection);
  if ("reason" in surface) return none(surface.reason);
  const { url, asset } = surface;
  const n = bandCount(asset);
  if (p.temporal !== "climatology") return { kind: "read", url, band: 1, step: { by: "single" } };

  // a climatology is read at the step that matches the prediction
  const month = stepField(item, "sdm:month");
  if (typeof month === "number" && Number.isInteger(month) && month >= 1 && month <= 12) {
    if (n === 1) return { kind: "read", url, band: 1, step: { by: "single" } };
    if (n !== null && n < 12)
      return none(`It is a climatology of ${n} layers, which does not have one per month.`);
    return { kind: "read", url, band: month, step: { by: "month", month } };
  }
  const season = stepField(item, "sdm:season");
  const s = typeof season === "string" ? SEASON_ORDER.indexOf(season as never) : -1;
  if (s >= 0) {
    if (n === 1) return { kind: "read", url, band: 1, step: { by: "single" } };
    if (n !== null && n !== 4)
      return none(`It is a climatology of ${n} layers, which does not have one per season.`);
    return { kind: "read", url, band: s + 1, step: { by: "season", season: season as string } };
  }
  if (n === 1) return { kind: "read", url, band: 1, step: { by: "single" } };
  return none(
    "It is a climatology, and this layer does not say which month or season it predicts.",
  );
}

/** the value of the planned band out of an all-band point read; null for nodata, a missing band or no read. */
export function predictorValue(
  read: Extract<PredictorRead, { kind: "read" }>,
  values: readonly (number | null)[] | null,
): number | null {
  const v = values?.[read.band - 1];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

export interface CurveMarker {
  /** where the marker stands on the x axis: the value, held at the curve's first or last x when it lies beyond
   * it; for a categorical curve the index of the matching category. */
  x: number;
  /** the response there; null when the value is beyond the curve, or the curve has no estimate around it. */
  y: number | null;
  /** `inside` the curve's x range, or `below` / `above` it (the model then extrapolates at this place). */
  position: "inside" | "below" | "above";
}

/**
 * The marker of `value` on `curve`. A numeric curve interpolates linearly between the two points around the
 * value (y null when either has no estimate); a value outside the curve's range is held at the nearer end with
 * no y, never extrapolated. A categorical curve marks the category whose label equals the value as text. null
 * for a value that is not a number, or a category the curve does not list.
 */
export function markerOnCurve(curve: ResponseCurve, value: number | null): CurveMarker | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  if (curve.categorical) {
    const i = curve.x.findIndex((label) => String(label) === String(value));
    return i < 0 ? null : { x: i, y: curve.y[i] ?? null, position: "inside" };
  }
  const xs = curve.x as number[];
  const first = xs[0];
  const last = xs[xs.length - 1];
  if (value < first) return { x: first, y: null, position: "below" };
  if (value > last) return { x: last, y: null, position: "above" };
  for (let i = 0; i < xs.length; i++) {
    if (xs[i] === value) return { x: value, y: curve.y[i] ?? null, position: "inside" };
    if (xs[i] > value) {
      const y0 = curve.y[i - 1];
      const y1 = curve.y[i];
      if (y0 === null || y1 === null || y0 === undefined || y1 === undefined)
        return { x: value, y: null, position: "inside" };
      const t = (value - xs[i - 1]) / (xs[i] - xs[i - 1]);
      return { x: value, y: y0 + t * (y1 - y0), position: "inside" };
    }
  }
  return { x: value, y: null, position: "inside" };
}

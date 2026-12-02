// Which uncertainty surface belongs to which prediction surface, from `sdm:` alone (stac-sdm 1.1, README
// "Uncertainty assets"). An asset with role `uncertainty` pairs with a data asset of THE SAME Item by, in order:
//
//   1. `sdm:of`: the key of the data asset;
//   2. else the Item's one data asset;
//   3. else the data asset with the same `sdm:month` or `sdm:season`.
//
// The atlas writes two renditions of every surface (the EPSG:4326 original the numbers are read from, and an
// EPSG:3857 copy with the extra role `visual` that the browser draws). A rendition is not a second surface: the
// "one data asset" of rule 2 is counted without the `visual` copies when an original exists, and an uncertainty
// asset's own `visual` copy travels with it.
//
// `uncertaintyViewItem` then makes the Item the rest of the lens already knows how to draw: the uncertainty
// assets take the `data` role, so the same renderer, legend (the band's STAC statistics) and point read apply.
// Nothing here is collection-specific and nothing reads an `atlas:` field to decide the pairing.
import { isCogAsset } from "../catalog/assets";
import type { StacAsset, StacItem } from "../catalog/types";

/** the closed vocabulary of `sdm:uncertainty_type`, with the words a viewer shows. */
export const UNCERTAINTY_LABELS: Readonly<Record<string, { short: string; long: string }>> = {
  se: { short: "SE", long: "Standard error" },
  sd: { short: "SD", long: "Standard deviation" },
  cv: { short: "CV", long: "Coefficient of variation" },
  ci_lower: { short: "CI lower", long: "Lower bound of the interval" },
  ci_upper: { short: "CI upper", long: "Upper bound of the interval" },
  quantile: { short: "Quantile", long: "Quantile of the predictive distribution" },
  range: { short: "Range", long: "Range across models, runs or scenarios" },
};

const hasRole = (a: StacAsset, role: string): boolean =>
  Array.isArray(a.roles) && a.roles.includes(role);
const isVisual = (a: StacAsset): boolean => hasRole(a, "visual");

/** the Item's prediction surfaces: its `data` assets, a `visual` rendition left out when an original exists. */
export function dataAssetKeys(item: StacItem | null): string[] {
  const data = Object.entries(item?.assets ?? {}).filter(([, a]) => hasRole(a, "data"));
  const originals = data.filter(([, a]) => !isVisual(a));
  return (originals.length > 0 ? originals : data).map(([k]) => k);
}

/** the key of the data asset `asset` (an uncertainty asset of `item`) qualifies, or null when the rules leave
 * it unpaired (an `sdm:of` naming no data asset; several data assets and no matching month or season). */
export function pairedDataKey(item: StacItem, asset: StacAsset): string | null {
  const assets = item.assets ?? {};
  const of = asset["sdm:of"];
  if (typeof of === "string" && of) {
    return assets[of] && hasRole(assets[of], "data") ? of : null;
  }
  const data = dataAssetKeys(item);
  if (data.length === 1) return data[0];
  for (const field of ["sdm:month", "sdm:season"] as const) {
    const v = asset[field];
    if (v === undefined || v === null) continue;
    const same = data.filter((k) => assets[k][field] === v);
    if (same.length === 1) return same[0];
  }
  return null;
}

export interface UncertaintyOption {
  /** the asset key of the uncertainty surface (the original, not its `visual` copy): the `unc=` token. */
  key: string;
  /** `sdm:uncertainty_type`; null when the asset does not say. */
  type: string | null;
  /** the short label of a toggle ("SD"); the asset's own title when the type is unknown. */
  label: string;
  /** the long form ("Standard deviation"), for a tooltip and the legend. */
  title: string;
  /** the data asset it qualifies. */
  of: string;
  /** the key of its `visual` (EPSG:3857) rendition, when the Item has one. */
  visualKey: string | null;
}

/** the data asset the lens draws: the Item's first data original that is a cloud-optimized GeoTIFF or a values
 * table (the same asset `rasterAssetOf` / `valuesAssetOf` pick), else its first data asset. */
export function primaryDataKey(item: StacItem | null): string | null {
  const keys = dataAssetKeys(item);
  const assets = item?.assets ?? {};
  return keys.find((k) => isCogAsset(assets[k])) ?? keys[0] ?? null;
}

/**
 * The uncertainty surfaces offered beside the Item's drawn surface: every `uncertainty` asset that pairs with
 * `primaryDataKey(item)` by the rules above, in asset order, one per surface (a `visual` copy is folded into its
 * original: same `sdm:uncertainty_type` and pairing). Empty when the Item declares none.
 */
export function uncertaintyOptionsOf(item: StacItem | null): UncertaintyOption[] {
  const primary = primaryDataKey(item);
  if (!item || !primary) return [];
  const paired = Object.entries(item.assets ?? {}).filter(
    ([, a]) => hasRole(a, "uncertainty") && pairedDataKey(item, a) === primary,
  );
  const typeOf = (a: StacAsset): string | null => {
    const t = a["sdm:uncertainty_type"];
    return typeof t === "string" && t ? t : null;
  };
  const originals = paired.filter(([, a]) => !isVisual(a));
  const base = originals.length > 0 ? originals : paired;
  return base.map(([key, a]) => {
    const type = typeOf(a);
    const words = type ? UNCERTAINTY_LABELS[type] : undefined;
    const visual = paired.find(([k, v]) => k !== key && isVisual(v) && typeOf(v) === type);
    const own = typeof a.title === "string" && a.title.trim() ? a.title.trim() : null;
    return {
      key,
      type,
      label: words?.short ?? own ?? "Uncertainty",
      title: own ?? words?.long ?? "Uncertainty",
      of: primary,
      visualKey: visual ? visual[0] : null,
    };
  });
}

/**
 * `item` as the Item of its uncertainty surface `option`: the uncertainty original and its `visual` copy carry
 * the `data` role (so the lens's own asset pickers find them), every other data or uncertainty asset is left
 * out, and the Item's declared value range (the range of the PREDICTION) is dropped: the legend spans the
 * uncertainty band's own STAC statistics, given as the asset's `atlas:rescale` when it states none itself. The response type says `uncertainty`; a coefficient of variation has
 * no unit of the prediction's. The id is unchanged: it is still the same Item of the collection.
 */
export function uncertaintyViewItem(item: StacItem, option: UncertaintyOption): StacItem {
  // the display range: the uncertainty band's own published statistics, as the asset's `atlas:rescale` (never as
  // the Item's `atlas:value_range`, which also declares every value outside it to be no data)
  const own = item.assets?.[option.key];
  const bidx = typeof own?.["atlas:bidx"] === "number" ? (own["atlas:bidx"] as number) : 1;
  const bands = (own?.["raster:bands"] ?? own?.["bands"]) as
    { statistics?: { minimum?: unknown; maximum?: unknown } }[] | undefined;
  const st = Array.isArray(bands) ? bands[bidx - 1]?.statistics : undefined;
  const range: [number, number] | null =
    typeof st?.minimum === "number" &&
    typeof st?.maximum === "number" &&
    Number.isFinite(st.minimum) &&
    Number.isFinite(st.maximum) &&
    st.maximum > st.minimum
      ? [st.minimum, st.maximum]
      : null;
  const shown = (a: StacAsset, roles: string[]): StacAsset => ({
    ...a,
    roles,
    ...(range && a["atlas:rescale"] === undefined ? { "atlas:rescale": range } : {}),
  });
  const assets: Record<string, StacAsset> = {};
  for (const [key, a] of Object.entries(item.assets ?? {})) {
    if (key === option.key) assets[key] = shown(a, ["data"]);
    else if (key === option.visualKey) assets[key] = shown(a, ["data", "visual"]);
    else if (!hasRole(a, "data") && !hasRole(a, "uncertainty")) assets[key] = a;
  }
  const properties = { ...item.properties };
  delete properties["atlas:value_range"];
  delete properties["sdm:value_range"];
  properties["sdm:response_type"] = "uncertainty";
  if (option.type === "cv") properties["sdm:value_unit"] = "unitless";
  const title = typeof properties.title === "string" ? properties.title.trim() : "";
  if (title) properties.title = `${title} (${option.title.toLowerCase()})`;
  return { ...item, properties, assets };
}

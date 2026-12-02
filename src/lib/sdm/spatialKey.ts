// `sdm:spatial_key` (stac-sdm 1.1): the identifier column of a table with no geometry column, and where the
// geometry comes from. The atlas wrote the column as `atlas:key_column` before the spec had a field for it; both
// are read, `sdm:` first, and the old name alone leaves a console note (`catalog/deprecated.ts`).
//
// The VALUE column of such a table has no `sdm:` field yet (a known gap of 1.1.0): `atlas:value_column` stays.
import { noteDeprecated } from "../catalog/deprecated";
import type { StacAsset } from "../catalog/types";

export interface SpatialKey {
  column: string;
  /** `h3`, `s2`, `places`, `grid` (open vocabulary); absent = not said. */
  scheme?: string;
  resolution?: number;
  /** where the geometries live, as written (relative to the document that lists the asset). */
  href?: string;
}

const str = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() ? v.trim() : undefined;

/** the asset's `sdm:spatial_key`, or null when it has none (or one without a `column`). */
export function spatialKeyOf(asset: StacAsset | null | undefined): SpatialKey | null {
  const k = asset?.["sdm:spatial_key"];
  if (!k || typeof k !== "object" || Array.isArray(k)) return null;
  const o = k as Record<string, unknown>;
  const column = str(o.column);
  if (!column) return null;
  const scheme = str(o.scheme);
  const href = str(o.href);
  const res = o.resolution;
  return {
    column,
    ...(scheme ? { scheme } : {}),
    ...(typeof res === "number" && Number.isInteger(res) ? { resolution: res } : {}),
    ...(href ? { href } : {}),
  };
}

/**
 * The join key column of a keyed table asset: `sdm:spatial_key.column`, else the old `atlas:key_column` (with a
 * deprecation note), else `fallback`.
 */
export function keyColumnOf(
  asset: StacAsset | null | undefined,
  fallback: string,
  log?: (message: string) => void,
): string {
  const key = spatialKeyOf(asset);
  if (key) return key.column;
  const old = str(asset?.["atlas:key_column"]);
  if (old) {
    noteDeprecated("atlas:key_column", log);
    return old;
  }
  return fallback;
}

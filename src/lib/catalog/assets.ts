// Which asset of an Item/Collection plays which role in the lens: the hex-grid PMTiles, the Parquet
// values column, a cloud-optimized GeoTIFF, the collection's MapLibre style. Pure lookups over the
// STAC objects; every URL is resolved against the document that lists the asset (`assetUrl`).
import { keyColumnOf } from "../sdm/spatialKey";
import { assetUrl } from "./load";
import type { StacAsset, StacCollection, StacItem } from "./types";

export const PMTILES_TYPE = "application/vnd.pmtiles";
export const PARQUET_TYPE = "application/vnd.apache.parquet";
/** `image/tiff; application=geotiff; profile=cloud-optimized` (parameter order/spacing varies). */
const COG_TYPE_RE = /^image\/tiff\b.*cloud-optimized/i;

export function isCogAsset(asset: StacAsset): boolean {
  return typeof asset.type === "string" && COG_TYPE_RE.test(asset.type);
}

export interface HexAsset {
  url: string;
  /** the vector layer inside the archive. */
  layer: string;
  /** the feature id property `promoteId` promotes (`FID`). */
  idField: string;
}

/** the PMTiles hex grid: the item's own `hex` asset, else the collection's (a collection-level
 * asset shared by every item). `null` when neither lists one. */
export function hexAssetOf(
  item: StacItem | null,
  collection: StacCollection | null,
): HexAsset | null {
  const candidates: [StacAsset | undefined, StacItem | StacCollection | null][] = [
    [item?.assets?.hex, item],
    [collection?.assets?.hex, collection],
  ];
  for (const [asset, owner] of candidates) {
    if (!asset || !owner) continue;
    const url = assetUrl(owner, asset);
    if (!url) continue;
    return {
      url,
      layer: asset["pmtiles:layers"]?.[0] ?? "hex",
      idField: asset["atlas:id_field"] ?? "FID",
    };
  }
  return null;
}

export interface ValuesAsset {
  url: string;
  /** the join key column (`FID`). */
  keyColumn: string;
  /** the column of the (wide) table holding this item's values. */
  valueColumn: string;
}

/** the Parquet `values` asset of an item: `FID` + the item's own value column. `null` when the item
 * lists none or names no value column (`atlas:value_column`: stac-sdm 1.1 has no field for the value column of
 * a keyed table yet, so this one stays an `atlas:` field). */
export function valuesAssetOf(item: StacItem | null): ValuesAsset | null {
  const asset = item?.assets?.values;
  if (!item || !asset) return null;
  const url = assetUrl(item, asset);
  const valueColumn = asset["atlas:value_column"];
  if (!url || typeof valueColumn !== "string" || valueColumn.length === 0) return null;
  // the key column: `sdm:spatial_key.column` (stac-sdm 1.1), else the older `atlas:key_column`, else `FID`
  return { url, keyColumn: keyColumnOf(asset, "FID"), valueColumn };
}

export interface RasterAsset {
  url: string;
  /** the 1-based band of a multi-band COG (`atlas:bidx`); absent = band 1. */
  bidx?: number;
  /** a named titiler colormap (`atlas:colormap`); absent = the default ramp. */
  colormap?: string;
  /** `[min, max]` or `"auto"` (`atlas:rescale`); absent = the item's own value range. */
  rescale?: [number, number] | "auto";
  /** the band's nodata value (`raster:bands[bidx - 1].nodata`, else the STAC 1.1 core `bands[bidx - 1].nodata`),
   * when the asset declares a finite one. */
  nodata?: number;
}

function rescaleOf(v: unknown): [number, number] | "auto" | undefined {
  if (v === "auto") return "auto";
  if (
    Array.isArray(v) &&
    v.length === 2 &&
    typeof v[0] === "number" &&
    typeof v[1] === "number" &&
    Number.isFinite(v[0]) &&
    Number.isFinite(v[1])
  ) {
    return [v[0], v[1]];
  }
  return undefined;
}

/** an asset's own `proj:code`, else the item's. */
const projOf = (a: StacAsset, item: StacItem): unknown =>
  a["proj:code"] ?? item.properties?.["proj:code"];

/** the item's cloud-optimized GeoTIFF (preferring a `data`-role asset that is NOT the EPSG:3857 copy), with the
 * band / colormap / rescale the asset names (`atlas:bidx|colormap|rescale`): the original the values are read
 * from, the download offers and titiler draws. A browser-drawn item draws its `cog_3857` copy instead
 * (`raster/cog.ts`). */
export function rasterAssetOf(item: StacItem | null): RasterAsset | null {
  if (!item) return null;
  const cogs = Object.values(item.assets ?? {}).filter(isCogAsset);
  const data = cogs.filter((a) => a.roles?.includes("data"));
  const asset =
    data.find((a) => projOf(a, item) !== "EPSG:3857") ??
    data[0] ??
    cogs.find((a) => projOf(a, item) !== "EPSG:3857") ??
    cogs[0];
  if (!asset) return null;
  const url = assetUrl(item, asset);
  if (!url) return null;
  const bidx = asset["atlas:bidx"];
  const colormap = asset["atlas:colormap"];
  const rescale = rescaleOf(asset["atlas:rescale"]);
  const band = typeof bidx === "number" && Number.isInteger(bidx) && bidx >= 1 ? bidx : 1;
  // `raster:bands` (raster 1.1) when the asset has it, else the STAC 1.1 core `bands` (the AquaMaps assets)
  const bands = (asset["raster:bands"] ?? asset["bands"]) as { nodata?: unknown }[] | undefined;
  const nodata = Array.isArray(bands) ? bands[band - 1]?.nodata : undefined;
  return {
    url,
    ...(band > 1 || bidx === 1 ? { bidx: band } : {}),
    ...(typeof colormap === "string" && colormap ? { colormap } : {}),
    ...(rescale ? { rescale } : {}),
    ...(typeof nodata === "number" && Number.isFinite(nodata) ? { nodata } : {}),
  };
}

export interface RangeAsset {
  url: string;
  /** the vector layer inside the archive. */
  layer: string;
  /** the feature property that carries the model id (`mdl_key`). */
  keyProperty: string;
  /** the model id to show: only features with this value are drawn. */
  key: string;
}

/** a vector RANGE the item draws as a fill: its `data` PMTiles asset with a layer name and the
 * `atlas:key` of the model (the v7 range-only taxon shards). The collection's own hex grid is not
 * this (that asset is `hex`, and the Parquet `values` column paints it). `null` for none. */
export function rangeAssetOf(item: StacItem | null): RangeAsset | null {
  const asset = item?.assets?.data;
  if (!item || !asset || asset.type !== PMTILES_TYPE) return null;
  const url = assetUrl(item, asset);
  const layer = asset["pmtiles:layers"]?.[0];
  const key = asset["atlas:key"];
  if (!url || !layer || typeof key !== "string" || !key) return null;
  const keyProperty = asset["atlas:key_property"];
  return {
    url,
    layer,
    keyProperty: typeof keyProperty === "string" && keyProperty ? keyProperty : "mdl_key",
    key,
  };
}

/** the collection's MapLibre style document (`styles/default.json`): the `style` asset, else a link
 * `rel: "style"`. `null` when it publishes none. */
export function styleUrlOf(collection: StacCollection | null): string | null {
  if (!collection) return null;
  const asset = collection.assets?.style;
  if (asset) return assetUrl(collection, asset);
  const link = collection.links.find((l) => l.rel === "style");
  return link ? assetUrl(collection, link) : null;
}

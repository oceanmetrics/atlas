// the storage host of this build, chosen ONCE (@oceanmetrics/catalog/storage): `data-om-storage` on <html> >
// `VITE_OM_STORAGE` > the package's DEFAULT_STORAGE_HOST (storage.oceanmetrics.io, the Worker over R2). Tiny and
// static-safe (the package module is pure, no dependency): catalog/base.ts and gazetteer/config.ts form their bases
// from it.
//
// The S3 bucket is retired (frozen, then deleted): a setting that names it (`s3`, `s3-virtual`, its urls) is NOT
// followed, the storage host is read instead, so no request of the app reaches S3. Its addresses remain only as
// `from` hosts of onStorage(): release tables and registry rows written before the freeze still name them.

import {
  resolveStorageHost,
  rewriteStorageUrls,
  S3_PATH_STYLE,
  S3_VIRTUAL_HOST,
  STORAGE_HOST,
  STORAGE_HOSTS,
  storageUrl,
} from "@oceanmetrics/catalog/storage";

/** the hosts no build reads: the retired S3 bucket, path-style and virtual-hosted. */
export const RETIRED_HOSTS: readonly string[] = [S3_PATH_STYLE, S3_VIRTUAL_HOST];

/** the host the settings choose (first well-formed one, else the package default), never a retired one:
 * a setting that names the S3 bucket reads the storage host. Pure. */
export function readHost(...settings: (string | undefined)[]): string {
  const host = resolveStorageHost(...settings);
  return RETIRED_HOSTS.includes(host) ? STORAGE_HOST : host;
}

/** the storage host of this build. */
export const STORAGE = readHost(
  typeof document !== "undefined" ? document.documentElement.dataset.omStorage : undefined,
  import.meta.env?.VITE_OM_STORAGE as string | undefined,
);

/** the url of a bucket key (or prefix) on {@link STORAGE}. */
export const store = (key: string): string => storageUrl(key, { host: STORAGE });

/** `url` moved onto {@link STORAGE} when it names any storage host (S3 path-style or virtual-hosted,
 * storage.oceanmetrics.io, the workers.dev preview); any other url unchanged (decision D7: MST release
 * tables are rebased at read, never rewritten). */
export const onStorage = (url: string): string =>
  rewriteStorageUrls(url, { from: Object.values(STORAGE_HOSTS), to: STORAGE });

/** a parsed JSON document (a STAC Catalog, Collection, Item or item index) with every string that names a
 * storage host moved onto {@link STORAGE}, as {@link onStorage} moves one url; a new value, the input is
 * left alone. The loader passes every document it reads through here (`catalog/load.ts`), so an absolute
 * href written before the S3 freeze (the COG of a restricted collection's Item, which titiler and the
 * point read fetch by that url) is requested from the storage host. */
export const docOnStorage = <T>(doc: T): T =>
  rewriteStorageUrls(doc, { from: Object.values(STORAGE_HOSTS), to: STORAGE });

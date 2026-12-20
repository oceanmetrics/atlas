// gazetteer/alias.ts -- the gazetteer's one sanctuary collection is `noaa_sanctuaries`, ids `ONMS:<CODE>`; the legacy
// collection `places`, ids `NMS:<CODE>`, held the same 18 places. A link written before the change (`#pl=p.NMS%3AFKNMS.`,
// `?ov=places`, `?ovp=places:NMS:FKNMS`, `?ovs=places:...`, `?filter=coll:places`) is read as the place it always meant:
// the URL parse (`state/codec.ts`) passes each key through here, so the rest of the app only ever sees canonical ids and
// slugs, and the next URL write says them. The rule itself is `@oceanmetrics/places/alias` (a module with no imports, so
// it is static-safe; the client proper stays lazy, tests/gazetteer/lazyImports.test.ts): never re-typed here. This file
// is in the first load of both instances, so it reads `#pl=` as text (the alias rewrites an id's prefix alone, and the
// `p.` token escapes `:` as `%3A`), never through the g1 codec (about 3 KB gzip that stays lazy).
import {
  LEGACY_SANCTUARIES_COLL,
  LEGACY_SANCTUARIES_PREFIX,
  SANCTUARIES_COLL,
  SANCTUARIES_PREFIX,
  canonicalColl,
  canonicalPlaceId,
} from "@oceanmetrics/places/alias";
import type { OvSubset, OvSubsets } from "./overlayUrl";

export { LEGACY_SANCTUARIES_COLL, SANCTUARIES_COLL, canonicalColl, canonicalPlaceId };

/** a `p.` token's start for an id prefix (`NMS:` -> `p.NMS%3A`: the token's id is percent-encoded, `:` as `%3A`) */
const tokenLead = (prefix: string) => `p.${prefix.replace(":", "%3A")}`;

/** `#pl=` with each gazetteer place's legacy id made canonical (`p.NMS%3AFKNMS.x` -> `p.ONMS%3AFKNMS.x`); every other token is kept byte for byte. */
export function canonicalPl(pl: string | undefined): string | undefined {
  const old = tokenLead(LEGACY_SANCTUARIES_PREFIX);
  return pl
    ?.split("~")
    .map((t) => (t.startsWith(old) ? tokenLead(SANCTUARIES_PREFIX) + t.slice(old.length) : t))
    .join("~");
}

/** `?ov=` with the legacy slug made canonical (once: `places,noaa_sanctuaries` is one collection). */
export const canonicalOv = (ov: readonly string[] | undefined): string[] | undefined =>
  ov && [...new Set(ov.map(canonicalColl))];

/** `?ovp=`/`?ovx=` keyed by canonical slugs, ids canonical; the canonical collection's own entry wins over the legacy one's. */
export function canonicalOvs(ovs: OvSubsets | undefined): OvSubsets | undefined {
  if (!ovs) return ovs;
  const out: Record<string, OvSubset> = {};
  for (const [slug, s] of Object.entries(ovs)) {
    const c = canonicalColl(slug);
    if (c !== slug && ovs[c]) continue;
    out[c] = { mode: s.mode, ids: [...new Set(s.ids.map(canonicalPlaceId))] };
  }
  return out;
}

/** `?ovs=` (raw, `[v1;]<slug>:<tokens>;...`) with the legacy slug's entry made canonical, the ids of its single places (`p<colour><id>`) too. */
export const canonicalOvStyle = (raw: string | undefined): string | undefined =>
  raw?.replace(
    new RegExp(`(^|;)${LEGACY_SANCTUARIES_COLL}:([^;]*)`, "g"),
    (_m, lead: string, body: string) =>
      `${lead}${SANCTUARIES_COLL}:${body.replace(/(^|,)(p[0-9a-fA-F]{6})([^,]*)/g, (_t, c: string, p: string, id: string) => c + p + canonicalPlaceId(id))}`,
  );

/** `?filter=coll:<slug>` (the h3 layer's collection filter) with the slug canonical; `places` (inside the Places list) is another filter. */
export const canonicalFilter = <T extends string>(f: T | undefined): T | undefined =>
  f?.startsWith("coll:") ? (`coll:${canonicalColl(f.slice(5))}` as T) : f;

/**
 * The manifest's rows with the legacy collection marked `unlisted` while the canonical one is published: the same 18
 * places are offered once (the picker, the Layers panel), and an old link that still names the legacy slug draws it.
 */
export function hideLegacyTwin<T extends { slug: string; access?: string }>(rows: T[]): T[] {
  if (!rows.some((r) => r.slug === SANCTUARIES_COLL)) return rows;
  return rows.map((r) =>
    r.slug === LEGACY_SANCTUARIES_COLL ? ({ ...r, access: "unlisted" } as T) : r,
  );
}

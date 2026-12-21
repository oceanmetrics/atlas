// gazetteer/resolve.ts -- turn a `p.` place_id token into geometry, and read the layer manifest and
// credits, through the @oceanmetrics/places client (npm). LAZY: this file (and with it hyparquet)
// is reached only by dynamic import() -- Places.svelte, the placesMap store and Report.svelte do it
// on first need; nothing in index.html's static graph imports it (size-budget forbids "hyparquet").
//
// The injectable `GazetteerClient` seam keeps the rules testable without a network: tests/gazetteer
// drives the REAL client against committed parquet fixtures served from a local HTTP
// server, and the store-level tests inject a stub.
import { analysisGeometry } from "../geo/analysisGeometry";
import { joinCutParts } from "../geo/antimeridian";
import { MAX_ID_CHARS, encodeName } from "../geo/placeCodec";
import { isAreaGeometry, type AreaGeometry } from "../geo/types";
import { sortPickRows, type PickRow, type PlacesClient } from "@oceanmetrics/places-ui";
import { createClient, groupHits } from "@oceanmetrics/places";
import type { IndexPlace, Layer, PlaceFeature, SearchOptions } from "@oceanmetrics/places";
import {
  LEGACY_SANCTUARIES_COLL,
  SANCTUARIES_COLL,
  canonicalPlaceId,
  hideLegacyTwin,
} from "./alias";
import {
  PLACES_SLUG,
  authorityOf,
  fallbackAttribution,
  gazetteerDataBase,
  isPlacesAuthority,
  joinCredits,
  toDataUrl,
} from "./config";

export type GazetteerErrorCode = "unreachable" | "not-found" | "not-area";

/** a failure with a sentence fit for a toast; the `p.` token is kept in the link regardless. */
export class GazetteerError extends Error {
  code: GazetteerErrorCode;
  constructor(code: GazetteerErrorCode, message: string) {
    super(message);
    this.name = "GazetteerError";
    this.code = code;
  }
}

/** a place feature; `collection` (client 0.1.2+) is optional here so a test stub need not carry it. */
export type AnyPlaceFeature = Omit<PlaceFeature, "collection"> & { collection?: string };

/** the slice of the client this module uses (injectable). */
export interface GazetteerClient {
  getPlace(id: string, opts?: { unwrap?: boolean; slug?: string }): Promise<AnyPlaceFeature | null>;
  listLayers(opts?: { refresh?: boolean }): Promise<Layer[]>;
  creditsFor(refs: string | string[], opts?: { html?: boolean }): Promise<string>;
}

/** the search slice of the client (separate so a test stub of the rest need not carry it). */
export interface GazetteerSearcher {
  search(q: string, opts?: SearchOptions): Promise<IndexPlace[]>;
}

let shared: GazetteerClient | null = null;

/** the process-wide client on the configured base (one footer read per parquet, cached). */
export function gazetteerClient(): GazetteerClient {
  return (shared ??= createClient({ base: gazetteerDataBase() }));
}

/** the same client as the place picker reads it (`<om-place-picker>`'s `client`: the manifest, the index, the
 * search and its total), so the picker and the app share one manifest and one index read. A row's PMTiles url is
 * re-based on the data base (`toDataUrl`, as `layersFromManifest` does for the Layers panel): the picker's map draws
 * the element's collection (`bindPickerMap`'s style), from the same host as the app's map. The search's total
 * (`searchWithTotal`, places 0.7.0) is passed on when the client has it, so the picker says "8 of 250 places"
 * (places-ui 0.3.0); a client without it leaves it out and the picker says "8 places". */
export function pickerClient(
  client: GazetteerClient = gazetteerClient(),
  base = gazetteerDataBase(),
): PlacesClient {
  const c = client as unknown as PlacesClient;
  const out: PlacesClient = {
    listLayers: (opts) =>
      c
        .listLayers(opts)
        .then((layers) =>
          layers.map((l) => (l.pmtiles ? { ...l, pmtiles: toDataUrl(l.pmtiles, base) } : l)),
        ),
    loadIndex: () => c.loadIndex(),
    search: (q, opts) => c.search(q, opts),
  };
  if (typeof c.searchWithTotal === "function") {
    out.searchWithTotal = (q, opts) => c.searchWithTotal!(q, opts);
  }
  return out;
}

/** test seam: swap (or, with `null`, reset) the process-wide client. */
export function setGazetteerClient(client: GazetteerClient | null): void {
  shared = client;
}

export interface GazResolved {
  id: string;
  /** the place's own name from the collection, `id` when it carries none */
  name: string;
  /** `analysisGeometry()` of the unwrapped place: the geometry every analysis runs on */
  geometry: AreaGeometry;
}

/**
 * Fetch one gazetteer place and make it analysable.
 *
 * `unwrap: true` (the client's own rule) shifts the western parts of an antimeridian-split place by
 * +360 so longitudes run contiguously past 180 -- the atlas's unwrapped convention (g1 stores no
 * wrapped ring) -- and `analysisGeometry()` then normalises + quantises it exactly as it does for a
 * drawn or uploaded place, so the numbers a link reproduces are the numbers the sender saw. The
 * client's test for a cut place is exact to 1e-6 degrees; `joinCutParts()` (geo/antimeridian.ts)
 * frames the places it misses, cut a little short of 180 (`BOEM:PA:ALB`, at +/-179.9998), the same way.
 */
export async function resolveGazPlace(
  id: string,
  client: GazetteerClient = gazetteerClient(),
): Promise<GazResolved> {
  let feature: AnyPlaceFeature | null;
  try {
    // a sanctuary (ONMS:, or a legacy NMS: id the URL parse has not already made canonical) is read
    // from the built-in collection directly: the client otherwise finds a place's collection through
    // layers.json, and a sanctuary link must not depend on that. If the hinted collection does not
    // hold the id after all (the tree was reorganised), fall back to the manifest lookup.
    feature = isPlacesAuthority(authorityOf(id))
      ? ((await client.getPlace(id, { unwrap: true, slug: PLACES_SLUG })) ??
        (await client.getPlace(id, { unwrap: true })))
      : await client.getPlace(id, { unwrap: true });
  } catch (err) {
    throw new GazetteerError(
      "unreachable",
      `Couldn't reach the places gazetteer to load "${id}" (${(err as Error)?.message ?? err}).`,
    );
  }
  if (!feature) {
    throw new GazetteerError("not-found", `"${id}" isn't in the places gazetteer.`);
  }
  if (!isAreaGeometry(feature.geometry)) {
    throw new GazetteerError(
      "not-area",
      `"${id}" isn't an area (${feature.geometry?.type ?? "no geometry"}), so it can't be a place.`,
    );
  }
  const props = feature.properties ?? {};
  const name = typeof props.name === "string" && props.name ? props.name : id;
  return { id, name, geometry: analysisGeometry(joinCutParts(feature.geometry)) };
}

/** one polygon layer the picker can offer (layers.json row, trimmed). */
export interface GazPickLayer {
  slug: string;
  title: string;
  pmtiles: string;
  sourceLayer: string;
  attribution: string;
}

/**
 * The polygon layers layers.json offers, or `null` when the manifest is not reachable (403 until it
 * is published): the picker then offers only the built-in `places` collection.
 */
export async function loadPickLayers(
  client: GazetteerClient = gazetteerClient(),
): Promise<GazPickLayer[] | null> {
  let layers: Layer[];
  try {
    layers = await client.listLayers();
  } catch {
    return null;
  }
  // `listLayers()` leaves out `access: "unlisted"` rows (client 0.5.1); raster and derived layers have
  // no PMTiles of ours (`pmtiles: null`), so the polygon + PMTiles test drops them
  return hideLegacyTwin(layers)
    .filter(
      (l): l is Layer & { pmtiles: string; source_layer: string } =>
        /polygon/i.test(l.geom_type ?? "") &&
        !!l.pmtiles &&
        !!l.source_layer &&
        l.access !== "unlisted",
    )
    .map((l) => ({
      slug: l.slug,
      title: l.title || l.slug,
      pmtiles: toDataUrl(l.pmtiles),
      sourceLayer: l.source_layer,
      attribution: l.attribution || "",
    }));
}

/**
 * The credit line for gazetteer places in the list: each id's own credit from the index
 * (`places_index.parquet`, per-place `attribution`) where it can be read, the built-in credit for
 * its authority otherwise, joined into one deduplicated line. Never throws.
 */
export async function creditsForPlaces(
  ids: readonly string[],
  client: GazetteerClient = gazetteerClient(),
): Promise<string> {
  if (!ids.length) return "";
  const parts: string[] = [];
  let indexDown = false; // one failed index read is enough: do not retry it per id
  for (const id of ids) {
    let credit = "";
    if (!indexDown) {
      try {
        credit = await client.creditsFor(id);
      } catch {
        indexDown = true; // index not published / unreachable: built-in credits below
      }
    }
    parts.push(credit || fallbackAttribution(id));
  }
  return joinCredits(parts);
}

/** one search hit the picker can add: an AREA place (a polygon collection), by reference. */
export interface GazHit {
  id: string;
  name: string;
  /** the collection slug holding it (`index/layers.json`). */
  collection: string;
  placeType: string;
  authority: string;
  areaKm2: number | null;
  /** `[lon, lat]` of the index centroid (may exceed 180 for an antimeridian place), or `null`. */
  centroid: [number, number] | null;
  /** the index's per-place credit, `""` when none. */
  attribution: string;
  /** the same place in other collections (the index's `group_id`), in search order; the legacy sanctuary copy is left out. */
  also: { id: string; collection: string }[];
}

const isAreaType = (g: string | null) => g === null || /polygon/i.test(g);

/** which copy of a place a hit shows: the sanctuary collection's first, else the search's order. */
export const hitRank = (p: { collection: string }): number =>
  p.collection === SANCTUARIES_COLL ? 0 : 1;

/**
 * Index rows -> one hit per place: rows that are copies of one place (same `group_id`, the gazetteer's "same place in
 * several collections") fold into one hit (`groupHits` of the client, ranked by {@link hitRank}), the others listed in
 * `also`. A row of the legacy sanctuary collection is read as its canonical row (`NMS:<CODE>` -> `ONMS:<CODE>` in
 * `noaa_sanctuaries`), so the same sanctuary is never offered twice nor added under its old id. Points, lines and ids
 * too long for a `p.` token are dropped first; one hit per place_id.
 */
export function foldHits(rows: readonly IndexPlace[], limit: number): GazHit[] {
  const legacy = new WeakSet<IndexPlace>(); // rows read from the legacy collection: its own copy outranks them
  const areas = rows
    .filter((h) => isAreaType(h.geom_type) && encodeName(h.place_id).length <= MAX_ID_CHARS)
    .map((h) => {
      if (h.collection !== LEGACY_SANCTUARIES_COLL) return h;
      const c = { ...h, place_id: canonicalPlaceId(h.place_id), collection: SANCTUARIES_COLL };
      legacy.add(c);
      return c;
    });
  const seen = new Set<string>();
  const out: GazHit[] = [];
  for (const h of groupHits(areas, (p) => hitRank(p) + (legacy.has(p) ? 0.5 : 0))) {
    if (seen.has(h.place_id)) continue;
    seen.add(h.place_id);
    const also = new Map<string, { id: string; collection: string }>();
    for (const a of h.also ?? []) {
      const key = `${a.collection}\u0000${a.place_id}`;
      if (a.collection === h.collection && a.place_id === h.place_id) continue; // the legacy twin of the hit
      if (!also.has(key)) also.set(key, { id: a.place_id, collection: a.collection });
    }
    out.push({
      id: h.place_id,
      name: h.name,
      collection: h.collection,
      placeType: h.place_type,
      authority: h.authority,
      areaKm2: h.area_km2,
      centroid: h.centroid,
      attribution: h.attribution ?? "",
      also: [...also.values()],
    });
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * Search the places index (`places_index.parquet`, read once, then local) for areas matching `q`, by the client's
 * rules (`@oceanmetrics/places` 0.7.0, the one place search of every app: every word of `q` in the name or place id,
 * else in the keywords, else one typo away, so `montery` finds Monterey Bay), best matches first, one hit per place
 * ({@link foldHits}: Florida Keys National Marine Sanctuary is one hit, in `noaa_sanctuaries`, also in six other
 * collections). An id that lives in two collections (a BOEM lease in both the wind and the Pacific oil and gas layers)
 * is the same place, listed under the first.
 */
export async function searchGazetteer(
  q: string,
  opts: { limit?: number; type?: string | string[]; authority?: string | string[] } = {},
  client: GazetteerSearcher = gazetteerClient() as unknown as GazetteerSearcher,
): Promise<GazHit[]> {
  const limit = opts.limit ?? 20;
  // over-fetch: points/lines, duplicate ids and the other copies of a place fold away below
  const raw = await client.search(q, { ...opts, limit: limit * 8 + 40 });
  return foldHits(raw, limit);
}

/** the most places the picker lists of one collection (the largest today holds about 13,000). */
export const MAX_PICK_ROWS = 100_000;

/**
 * Every place of one collection, for the place picker's choice per collection (`PlacePickerDialog.svelte`), from the places
 * index (read once, then local): its id, name, area and bbox, by name. `areasOnly` keeps what can be a place of
 * the Places list: an area (a polygon, or a row without a geometry type) whose id fits a `p.` token. One row per
 * place_id. Rejects when the index cannot be read; the caller shows a retry.
 */
export async function listCollectionPlaces(
  collection: string,
  opts: { areasOnly?: boolean } = {},
  client: GazetteerSearcher = gazetteerClient() as unknown as GazetteerSearcher,
): Promise<PickRow[]> {
  const raw = await client.search("", { collection, limit: MAX_PICK_ROWS });
  const seen = new Set<string>();
  const out: PickRow[] = [];
  for (const h of raw) {
    if (h.collection !== collection || seen.has(h.place_id)) continue;
    if (opts.areasOnly) {
      if (!isAreaType(h.geom_type) || encodeName(h.place_id).length > MAX_ID_CHARS) continue;
    }
    seen.add(h.place_id);
    out.push({
      id: h.place_id,
      name: h.name,
      areaKm2: h.area_km2,
      bbox: h.bbox && h.bbox.every(Number.isFinite) ? h.bbox : null,
    });
  }
  return sortPickRows(out);
}

/** a place's collection and its H3 membership (the h3 layer's place filter, `src/lens/collection/h3/placeFilter.ts`) */
export interface PlaceMembership {
  id: string;
  /** the collection (layers.json `slug`) */
  slug: string | null;
  title: string | null;
  citation: string | null;
  license: string | null;
  /** `<slug>/h3/membership.json` on the data base, null for a point or line collection or a stale build */
  membership: string | null;
}

/** the membership of a layers.json row (a collection) */
function membershipOfRow(id: string, slug: string, row: Layer | undefined): PlaceMembership {
  const h3 = (row as { h3?: string | null } | undefined)?.h3 ?? null;
  return {
    id,
    slug,
    title: row?.title ?? null,
    citation: (row as { citation?: string | null } | undefined)?.citation ?? null,
    license: (row as { license?: string | null } | undefined)?.license ?? null,
    membership: h3 ? toDataUrl(h3) : null,
  };
}

/**
 * Where a gazetteer place's H3 membership is: its collection (the built-in sanctuaries by their prefix, else
 * the feature's own `collection`) and that collection's layers.json `h3` url, re-based on the data base. Never throws:
 * an unreachable gazetteer is a place without membership.
 */
export async function placeMembership(
  rawId: string,
  client: GazetteerClient = gazetteerClient(),
): Promise<PlaceMembership> {
  const id = canonicalPlaceId(rawId); // a legacy NMS: id is the sanctuary collection's ONMS: id
  const none = { id, slug: null, title: null, citation: null, license: null, membership: null };
  try {
    let slug: string | null = isPlacesAuthority(authorityOf(id)) ? PLACES_SLUG : null;
    if (!slug) slug = (await client.getPlace(id))?.collection ?? null;
    if (!slug) return none;
    const row = (await client.listLayers()).find((l) => l.slug === slug || l.collection === slug);
    return membershipOfRow(id, slug, row);
  } catch {
    return none;
  }
}

/** a whole polygon collection's H3 membership (the h3 layer's `filter=coll:<slug>`): its title and credit from
 * layers.json and its `membership.json`; `membership` is null for a point or line collection, one without an H3 build,
 * or an unreachable gazetteer (never throws). */
export async function collectionMembership(
  slug: string,
  client: GazetteerClient = gazetteerClient(),
): Promise<PlaceMembership> {
  try {
    const row = (await client.listLayers()).find((l) => l.slug === slug || l.collection === slug);
    if (!row || !/polygon/i.test(row.geom_type ?? "")) {
      return { ...membershipOfRow(slug, slug, undefined), title: row?.title ?? null };
    }
    return membershipOfRow(slug, slug, row);
  } catch {
    return membershipOfRow(slug, slug, undefined);
  }
}

/** a polygon collection with an H3 membership build (the h3 layer's collection filter offers these) */
export interface MembershipCollection {
  slug: string;
  title: string;
  /** places in the collection */
  n: number | null;
}
/** the collections the filter offers, by title; null when layers.json cannot be read */
export async function listMembershipCollections(
  client: GazetteerClient = gazetteerClient(),
): Promise<MembershipCollection[] | null> {
  try {
    return (await client.listLayers())
      .filter((l) => /polygon/i.test(l.geom_type ?? "") && !!(l as { h3?: string | null }).h3)
      .map((l) => ({
        slug: l.slug,
        title: l.title || l.slug,
        n: typeof (l as { n?: number }).n === "number" ? (l as { n: number }).n : null,
      }))
      .sort((a, b) => a.title.localeCompare(b.title));
  } catch {
    return null;
  }
}

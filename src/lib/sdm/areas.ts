// The areas that limited a model (stac-sdm 1.1, README "Area Object"): `sdm:areas` on the Item, else on its
// Collection. Each says what the area was used for (`roles`: `background` = where background points were drawn,
// `mask` = where the output is kept), what it is (`title`, `description`, `scheme`, `citation`) and where its
// geometry is: an `asset` of the same document, an `href`, or a `gazetteer` with `ids`.
//
//   row       one per area, in the document's order: the role chips (Background, Mask; any other role as it is
//             written, the vocabulary is open), a title (`title`, else a readable form of `scheme`, else "Limiting
//             area"), the description, the citation, a link to the geometry's source, the gazetteer and its ids.
//   overlay   an area whose `asset` is a PMTiles archive that names its vector layer (`pmtiles:layers`) can be
//             drawn with the app's own overlay mechanism (`lib/map/layers/areaOverlays.ts`): the row then offers
//             "Show on map". PMTiles is the one vector type the app draws as an overlay today (`atlas:overlays`,
//             the place layers); an asset of any other type (GeoJSON, GeoParquet, ...) is linked, not drawn.
//   gazetteer `gazetteer` + `ids` are shown as text and a link, and NOT resolved to geometry. A resolver would
//             plug in here: give `AreaRow.gazetteer` to a client that turns (gazetteer URL, id) into a polygon
//             (for the Ocean Metrics gazetteer that is `lib/gazetteer/resolve.ts`, which reads `p.` tokens, not
//             these ids yet) and return an `overlay` built from its answer. Until one exists, no toggle.
//   degrade   an entry that is not an object or has no usable role (`roles` is REQUIRED) is skipped; a link that
//             is not http(s) is not a link; an `asset` that is missing or of another type means no toggle. Never
//             an error.
//
// Pure: no DOM, no network.
import { COV_ID_RE } from "../gazetteer/overlayUrl";
import { resolveHref } from "../catalog/base";
import { assetUrl } from "../catalog/load";
import type { StacAsset, StacCollection, StacItem } from "../catalog/types";

type Owner = StacItem | StacCollection;

export const AREAS_FIELD = "sdm:areas";
export const PMTILES_TYPE = "application/vnd.pmtiles";
/** the title of an area that states neither a title nor a scheme. */
export const UNTITLED_AREA = "Limiting area";
/** how many gazetteer ids a row lists before it says how many more there are. */
export const MAX_IDS_SHOWN = 12;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() ? v.trim() : undefined;

// ---- the words -----------------------------------------------------------------------------------------

/** the recommended roles as a chip names them, and what each means (the chip's tooltip). */
const ROLES: Readonly<Record<string, { label: string; meaning: string }>> = {
  background: {
    label: "Background",
    meaning: "Background or pseudo-absence points were drawn inside this area.",
  },
  mask: { label: "Mask", meaning: "The predicted surface is kept only inside this area." },
};

/** the recommended schemes as a title; any other scheme is written out (`readableScheme`). */
const SCHEMES: Readonly<Record<string, string>> = {
  marine_realms: "Marine realms",
  fao_areas: "FAO major fishing areas",
  iucn_range: "IUCN Red List range",
  worms_distribution: "WoRMS distribution",
  eez: "Exclusive economic zones",
  lme: "Large marine ecosystems",
  meow: "Marine ecoregions of the world",
  buffer: "Buffer around the records",
  convex_hull: "Convex hull of the records",
};

/** a `scheme` as a person reads it: the recommended ones by name, any other with its separators as spaces. */
export function readableScheme(scheme: string): string {
  const known = SCHEMES[scheme.toLowerCase()];
  if (known) return known;
  const t = scheme.replace(/[_-]+/g, " ").trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : scheme;
}

export interface AreaRole {
  /** the role as written. */
  role: string;
  /** "Background", "Mask", or the role as written. */
  label: string;
  /** what a recommended role means; absent for a role outside the recommended vocabulary. */
  meaning?: string;
}

/** the chips of a `roles` list: each role once, in its order; a value that is not a non-empty string is dropped. */
export function areaRoles(raw: unknown): AreaRole[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: AreaRole[] = [];
  for (const r of raw) {
    const role = str(r);
    if (!role || seen.has(role.toLowerCase())) continue;
    seen.add(role.toLowerCase());
    const known = ROLES[role.toLowerCase()];
    out.push(known ? { role, label: known.label, meaning: known.meaning } : { role, label: role });
  }
  return out;
}

/** what is said under an area with the role `mask`: no value is not a low value. */
export const MASK_NOTE =
  "The map shows values only inside this area. A place outside it has no value, which is not the same as unsuitable.";

/** a citation as text and links: each http(s) URL in it (a DOI, usually) becomes a link, the rest stays text.
 * Punctuation that ends the sentence is not part of the URL. */
export function linkParts(text: string): { text: string; url?: string }[] {
  const out: { text: string; url?: string }[] = [];
  let last = 0;
  for (const m of text.matchAll(/https?:\/\/[^\s<>"']+/gi)) {
    const raw = m[0].replace(/[.,;:!?)\]]+$/, "");
    const at = m.index;
    let url: string | undefined;
    try {
      url = new URL(raw).href;
    } catch {
      url = undefined;
    }
    if (!url) continue;
    if (at > last) out.push({ text: text.slice(last, at) });
    out.push({ text: raw, url });
    last = at + raw.length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

// ---- one row -------------------------------------------------------------------------------------------

export interface AreaOverlay {
  /** the asset key: the overlay's id, and its token in `lim=`. */
  key: string;
  /** absolute URL of the PMTiles archive. */
  url: string;
  /** the vector layer inside the archive (`pmtiles:layers[0]`). */
  sourceLayer: string;
}

export interface AreaRow {
  roles: AreaRole[];
  title: string;
  description?: string;
  citation?: string;
  /** where the geometry is, as a link: `href`, else the file of `asset`. */
  source?: { url: string; label: string };
  /** the gazetteer the area's ids belong to: shown as text and a link, not resolved (see the header). */
  gazetteer?: { url?: string; name: string; ids: string[]; more: number };
  /** set when "Show on map" can draw the area; absent = no toggle. */
  overlay?: AreaOverlay;
  /** true for an area with the role `mask`: the row carries `MASK_NOTE`. */
  mask: boolean;
}

/** the ids of a row's gazetteer as one line: "ids marine_realms:3, marine_realms:11", "id 8364", "... and 3 more". */
export function gazetteerIdsText(
  g: Pick<NonNullable<AreaRow["gazetteer"]>, "ids" | "more">,
): string {
  if (g.ids.length === 0) return "";
  const word = g.ids.length + g.more === 1 ? "id" : "ids";
  return `${word} ${g.ids.join(", ")}${g.more > 0 ? ` and ${g.more} more` : ""}`;
}

/** an http(s) URL, absolute or resolved against the document that wrote it; undefined for anything else. */
function httpUrl(href: string | undefined, owner: Owner | null): string | undefined {
  if (!href) return undefined;
  const from = typeof owner?.["atlas:url"] === "string" ? (owner["atlas:url"] as string) : null;
  const abs = from ? resolveHref(from, href) : /^https?:\/\//i.test(href) ? href : null;
  if (!abs) return undefined;
  try {
    const u = new URL(abs);
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : undefined;
  } catch {
    return undefined;
  }
}

/** the asset `key` names: of the document that carries the areas, else of the other one. */
function assetOf(
  key: string,
  owners: readonly (Owner | null)[],
): { owner: Owner; asset: StacAsset } | null {
  for (const owner of owners) {
    const asset = owner?.assets?.[key];
    if (owner && isRecord(asset)) return { owner, asset: asset as StacAsset };
  }
  return null;
}

/** the overlay of an area's asset, when the app can draw it: a PMTiles archive that names its vector layer, under
 * a key that can be a URL token. */
export function areaOverlayOf(key: string, asset: StacAsset, url: string): AreaOverlay | null {
  if (!COV_ID_RE.test(key) || asset.type !== PMTILES_TYPE) return null;
  const layers = (asset as Record<string, unknown>)["pmtiles:layers"];
  const sourceLayer = Array.isArray(layers) ? str(layers[0]) : undefined;
  return sourceLayer ? { key, url, sourceLayer } : null;
}

/** one `sdm:areas` entry as a row, or null for an entry that is not an area. `owners`: the document that carries
 * the entry first (its `asset` and a relative `href` are its own), then the other one. */
export function parseArea(raw: unknown, owners: readonly (Owner | null)[] = []): AreaRow | null {
  if (!isRecord(raw)) return null;
  const roles = areaRoles(raw.roles);
  if (roles.length === 0) return null;
  const scheme = str(raw.scheme);
  const description = str(raw.description);
  const citation = str(raw.citation);

  const key = str(raw.asset);
  const hit = key ? assetOf(key, owners) : null;
  const fileUrl = hit ? httpUrl(assetUrl(hit.owner, hit.asset) ?? undefined, null) : undefined;
  const overlay = hit && key && fileUrl ? areaOverlayOf(key, hit.asset, fileUrl) : null;
  const href = httpUrl(str(raw.href), owners[0] ?? null);
  const source = href
    ? { url: href, label: "Source of the geometry" }
    : fileUrl
      ? { url: fileUrl, label: "Geometry file" }
      : undefined;

  const gazName = str(raw.gazetteer);
  const ids = Array.isArray(raw.ids)
    ? raw.ids.flatMap((id) =>
        typeof id === "string" && id.trim()
          ? [id.trim()]
          : typeof id === "number" && Number.isInteger(id)
            ? [String(id)]
            : [],
      )
    : [];
  const gazUrl = httpUrl(gazName && /^https?:\/\//i.test(gazName) ? gazName : undefined, null);
  const gazetteer =
    gazName || ids.length > 0
      ? {
          ...(gazUrl ? { url: gazUrl } : {}),
          name: gazName ? gazName.replace(/^https?:\/\//i, "").replace(/\/$/, "") : "",
          ids: ids.slice(0, MAX_IDS_SHOWN),
          more: Math.max(0, ids.length - MAX_IDS_SHOWN),
        }
      : undefined;

  return {
    roles,
    title: str(raw.title) ?? (scheme ? readableScheme(scheme) : UNTITLED_AREA),
    ...(description ? { description } : {}),
    ...(citation ? { citation } : {}),
    ...(source ? { source } : {}),
    ...(gazetteer ? { gazetteer } : {}),
    ...(overlay ? { overlay } : {}),
    mask: roles.some((r) => r.role.toLowerCase() === "mask"),
  };
}

// ---- the list ------------------------------------------------------------------------------------------

/** the document `sdm:areas` is read from (the Item when it carries the field, else the Collection), then the other. */
function owners(item: StacItem | null, collection: StacCollection | null): (Owner | null)[] {
  const own = item?.properties?.[AREAS_FIELD];
  return own !== undefined && own !== null ? [item, collection] : [collection, item];
}

/** true when the Item or its Collection carries an `sdm:areas` list at all (cheap: the trigger of a lazy load). */
export function declaresAreas(item: StacItem | null, collection: StacCollection | null): boolean {
  const [first] = owners(item, collection);
  const raw = first === item ? item?.properties?.[AREAS_FIELD] : collection?.[AREAS_FIELD];
  return Array.isArray(raw) && raw.length > 0;
}

/** `sdm:areas` (Item, else Collection) as rows, in the document's order; empty when there is no usable area. */
export function areasOf(item: StacItem | null, collection: StacCollection | null): AreaRow[] {
  const from = owners(item, collection);
  const raw = from[0] === item ? item?.properties?.[AREAS_FIELD] : collection?.[AREAS_FIELD];
  if (!Array.isArray(raw)) return [];
  return raw.map((r) => parseArea(r, from)).filter((r): r is AreaRow => r !== null);
}

/** the overlays of the rows that can be drawn, each asset once, in the rows' order. */
export function areaOverlaysOf(rows: readonly AreaRow[]): AreaOverlay[] {
  const seen = new Set<string>();
  const out: AreaOverlay[] = [];
  for (const r of rows) {
    if (!r.overlay || seen.has(r.overlay.key)) continue;
    seen.add(r.overlay.key);
    out.push(r.overlay);
  }
  return out;
}

// ---- which are on the map (`lim=`) ---------------------------------------------------------------------

/** the keys of `lim=` that name an area this Item can draw, in the rows' order; none by default. */
export function shownAreaKeys(
  overlays: readonly AreaOverlay[],
  lim: readonly string[] | undefined,
): string[] {
  return overlays.filter((o) => lim?.includes(o.key)).map((o) => o.key);
}

/** `Sel.lim` after switching one area on or off: unknown keys are dropped, none on = absent (`undefined`). */
export function toggledLim(
  overlays: readonly AreaOverlay[],
  lim: readonly string[] | undefined,
  key: string,
  on: boolean,
): string[] | undefined {
  const next = overlays
    .filter((o) => (o.key === key ? on : lim?.includes(o.key) === true))
    .map((o) => o.key);
  return next.length > 0 ? next : undefined;
}

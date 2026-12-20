// `?ovs=` -- how each drawn boundary collection is coloured (0.11.0, the Boundaries' style control). `ov=` says
// which collections are on and `ovp=` / `ovx=` which of their places; this key says how they look, and only for a
// collection whose style is not the default (absent key = every collection in its default colour, so a link from
// before 0.11.0 draws as it did). Plain and static-safe (state/codec.ts imports it). The grammar:
//
//   ovs = [ "v1;" ] entry *( ";" entry )          entries written sorted by slug, so a link is stable
//   entry = slug ":" token *( "," token )
//   token = "c" HEX6                              one colour for every place (`c56b4e9`)
//         | "r" RAMP                              each place from a ramp or palette (`rviridis`, `rokabe`)
//         | "w2" | "w3"                           outline medium | thick (thin, the default, is not written)
//         | "f0" | "f2"                           fill none | medium (faint, the default, is not written)
//         | "p" HEX6 ID                           one place in its own colour (`pd55e00NMS:CINMS`)
//
// e.g. `ovs=fx_other:c56b4e9,w3;fx_picker:rviridis,pd55e00FXP:GULF`. An id is escaped as in `ovp=` (`%`, `,`, `;`
// as `%25`, `%2C`, `%3B`); it needs no separator because the colour before it is always six digits. A link that
// starts with a version other than `v1` is ignored whole (a newer grammar is never half read); an unknown or
// malformed token, entry or slug is dropped, never thrown on; places past `MAX_PLACE_COLORS` are dropped.
import { MAX_OVERLAYS, SLUG_RE, escapeId, unescapeId } from "./overlayUrl";

/** the ramps and palettes a collection's places can take their colours from (`raster/ramps.ts` holds them all:
 * `okabe` is the categorical palette, the others the app's data ramps). */
export const OV_RAMPS = ["okabe", "viridis", "cividis", "magma", "spectral_r"] as const;
export type OvRamp = (typeof OV_RAMPS)[number];

/** the most places of one collection a link gives their own colour: each costs about 25 characters of link and
 * an entry in the map's paint, and a person colouring more than this wants a ramp. */
export const MAX_PLACE_COLORS = 20;

/** the outline width steps: 1 thin (the collection's own width, the default), 2 medium, 3 thick. */
export type OvWidth = 1 | 2 | 3;
/** the fill steps (polygons): 0 none, 1 faint (the default), 2 medium. */
export type OvFill = 0 | 1 | 2;

/** one collection's style; every field absent is the default (and is never written). */
export interface OvStyle {
  /** `#rrggbb`: one colour for every place; absent = the collection's default colour. */
  color?: string;
  /** each place takes its colour from this ramp or palette; wins over `color`. */
  ramp?: OvRamp;
  width?: OvWidth;
  fill?: OvFill;
  /** place id -> `#rrggbb`: places in their own colour, on top of `color` or `ramp`. */
  places?: Readonly<Record<string, string>>;
}
/** collection slug -> its style; a collection without an entry draws in its default style. */
export type OvStyles = Readonly<Record<string, OvStyle>>;

export const OVS_VERSION = "v1";
const HEX6_RE = /^[0-9a-fA-F]{6}$/;
const MAX_ID_LENGTH = 200;

const isRamp = (v: string): v is OvRamp => (OV_RAMPS as readonly string[]).includes(v);

/** `#rrggbb` lowercase for a `#rgb`/`#rrggbb` colour (what `<input type="color">` gives), else `null`. */
export function normalizeHex(v: string | null | undefined): string | null {
  const m = /^#?([0-9a-fA-F]{6}|[0-9a-fA-F]{3})$/.exec((v ?? "").trim());
  if (!m) return null;
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1];
  return `#${h.toLowerCase()}`;
}

/** the style with its default fields dropped (thin, faint, no colour, no places); `null` when nothing is left. */
export function cleanStyle(style: OvStyle | null | undefined): OvStyle | null {
  if (!style) return null;
  const out: { -readonly [K in keyof OvStyle]: OvStyle[K] } = {};
  if (style.ramp && isRamp(style.ramp)) out.ramp = style.ramp;
  else {
    const c = normalizeHex(style.color);
    if (c) out.color = c;
  }
  if (style.width === 2 || style.width === 3) out.width = style.width;
  if (style.fill === 0 || style.fill === 2) out.fill = style.fill;
  const places: Record<string, string> = {};
  for (const [id, color] of Object.entries(style.places ?? {})) {
    const c = normalizeHex(color);
    if (!id || id.length > MAX_ID_LENGTH || !c) continue;
    if (Object.keys(places).length >= MAX_PLACE_COLORS) break;
    places[id] = c;
  }
  if (Object.keys(places).length > 0) out.places = places;
  return Object.keys(out).length > 0 ? out : null;
}

function parseEntry(tokens: string): OvStyle | null {
  const style: { -readonly [K in keyof OvStyle]: OvStyle[K] } = {};
  const places: Record<string, string> = {};
  for (const raw of tokens.split(",")) {
    const t = raw.trim();
    const kind = t.charAt(0);
    const body = t.slice(1);
    if (kind === "c" && HEX6_RE.test(body) && style.color === undefined)
      style.color = `#${body.toLowerCase()}`;
    else if (kind === "r" && isRamp(body) && style.ramp === undefined) style.ramp = body;
    else if (kind === "w" && (body === "2" || body === "3") && style.width === undefined)
      style.width = Number(body) as OvWidth;
    else if (kind === "f" && (body === "0" || body === "2") && style.fill === undefined)
      style.fill = Number(body) as OvFill;
    else if (kind === "p" && HEX6_RE.test(body.slice(0, 6))) {
      const id = unescapeId(body.slice(6));
      if (!id || id.length > MAX_ID_LENGTH || Object.hasOwn(places, id)) continue;
      if (Object.keys(places).length < MAX_PLACE_COLORS)
        places[id] = `#${body.slice(0, 6).toLowerCase()}`;
    }
  }
  if (Object.keys(places).length > 0) style.places = places;
  return cleanStyle(style);
}

/** `ovs=` value -> styles by collection; absent, another version or nothing valid -> `undefined`. */
export function parseOvStyles(v: string | null): OvStyles | undefined {
  if (v === null) return undefined;
  const parts = v.split(";");
  if (/^v\d+$/.test(parts[0].trim())) {
    if (parts[0].trim() !== OVS_VERSION) return undefined;
    parts.shift();
  }
  const out: Record<string, OvStyle> = {};
  for (const part of parts) {
    const i = part.indexOf(":");
    if (i <= 0) continue;
    const slug = part.slice(0, i).trim();
    if (!SLUG_RE.test(slug) || Object.hasOwn(out, slug)) continue;
    if (Object.keys(out).length >= MAX_OVERLAYS) break;
    const style = parseEntry(part.slice(i + 1));
    if (style) out[slug] = style;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** the value to write, `null` when no collection has a style of its own. */
export function formatOvStyles(styles: OvStyles | undefined): string | null {
  const entries = Object.entries(styles ?? {})
    .filter(([slug]) => SLUG_RE.test(slug))
    .map(([slug, s]) => [slug, cleanStyle(s)] as const)
    .filter((e): e is readonly [string, OvStyle] => e[1] !== null)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .slice(0, MAX_OVERLAYS)
    .map(([slug, s]) => {
      const tokens: string[] = [];
      if (s.ramp) tokens.push(`r${s.ramp}`);
      else if (s.color) tokens.push(`c${s.color.slice(1)}`);
      if (s.width) tokens.push(`w${s.width}`);
      if (s.fill !== undefined) tokens.push(`f${s.fill}`);
      for (const [id, c] of Object.entries(s.places ?? {}).sort(([a], [b]) => (a < b ? -1 : 1)))
        tokens.push(`p${c.slice(1)}${escapeId(id)}`);
      return `${slug}:${tokens.join(",")}`;
    });
  return entries.length > 0 ? entries.join(";") : null;
}

/** the styles with `slug`'s replaced (or, with `null` or a default style, removed); none left -> `undefined`. */
export function withOvStyle(
  styles: OvStyles | undefined,
  slug: string,
  style: OvStyle | null,
): OvStyles | undefined {
  const next: Record<string, OvStyle> = { ...(styles ?? {}) };
  const clean = cleanStyle(style);
  if (clean) next[slug] = clean;
  else delete next[slug];
  return Object.keys(next).length > 0 ? next : undefined;
}

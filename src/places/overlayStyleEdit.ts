// places/overlayStyleEdit.ts -- what each gesture of the boundary style control does to a collection's style
// (`?ovs=`, `lib/gazetteer/overlayStyleUrl.ts`). Plain functions, loaded with the lazy editor
// (`OverlayStyleEditor.svelte`) and nowhere else; the editor only wires them. Each returns the new style, or
// `null` for the default (the link then says nothing of the collection).
import {
  MAX_PLACE_COLORS,
  cleanStyle,
  type OvFill,
  type OvRamp,
  type OvStyle,
  type OvWidth,
} from "../lib/gazetteer/overlayStyleUrl";
import { filterPickRows } from "../lib/placePicker/rows";
import { boundaryPalette } from "../lib/raster/categorical";

/** `#rrggbb` lowercase for a `#rgb`/`#rrggbb` colour (what `<input type="color">` gives), else `null`. */
export function normalizeHex(v: string | null | undefined): string | null {
  const m = /^#?([0-9a-fA-F]{6}|[0-9a-fA-F]{3})$/.exec((v ?? "").trim());
  if (!m) return null;
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1];
  return `#${h.toLowerCase()}`;
}

/** the ramp "From a ramp" starts on: distinct colours, the one that tells neighbouring places apart. */
export const FIRST_RAMP: OvRamp = "okabe";

/** one colour for every place (`null`: back to the collection's default colour); a ramp is dropped. */
export function withColor(style: OvStyle | undefined, color: string | null): OvStyle | null {
  const rest: OvStyle = { ...(style ?? {}), ramp: undefined, color: undefined };
  const c = normalizeHex(color);
  return cleanStyle(c ? { ...rest, color: c } : rest);
}

/** each place from `ramp`; its one colour is dropped. */
export function withRamp(style: OvStyle | undefined, ramp: OvRamp): OvStyle | null {
  return cleanStyle({ ...(style ?? {}), color: undefined, ramp });
}

/** the mode radio: "one" keeps nothing of the ramp (the default colour), "ramp" starts on `FIRST_RAMP` unless the
 * style has a ramp already. */
export function withMode(style: OvStyle | undefined, mode: "one" | "ramp"): OvStyle | null {
  if (mode === "one") return style?.ramp ? withColor(style, null) : cleanStyle(style);
  return withRamp(style, style?.ramp ?? FIRST_RAMP);
}

export function withWidth(style: OvStyle | undefined, width: OvWidth): OvStyle | null {
  return cleanStyle({ ...(style ?? {}), width });
}

export function withFill(style: OvStyle | undefined, fill: OvFill): OvStyle | null {
  return cleanStyle({ ...(style ?? {}), fill });
}

/**
 * One place in its own colour (`null`: back to the collection's colours). A new place past `MAX_PLACE_COLORS` is
 * refused: the style comes back unchanged with `refused` saying why; a place that has a colour may always change it.
 */
export function withPlaceColor(
  style: OvStyle | undefined,
  id: string,
  color: string | null,
  max = MAX_PLACE_COLORS,
): { style: OvStyle | null; refused: string | null } {
  const places: Record<string, string> = { ...(style?.places ?? {}) };
  const c = normalizeHex(color);
  if (!c) delete places[id];
  else if (!Object.hasOwn(places, id) && Object.keys(places).length >= max)
    return {
      style: cleanStyle(style),
      refused: `At most ${max} places can have their own colour. Remove one to colour another.`,
    };
  else places[id] = c;
  return { style: cleanStyle({ ...(style ?? {}), places }), refused: null };
}

/** the colour a newly coloured place starts in: the palette's next colour after those the style's places use. */
export function nextPlaceColor(style: OvStyle | undefined): string {
  const palette = boundaryPalette();
  const used = new Set(Object.values(style?.places ?? {}));
  return palette.find((c) => !used.has(c)) ?? palette[used.size % palette.length];
}

/** how many matches the place search lists. */
export const PLACE_MATCHES = 6;

/** the place search: the places whose name or id holds every word of `q` (the picker's filter), less those that
 * already have their own colour, at most `PLACE_MATCHES`; nothing for an empty box. */
export function placeMatches(
  rows: readonly { id: string; name: string }[],
  q: string,
  style: OvStyle | undefined,
  max = PLACE_MATCHES,
): { id: string; name: string }[] {
  if (!q.trim()) return [];
  const own = style?.places ?? {};
  const hits = filterPickRows(
    rows.map((r) => ({ ...r, areaKm2: null, bbox: null })),
    q,
  ).filter((r) => !Object.hasOwn(own, r.id));
  return hits.slice(0, max).map((r) => ({ id: r.id, name: r.name }));
}

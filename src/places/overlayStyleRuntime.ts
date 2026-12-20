// places/overlayStyleRuntime.ts -- the boundary style's lazy half (0.11.0): the rules of `overlayStyle.ts` plus
// what reads the network for them, a collection's place list (read once, shared by a ramp and the style control's
// place search) and the ramp colours made from it. `overlays.svelte.ts` loads this beside the gazetteer manifest,
// so none of it is on the first load and no boundary is drawn before its style is known.
import type { ExpressionSpecification } from "maplibre-gl";
import { formatOvStyles, type OvStyle, type OvStyles } from "../lib/gazetteer/overlayStyleUrl";
import type { PlaceOverlaySpec } from "../lib/map/types";
import { RAMP_MAX_PLACES, resolveStyle, stylePaint, type ResolvedStyle } from "./overlayStyle";
import type { OverlayLayer, OverlayRampColors } from "./overlays";

export * from "./overlayStyle";
export { parseOvStyles } from "../lib/gazetteer/overlayStyleUrl";

type PlaceRow = { id: string; name: string };
// a plain cache: nothing renders from it
const reads: Record<string, Promise<readonly PlaceRow[]>> = {};

/** a collection's places (id and name), read once from the gazetteer; a failed read is forgotten. */
export function placesOf(slug: string): Promise<readonly PlaceRow[]> {
  if (!Object.hasOwn(reads, slug)) {
    reads[slug] = import("../lib/gazetteer/resolve")
      .then((m) => m.listCollectionPlaces(slug))
      .then(
        (rows) => rows.map((r) => ({ id: r.id, name: r.name })),
        (e: unknown) => {
          delete reads[slug];
          throw e;
        },
      );
  }
  return reads[slug];
}

/** the drawn collections whose ramp colours are still to make: a ramp, no colours made for it, not too large. */
export function rampTargets(
  drawn: readonly Pick<OverlayLayer, "slug" | "n">[],
  styles: OvStyles,
  made: OverlayRampColors,
): { slug: string; ramp: string }[] {
  const out: { slug: string; ramp: string }[] = [];
  for (const l of drawn) {
    const ramp = Object.hasOwn(styles, l.slug) ? styles[l.slug].ramp : undefined;
    if (!ramp || (Object.hasOwn(made, l.slug) && made[l.slug].ramp === ramp)) continue;
    if (l.n !== null && l.n > RAMP_MAX_PLACES) continue;
    out.push({ slug: l.slug, ramp });
  }
  return out;
}

/** each place's colour along `ramp` (`overlayLook.ts`, loaded then), `null` for a collection too large. */
export function rampColorsOf(slug: string, ramp: string): Promise<Map<string, string> | null> {
  return Promise.all([placesOf(slug), import("./overlayLook")]).then(([rows, look]) =>
    look.rampPlaceColors(ramp as Parameters<typeof look.rampPlaceColors>[0], rows),
  );
}

/** `spec` (the collection drawn at `index`, in its published colours) painted in its style: the colours, the
 * per-place paint (a ramp's once `ramps` holds them for that ramp, and places in their own colour), the outline
 * width and the fill. */
export function styledSpec(
  spec: PlaceOverlaySpec,
  layer: OverlayLayer,
  index: number,
  styles: OvStyles,
  ramps: OverlayRampColors,
): PlaceOverlaySpec {
  const slug = layer.slug;
  const r = resolveStyle(layer, index, Object.hasOwn(styles, slug) ? styles[slug] : undefined);
  const made = Object.hasOwn(ramps, slug) ? ramps[slug] : null;
  const paint = stylePaint(r, made && made.ramp === r.ramp ? made.colors : null);
  const out: PlaceOverlaySpec = {
    ...spec,
    fillColor: r.fill,
    lineColor: r.line,
    lineWidth: r.width,
  };
  if (typeof paint.fill !== "string") out.fillPaint = paint.fill as ExpressionSpecification;
  if (typeof paint.line !== "string") out.linePaint = paint.line as ExpressionSpecification;
  if (r.fillStep !== 1) out.fillOpacity = r.fillOpacity;
  return out;
}

/** make the ramp colours still to make (`rampTargets`), handing each to `set` when its places are read. */
export function watchRamps(
  drawn: readonly Pick<OverlayLayer, "slug" | "n">[],
  styles: OvStyles,
  made: OverlayRampColors,
  set: (slug: string, entry: { ramp: string; colors: ReadonlyMap<string, string> }) => void,
  onError: () => void,
): void {
  for (const t of rampTargets(drawn, styles, made)) {
    rampColorsOf(t.slug, t.ramp).then((colors) => {
      if (colors) set(t.slug, { ramp: t.ramp, colors });
    }, onError);
  }
}

/** a drawn collection's style with its defaults filled in (its colour by its draw position), `null` when it is
 * not drawn. */
export function styleOf(
  drawn: readonly OverlayLayer[],
  styles: OvStyles,
  slug: string,
): ResolvedStyle | null {
  const index = drawn.findIndex((l) => l.slug === slug);
  if (index < 0) return null;
  return resolveStyle(drawn[index], index, Object.hasOwn(styles, slug) ? styles[slug] : undefined);
}

/** the `ovs=` value with `slug`'s style replaced (`null`: back to the default); `undefined` when none is left. */
export function withStyle(
  styles: OvStyles,
  slug: string,
  style: OvStyle | null,
): string | undefined {
  const next: Record<string, OvStyle> = { ...styles };
  if (style) next[slug] = style;
  else delete next[slug];
  return formatOvStyles(next) ?? undefined;
}

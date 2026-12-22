// where the data layer goes in the composed style (0.20.0): the layer drawn from another server (src/lib/datalayer/,
// `layer=`), whose source and layers its slot made on the data layer's recorder. composeStyle splices them into the
// layers it ordered, so the one composed style stays the only way anything reaches the map.
//
// - under (the default, a background): above the land and the sea floor (the basemap's land, water and GEBCO tiers),
//   under everything else: CARTO's boundaries, roads and labels and all of the Atlas's own layers.
// - over (`lpos=over`): just above the Atlas's own data (the Data group: a collection's raster or hexagons, a species'
//   surface), under its outlines, place boundaries and selection.
// - either way the basemap's boundaries and labels stay on top: any of them the data layer would cover are lifted to
//   just above it, in their own order.
//
// the opacity (`lop=`) is the layer's own paint (`fill-opacity`, `raster-opacity`), set here. pure: no map, no Svelte.
import type { LayerSpecification, SourceSpecification } from "maplibre-gl";

export type DataLayerRole =
  | "background"
  | "basemap-land"
  | "basemap-bathymetry"
  | "basemap-boundaries"
  | "basemap-roads"
  | "basemap-labels"
  | "data"
  | "atlas";

/** what the data layer's slot made, ready for composeStyle */
export interface DataLayerFragment {
  sources: Record<string, SourceSpecification>;
  layers: LayerSpecification[];
  /** `lpos=`: under the Atlas's own layers (default) or over them */
  position: "under" | "over";
  /** 0-1 */
  opacity: number;
}

/** the basemap's roles the data layer goes above when it is under (land, water, the sea floor) */
const BELOW: ReadonlySet<string> = new Set(["background", "basemap-land", "basemap-bathymetry"]);
/** the roles that stay above the data layer either way */
const ON_TOP: ReadonlySet<string> = new Set(["basemap-boundaries", "basemap-labels"]);

/** the layer with the opacity drawn: its own opacity paint for its type, the rest as it is */
export function withOpacity(layer: LayerSpecification, opacity: number): LayerSpecification {
  const key =
    layer.type === "fill"
      ? "fill-opacity"
      : layer.type === "raster"
        ? "raster-opacity"
        : layer.type === "line"
          ? "line-opacity"
          : layer.type === "circle"
            ? "circle-opacity"
            : null;
  if (!key) return layer;
  const o = Math.max(0, Math.min(1, opacity));
  return { ...layer, paint: { ...(layer.paint ?? {}), [key]: o } } as LayerSpecification;
}

/**
 * the ordered layers with the data layer's put in place. `ordered` is composeStyle's own order, each with the group its
 * role belongs to (`data` for the Atlas's Data group, `atlas` for its other groups); the result is the ids' order
 */
export function placeDataLayer<L extends { id: string }>(
  ordered: readonly { role: DataLayerRole; layer: L }[],
  frag: { layers: readonly L[]; position: "under" | "over" },
): L[] {
  if (!frag.layers.length) return ordered.map((r) => r.layer);
  let at: number;
  if (frag.position === "over") {
    // just above the last of the Atlas's own data; with none, where "under" would put it
    let last = -1;
    ordered.forEach((r, i) => {
      if (r.role === "data") last = i;
    });
    at = last >= 0 ? last + 1 : underIndex(ordered);
  } else {
    at = underIndex(ordered);
  }
  const below = ordered.slice(0, at);
  const lifted = below.filter((r) => ON_TOP.has(r.role)).map((r) => r.layer);
  return [
    ...below.filter((r) => !ON_TOP.has(r.role)).map((r) => r.layer),
    ...frag.layers,
    ...lifted,
    ...ordered.slice(at).map((r) => r.layer),
  ];
}

/** the first layer that is not land, water or sea floor (the end when there is none) */
function underIndex(ordered: readonly { role: DataLayerRole }[]): number {
  const i = ordered.findIndex((r) => !BELOW.has(r.role));
  return i < 0 ? ordered.length : i;
}

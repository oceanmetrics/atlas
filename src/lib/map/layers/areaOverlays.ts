// The limiting areas of a model on the map (`sdm:areas`, stac-sdm 1.1; the rows are `lib/sdm/areas.ts`): the
// outline of each area the viewer switched on ("Show on map", `lim=`), drawn with the mechanism of a
// collection's own overlays (`layers/collectionOverlays.ts`): one vector source per PMTiles asset and roled
// layers that `composeStyle` folds into the ONE style (never `addLayer`). Pure: overlays in, style parts out.
//
//   role      "collection-overlay": over the Item (hex, raster), under the place layers and the selection. The
//             areas are emitted UNDER a collection's own overlays (`mergeOverlayParts(areas, overlays)`):
//             sightings and tracklines stay readable over a boundary.
//   geometry  an outline alone, never a fill: a dashed dark line over a white casing. The area says where the
//             model was fitted or kept; a fill would tint the values it is there to explain. Nothing is hit on
//             it either: a click goes to the Item under it, as without the outline.
import type { AreaOverlay } from "../../sdm/areas";
import { AREA_OUTLINE_COLOR, AREA_OUTLINE_HALO } from "../colors";
import type { CollectionOverlayParts, LayerSpecification } from "../types";

export const AREA_OVERLAY_ROLE = "collection-overlay";
export const AREA_LINE_WIDTH = 2;
export const AREA_CASING_WIDTH = 4;
/** dashes in units of the line width: a boundary of the model, told apart from a coastline or a place outline. */
export const AREA_LINE_DASH = [3, 2];

export const areaSourceId = (key: string): string => `area-src-${key}`;
export type AreaPart = "casing" | "line";
export const areaLayerId = (key: string, part: AreaPart): string => `area-${key}-${part}`;

/** the two layers of one area, bottom first: the white casing, then the dashed line. */
export function areaLayersOf(o: AreaOverlay): LayerSpecification[] {
  const base = { source: areaSourceId(o.key), "source-layer": o.sourceLayer };
  const layout = { "line-cap": "butt", "line-join": "round" } as const;
  return [
    {
      id: areaLayerId(o.key, "casing"),
      type: "line",
      ...base,
      layout,
      paint: { "line-color": AREA_OUTLINE_HALO, "line-width": AREA_CASING_WIDTH },
    },
    {
      id: areaLayerId(o.key, "line"),
      type: "line",
      ...base,
      layout,
      paint: {
        "line-color": AREA_OUTLINE_COLOR,
        "line-width": AREA_LINE_WIDTH,
        "line-dasharray": AREA_LINE_DASH,
      },
    },
  ];
}

/** the style parts of the areas that are on (`shown`: asset keys), in the rows' order, or null when none is. */
export function areaOverlayStyle(
  overlays: readonly AreaOverlay[],
  shown: readonly string[],
): CollectionOverlayParts | null {
  const on = overlays.filter((o) => shown.includes(o.key));
  if (on.length === 0) return null;
  const sources: CollectionOverlayParts["sources"] = {};
  const layers: { role: "collection-overlay"; layer: LayerSpecification }[] = [];
  for (const o of on) {
    sources[areaSourceId(o.key)] = { type: "vector", url: `pmtiles://${o.url}` };
    for (const layer of areaLayersOf(o)) layers.push({ role: AREA_OVERLAY_ROLE, layer });
  }
  return { sources, layers };
}

/** two sets of overlay parts as one, `under` drawn first; null when both are. */
export function mergeOverlayParts(
  under: CollectionOverlayParts | null,
  over: CollectionOverlayParts | null,
): CollectionOverlayParts | null {
  if (!under || !over) return under ?? over;
  return {
    sources: { ...under.sources, ...over.sources },
    layers: [...under.layers, ...over.layers],
  };
}

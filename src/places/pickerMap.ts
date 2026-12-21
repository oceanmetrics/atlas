// places/pickerMap.ts -- the place picker's map on this app's terms: the shown collection's source and layers, as
// `@oceanmetrics/places-ui/map`'s `bindPickerMap(..., { addLayers: false })` hands them (`onstyle`, a `PickerStyle`:
// the PMTiles source with its credit, the layers painted by feature state), folded into the ONE composed style of the
// picker's own map (`createMap` + `applyStyle`), never `addLayer` on a live map.
import type { StyleSpecification } from "maplibre-gl";
import {
  PICKER_CIRCLE_ID,
  PICKER_FILL_ID,
  PICKER_LINE_ID,
  PICKER_SOURCE_ID,
  type PickerStyle,
} from "@oceanmetrics/places-ui/map";

/**
 * `base` (the app's composed style: its basemap) with the picker's source and layers on top; without them, `base` as
 * it is. An earlier picker source and its layers in `base` are replaced, never doubled.
 */
export function withPicker(
  base: StyleSpecification,
  picker: PickerStyle | null,
): StyleSpecification {
  const ours = new Set([PICKER_FILL_ID, PICKER_LINE_ID, PICKER_CIRCLE_ID]);
  for (const l of picker?.layers ?? []) ours.add(String(l.id));
  const layers = base.layers.filter((l) => !ours.has(l.id));
  const sources = { ...base.sources };
  delete sources[PICKER_SOURCE_ID];
  if (!picker) return { ...base, sources, layers };
  return {
    ...base,
    sources: {
      ...sources,
      [picker.sourceId]: picker.source as unknown as StyleSpecification["sources"][string],
    },
    layers: [...layers, ...(picker.layers as unknown as StyleSpecification["layers"])],
  };
}

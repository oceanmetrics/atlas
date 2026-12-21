// places/pickerMap.ts -- the place picker's map on this app's terms: `@oceanmetrics/places-ui/map`'s source and layers
// (the shown collection's PMTiles, painted by feature state) folded into the ONE composed style of the picker's own
// map (`createMap` + `applyStyle`), never `addLayer` (the package's `bindPickerMap` adds layers to a live map, which
// this app does not do). The tiles' url and credit are this app's (`OverlayLayer`, on the storage host).
import type { StyleSpecification } from "maplibre-gl";
import {
  PICKER_CIRCLE_ID,
  PICKER_FILL_ID,
  PICKER_LINE_ID,
  PICKER_SOURCE_ID,
  pickerLayers,
  pickerSource,
  type PickerMapSpec as PackageMapSpec,
  type PickerPaint,
} from "@oceanmetrics/places-ui/map";

export type { PickerPaint };

/** the collection the picker's map draws: its tiles (absolute, `pmtiles://` registered by the app) and credit. */
export interface PickerMapSpec extends PackageMapSpec {
  attribution?: string;
}

/**
 * `base` (the app's composed style: its basemap) with the picker's source and layers on top; without a spec,
 * `base` as it is. An earlier picker source and its layers in `base` are replaced, never doubled.
 */
export function withPicker(
  base: StyleSpecification,
  spec: PickerMapSpec | null,
  paint: PickerPaint,
): StyleSpecification {
  const ours = new Set([PICKER_FILL_ID, PICKER_LINE_ID, PICKER_CIRCLE_ID]);
  const layers = base.layers.filter((l) => !ours.has(l.id));
  const sources = { ...base.sources };
  delete sources[PICKER_SOURCE_ID];
  if (!spec) return { ...base, sources, layers };
  const source = {
    ...pickerSource(spec),
    ...(spec.attribution ? { attribution: spec.attribution } : {}),
  } as StyleSpecification["sources"][string];
  return {
    ...base,
    sources: { ...sources, [PICKER_SOURCE_ID]: source },
    layers: [...layers, ...(pickerLayers(spec, paint) as unknown as StyleSpecification["layers"])],
  };
}

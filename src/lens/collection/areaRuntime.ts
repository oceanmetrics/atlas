// The lazy chunk of a model's limiting areas on the map (`sdm:areas`, stac-sdm 1.1): the rows, which of them
// can be drawn, which are on (`lim=`), and their style parts. `state.svelte.ts` loads it once an Item or a
// collection that declares `sdm:areas` opens, so the static path carries one field lookup and a collection
// without the field never loads this (the pattern of `./overlayRuntime.ts`).
import { areaOverlaysOf, areasOf, shownAreaKeys, toggledLim } from "../../lib/sdm/areas";
import { areaOverlayStyle, mergeOverlayParts } from "../../lib/map/layers/areaOverlays";

export const runtime = {
  areasOf,
  areaOverlaysOf,
  shownAreaKeys,
  toggledLim,
  areaOverlayStyle,
  mergeOverlayParts,
};

export type AreaRuntime = typeof runtime;

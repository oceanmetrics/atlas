// What the top-bar search box answers on each lens. The Species and Scores lenses mount their own
// picker; the Collections lens has none, so the box is not shown there (a box that cannot answer is
// a dead control). The placeholder says only what the box searches on that lens.
import type { Lens } from "../lib/state/types";

/** whether the top-bar search (desktop field and phone button) is shown on `lens`. */
export function topSearchShown(lens: Lens): boolean {
  return lens !== "collection";
}

/** the placeholder of the stand-in input shown while a lens' picker chunk loads. */
export function topSearchPlaceholder(lens: Lens): string {
  return lens === "scores" ? "Regions, Program Areas or lon, lat" : "Search species";
}

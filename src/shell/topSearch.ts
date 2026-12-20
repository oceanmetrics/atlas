// What the top-bar search box answers on each lens. The Species and Scores lenses mount their own
// picker; an instance with the Places tool also finds places there (0.13.0, ATL-09: one search; the Ocean
// Metrics bar's own place search is off): the Collections lens' box finds places, the Species lens' finds
// species and places. Without the Places tool the Collections lens shows no box (a box that cannot answer is
// a dead control). The words say only what the box searches on that lens.
import type { Lens } from "../lib/state/types";

/** the label and placeholder of the top-bar search (desktop field, phone button and modal) on `lens`;
 * `places`: the instance has the Places tool. `null` = the search is not shown there. */
export function topSearchLabel(lens: Lens, places = false): string | null {
  if (lens === "scores") return "Search regions";
  if (lens === "species") return places ? "Search species and places" : "Search species";
  return places ? "Search places" : null;
}

// What the top-bar search box answers on each lens. The Species and Scores lenses mount their own
// picker; the Collections lens has none, so the box is not shown there (a box that cannot answer is
// a dead control). The words say only what the box searches on that lens.
import type { Lens } from "../lib/state/types";

/** the label and placeholder of the top-bar search (desktop field, phone button and modal) on `lens`;
 * `null` = the search is not shown there. */
export function topSearchLabel(lens: Lens): string | null {
  return lens === "collection" ? null : lens === "scores" ? "Search regions" : "Search species";
}

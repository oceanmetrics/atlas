// Whether a change of the view writes a NEW browser history entry (Back returns to it) or replaces
// the current one. No DOM, no svelte: the decision alone, so it is unit-testable.
//
// A change of collection or of the places list is a step the reader can want to undo, so it pushes.
// Everything else (map moves, sliders, typing, layer toggles, and the highlighted feature `sel`: a click
// on a cell, a zone or a listed place) replaces, so Back never walks through every tweak or click.
import type { Sel } from "./types";

/** the `Sel` keys whose change is a step of its own: the collection (`c` for the registry, `collection`
 * for a STAC collection) and the places list (`pl`: a place added or removed, by the picker or a draw). */
export const HISTORY_KEYS = ["c", "collection", "pl"] as const;

export type HistoryMode = "push" | "replace";

/** `push` when the patch changes the value of any {@link HISTORY_KEYS} key, else `replace`. A key that
 * the patch names with the value it already has is not a change. */
export function historyMode(current: Partial<Sel>, patch: Partial<Sel>): HistoryMode {
  for (const k of HISTORY_KEYS) {
    if (k in patch && patch[k] !== current[k]) return "push";
  }
  return "replace";
}

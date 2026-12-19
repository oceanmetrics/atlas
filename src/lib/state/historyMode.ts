// Whether a change of the view writes a NEW browser history entry (Back returns to it) or replaces
// the current one. No DOM, no svelte: the decision alone, so it is unit-testable.
//
// A change of collection or of place is a step the reader can want to undo, so it pushes. Everything
// else (map moves, sliders, typing, layer toggles) replaces, so Back never walks through every tweak.
import type { Sel } from "./types";

/** the `Sel` keys whose change is a step of its own: the collection (`c` for the registry, `collection`
 * for a STAC collection), the places list (`pl`) and the selected place (`sel`). */
export const HISTORY_KEYS = ["c", "collection", "pl", "sel"] as const;

export type HistoryMode = "push" | "replace";

/** `push` when the patch changes the value of any {@link HISTORY_KEYS} key, else `replace`. A key that
 * the patch names with the value it already has is not a change. */
export function historyMode(current: Partial<Sel>, patch: Partial<Sel>): HistoryMode {
  for (const k of HISTORY_KEYS) {
    if (k in patch && patch[k] !== current[k]) return "push";
  }
  return "replace";
}

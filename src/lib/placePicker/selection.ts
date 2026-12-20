// placePicker/selection.ts -- the selection half of the place picker: which places of a collection are chosen,
// the shortest way to say it (all, none, only these, all but these), how many a host can take, and the words.
// Plain functions over sets of place ids: no DOM, no map, nothing of this app.

/** what a choice of places of one collection comes to. */
export type PickSubset =
  | { mode: "all" }
  | { mode: "none" }
  /** only these places */
  | { mode: "only"; ids: string[] }
  /** every place but these */
  | { mode: "except"; ids: string[] }
  /** neither list is short enough to carry: `n` is the shorter one's length */
  | { mode: "too-many"; n: number };

/** the selection with `id` flipped; the input is not changed. */
export function toggleId(selected: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(selected);
  if (!next.delete(id)) next.add(id);
  return next;
}

/**
 * The selection with every one of `ids` chosen (`on`) or dropped. With a `cap`, places are added in the order
 * given until the selection holds `cap` places; the rest are left out (a host that takes at most 20 places).
 */
export function setMany(
  selected: ReadonlySet<string>,
  ids: Iterable<string>,
  on: boolean,
  cap = Infinity,
): Set<string> {
  const next = new Set(selected);
  for (const id of ids) {
    if (!on) next.delete(id);
    else if (next.size < cap || next.has(id)) next.add(id);
  }
  return next;
}

/** may `id` be chosen? always when it already is (so it can be dropped) or there is room under `cap`. */
export function canChoose(selected: ReadonlySet<string>, id: string, cap = Infinity): boolean {
  return selected.has(id) || selected.size < cap;
}

/**
 * How many places the collection shown may hold, when the host's list is capped (`cap` places in all): the cap
 * less the host's places that are no gazetteer place (`other`), less the listed places (`held`, by id) of
 * collections the picker has not opened, less what is chosen in the other collections it has. Never below 0.
 */
export function roomFor(
  cap: number,
  other: number,
  held: readonly string[],
  visited: readonly { ids: ReadonlySet<string>; selected: ReadonlySet<string> }[],
  current: number,
): number {
  if (!Number.isFinite(cap)) return Infinity;
  let outside = 0;
  for (const id of held) if (!visited.some((v) => v.ids.has(id))) outside++;
  let others = 0;
  visited.forEach((v, i) => {
    if (i !== current) others += v.selected.size;
  });
  return Math.max(0, cap - other - outside - others);
}

/** a list of ids in a stable order (code units), so the same choice always writes the same link. */
const ordered = (ids: Iterable<string>): string[] => [...ids].sort((a, b) => (a < b ? -1 : 1));

/**
 * The shortest way to say `selected` among `all` (the collection's place ids): every place is "all", no place is
 * "none", else the shorter of "only these" and "all but these" (a tie is "only"). Ids of `selected` that the
 * collection does not hold are ignored. When the shorter list is longer than `max`, the choice is "too-many":
 * a link cannot carry it.
 */
export function subsetFor(
  selected: ReadonlySet<string>,
  all: readonly string[],
  max = Infinity,
): PickSubset {
  const allSet = new Set(all);
  const chosen = [...allSet].filter((id) => selected.has(id));
  if (chosen.length === 0) return { mode: "none" };
  if (chosen.length === allSet.size) return { mode: "all" };
  const left = [...allSet].filter((id) => !selected.has(id));
  const only = chosen.length <= left.length;
  const ids = only ? chosen : left;
  if (ids.length > max) return { mode: "too-many", n: ids.length };
  return { mode: only ? "only" : "except", ids: ordered(ids) };
}

/**
 * The same rule when the collection's places could not be listed (the index did not answer): the choice can only
 * be said as "only these", in full.
 */
export function subsetOfKnown(selected: ReadonlySet<string>, max = Infinity): PickSubset {
  if (selected.size === 0) return { mode: "none" };
  if (selected.size > max) return { mode: "too-many", n: selected.size };
  return { mode: "only", ids: ordered(selected) };
}

/** the places a stored subset chooses among `all`: no subset is every place. */
export function selectedFrom(
  subset: { mode: "only" | "except"; ids: readonly string[] } | null | undefined,
  all: readonly string[],
): Set<string> {
  if (!subset) return new Set(all);
  const ids = new Set(subset.ids);
  return new Set(all.filter((id) => (subset.mode === "only" ? ids.has(id) : !ids.has(id))));
}

/** how many places a stored subset draws of a collection of `total`; `null` when the total is not known and the
 * subset is "all but these". Never below 0 or above `total`. */
export function subsetCount(
  subset: { mode: "only" | "except"; ids: readonly string[] } | null | undefined,
  total: number | null,
): number | null {
  if (!subset) return total;
  if (subset.mode === "only")
    return total === null ? subset.ids.length : Math.min(subset.ids.length, total);
  return total === null ? null : Math.max(0, total - subset.ids.length);
}

const n = (v: number) => v.toLocaleString("en-US");

/**
 * What a collection's row says beside its name: its number of places ("18"), or with a subset "3 of 18"
 * ("3 places" when the total is not known, "all but 2" when only that is). "" when nothing is known.
 */
export function countWords(
  subset: { mode: "only" | "except"; ids: readonly string[] } | null | undefined,
  total: number | null,
): string {
  if (!subset) return total === null ? "" : n(total);
  const shown = subsetCount(subset, total);
  if (shown === null) return `all but ${n(subset.ids.length)}`;
  return total === null
    ? `${n(shown)} ${shown === 1 ? "place" : "places"}`
    : `${n(shown)} of ${n(total)}`;
}

/** the picker's footer: "3 of 18 places chosen", "No place chosen", "All 18 places chosen". */
export function chosenWords(chosen: number, total: number | null): string {
  if (total === null)
    return chosen === 0
      ? "No place chosen"
      : `${n(chosen)} ${chosen === 1 ? "place" : "places"} chosen`;
  if (chosen === 0) return `No place chosen of ${n(total)}`;
  if (chosen === total) return total === 1 ? "The 1 place chosen" : `All ${n(total)} places chosen`;
  return `${n(chosen)} of ${n(total)} places chosen`;
}

/** why a choice of `n` single places cannot be carried, for the footer. */
export function tooManyWords(max: number): string {
  return `A link carries at most ${n(max)} single places of a layer: choose up to ${n(max)}, all but up to ${n(max)}, or all of them.`;
}

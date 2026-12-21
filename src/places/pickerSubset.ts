// places/pickerSubset.ts -- which places of one boundary collection are drawn, and the shortest way to say it in a
// link (`ovp=` only these / `ovx=` all but these, `lib/gazetteer/overlayUrl.ts`): this app's own rules, kept here when
// the place picker itself moved to `@oceanmetrics/places-ui` (0.14.0). Plain functions over sets of place ids: no DOM,
// no map. The picker's own rules (toggle, Choose all under a cap, the table's words) are the package's.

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

/**
 * The places of a listed collection that the picker's selection chooses: the ones it holds by id, or every one when it
 * holds the collection whole (`coll:<slug>`, places-ui's `choose-all="collection"`: the Layers panel since 0.16.0), so a
 * whole collection is drawn as "all" and summarized place by place like every place ticked.
 */
export function chosenOf(
  ids: readonly string[],
  selection: ReadonlySet<string>,
  whole: boolean,
): Set<string> {
  return new Set(whole ? ids : ids.filter((id) => selection.has(id)));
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

/** why a choice of `n` single places cannot be carried, for the footer. */
export function tooManyWords(max: number): string {
  return `A link carries at most ${n(max)} single places of a layer: choose up to ${n(max)}, all but up to ${n(max)}, or all of them.`;
}

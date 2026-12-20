// placePicker/chooser.ts -- the chooser half of the place picker: the list of collections it opens on (when a
// host offers more than one), the search box over it, the keys that move along it and the words of each entry.
// Plain functions: no DOM, no map, nothing of this app (the dialog only wires these).
import { fold } from "./rows";
import type { PickerCollection, PickerGroup } from "./types";

const n = (v: number) => v.toLocaleString("en-US");

/**
 * The search box: every whitespace-separated word of `q` must occur in the collection's title, its slug, its
 * note or the heading of its group (case and accents ignored). Groups left empty are dropped; the order is
 * kept. An empty box keeps everything.
 */
export function filterChooser(groups: readonly PickerGroup[], q: string): PickerGroup[] {
  const words = fold(q).split(/\s+/).filter(Boolean);
  if (!words.length) return groups.map((g) => ({ ...g, collections: [...g.collections] }));
  return groups
    .map((g) => ({
      ...g,
      collections: g.collections.filter((c) => {
        const hay = [c.label, c.slug, c.note ?? "", g.label].map(fold).join(" ");
        return words.every((w) => hay.includes(w));
      }),
    }))
    .filter((g) => g.collections.length > 0);
}

/** the slugs of the chooser in the order a person reads them: group by group, top to bottom. */
export function chooserOrder(groups: readonly PickerGroup[]): string[] {
  return groups.flatMap((g) => g.collections.map((c) => c.slug));
}

/**
 * Where a key moves the focus along the chooser: ArrowDown / ArrowUp one entry (stopping at the ends), Home and
 * End the first and the last. `null` for any other key, or an empty list. A `current` the list no longer holds
 * moves to the first entry.
 */
export function stepSlug(
  order: readonly string[],
  current: string | null,
  key: string,
): string | null {
  if (!order.length) return null;
  const i = current === null ? -1 : order.indexOf(current);
  switch (key) {
    case "ArrowDown":
      return i < 0 ? order[0] : order[Math.min(order.length - 1, i + 1)];
    case "ArrowUp":
      return i < 0 ? order[0] : order[Math.max(0, i - 1)];
    case "Home":
      return order[0];
    case "End":
      return order[order.length - 1];
    default:
      return null;
  }
}

/** the line under a collection's title: "18 places · protected area", "1 place", "" when nothing is known. */
export function entryWords(c: Pick<PickerCollection, "n" | "note">): string {
  const parts: string[] = [];
  if (c.n !== null) parts.push(`${n(c.n)} ${c.n === 1 ? "place" : "places"}`);
  if (c.note) parts.push(c.note);
  return parts.join(" · ");
}

/** what the chooser says of the search: "41 collections", "3 of 41 collections match", "No collection matches". */
export function matchWords(shown: number, total: number): string {
  if (shown === total) return `${n(total)} ${total === 1 ? "collection" : "collections"}`;
  if (shown === 0) return "No collection matches the search.";
  return `${n(shown)} of ${n(total)} collections match`;
}

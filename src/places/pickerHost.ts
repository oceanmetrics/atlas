// places/pickerHost.ts -- what this app's two hosts of the place picker (`lib/placePicker/`) hand it and do
// with its answer: the Layers panel's "Place layers" rows (which places of one collection are drawn: `?ov=`
// with `?ovp=` / `?ovx=`) and the Places panel's "Pick from gazetteer" (which places are in the list: `#pl=`).
// Plain functions, no DOM and no runes; `PlaceLayerList.svelte` and `Places.svelte` only wire them.
import { INSTANCE } from "../lib/brand/instance";
import { PLACES_SLUG } from "../lib/gazetteer/config";
import { MAX_SUBSET_IDS, type OvSubset } from "../lib/gazetteer/overlayUrl";
import type { Place } from "../lib/geo/placeCodec";
import { GAZETTEER_COLOR, SELECTION_COLOR, ZONE_OUTLINE_STROKE_BY_THEME } from "../lib/map/colors";
import type { PickRow } from "../lib/placePicker/rows";
import { selectedFrom, subsetFor, subsetOfKnown, tooManyWords } from "../lib/placePicker/selection";
import type {
  PickerCap,
  PickerCollection,
  PickerGroup,
  PickerResult,
} from "../lib/placePicker/types";
import type { ResolvedTheme } from "../lib/state/types";
import { MAX_PLACES, addGazPlace, gazIdsOf } from "./model";
import type { OverlayGroup, OverlayLayer } from "./overlays";

// ---- the collections on offer ----

/** a place layer as the picker draws and lists it. */
export function pickerCollectionOf(layer: OverlayLayer): PickerCollection {
  return {
    slug: layer.slug,
    label: layer.label,
    n: layer.n,
    map: {
      pmtiles: layer.pmtiles,
      sourceLayer: layer.sourceLayer,
      kind: layer.kind,
      attribution: layer.attribution,
    },
    paint: { line: layer.lineColor, fill: layer.fillColor },
  };
}

/** the Layers panel's own groups (`groupOverlays`) as the chooser's, keeping the layers `keep` accepts;
 * a group left empty is dropped. */
export function pickerGroups(
  groups: readonly OverlayGroup[],
  keep: (layer: OverlayLayer) => boolean = () => true,
): PickerGroup[] {
  return groups
    .map((g) => ({ label: g.label, collections: g.layers.filter(keep).map(pickerCollectionOf) }))
    .filter((g) => g.collections.length > 0);
}

/** a collection whose places can be places of the list: areas. */
export const isAreaLayer = (layer: OverlayLayer): boolean => layer.kind === "polygon";

/** the collection offered when the list of collections could not be read: the built-in one. */
export function builtInGroup(tiles: {
  pmtiles: string;
  sourceLayer: string;
  attribution: string;
}): PickerGroup[] {
  return [
    {
      label: "",
      collections: [
        {
          slug: PLACES_SLUG,
          label: "Sanctuaries and regions",
          n: null,
          map: { ...tiles, kind: "polygon" },
          paint: { line: GAZETTEER_COLOR, fill: GAZETTEER_COLOR },
        },
      ],
    },
  ];
}

/** the collections the Places picker opens on, the first that is offered: the sanctuaries, then the built-in one. */
export const FIRST_PICK_SLUGS: readonly string[] = ["noaa_sanctuaries", PLACES_SLUG];

/** the collection the chooser starts on: the one used last (when still offered), else the instance's own
 * default for summarizing (`places.summarize` in instance.json) when it is offered, i.e. drawable (a
 * collection with no PMTiles is not listed, so the default takes over the day its tiles are published),
 * else `FIRST_PICK_SLUGS`, else the first of the list; `null` when nothing is offered. */
export function firstPickSlug(
  groups: readonly PickerGroup[],
  last?: string | null,
  preferred: string | null | undefined = INSTANCE.places.summarize,
): string | null {
  const slugs = groups.flatMap((g) => g.collections.map((c) => c.slug));
  if (last && slugs.includes(last)) return last;
  if (preferred && slugs.includes(preferred)) return preferred;
  return FIRST_PICK_SLUGS.find((s) => slugs.includes(s)) ?? slugs[0] ?? null;
}

// ---- the look ----

/** the page's theme as the map's (`<html data-theme>`; anything else is the dark one). */
export function pickerTheme(value: string | null | undefined): ResolvedTheme {
  return value === "paper" ? "paper" : "navy";
}

/** the picker's own two colours: a chosen place (the app's selection colour) and the place under the pointer. */
export function pickerColors(theme: ResolvedTheme): { chosen: string; hover: string } {
  return { chosen: SELECTION_COLOR, hover: ZONE_OUTLINE_STROKE_BY_THEME[theme] };
}

// ---- the Layers panel: which places of one collection are drawn ----

/**
 * The places ticked when the picker opens on a place layer: what the map draws of it. A layer that is on
 * draws its subset, or every place without one; a layer that is off draws none, unless a subset was kept
 * for it (switching it on again brings those back). When the places could not be listed (`rows` null),
 * only an "only these" subset can be shown.
 */
export function layerInitial(
  on: boolean,
  subset: OvSubset | null,
  rows: readonly PickRow[] | null,
): string[] {
  if (!rows) return subset?.mode === "only" ? [...subset.ids] : [];
  if (!on && !subset) return [];
  return [
    ...selectedFrom(
      subset,
      rows.map((r) => r.id),
    ),
  ];
}

/** the picker's answer for a place layer: every place, none, a subset, or too many single places to carry. */
export type LayerChoice = "all" | "none" | OvSubset | { tooMany: number };

export function layerChoice(result: PickerResult, max = MAX_SUBSET_IDS): LayerChoice {
  const subset = result.listed
    ? subsetFor(
        result.selected,
        result.rows.map((r) => r.id),
        max,
      )
    : subsetOfKnown(result.selected, max);
  if (subset.mode === "all" || subset.mode === "none") return subset.mode;
  if (subset.mode === "too-many") return { tooMany: subset.n };
  return { mode: subset.mode, ids: subset.ids };
}

/** the sentence that stops Apply on a place layer, or `null`. */
export function layerProblem(
  results: readonly PickerResult[],
  max = MAX_SUBSET_IDS,
): string | null {
  return results.some((r) => {
    const c = layerChoice(r, max);
    return typeof c === "object" && "tooMany" in c;
  })
    ? tooManyWords(max)
    : null;
}

// ---- the Places panel: which places are in the list ----

/** the places ticked when the picker shows a collection: its places that are in the list. */
export function placesInitial(held: readonly string[], rows: readonly PickRow[] | null): string[] {
  if (!rows) return [];
  const mine = new Set(held);
  return rows.filter((r) => mine.has(r.id)).map((r) => r.id);
}

/** the list's cap as the picker counts it. */
export function placesCap(places: readonly Place[], max = MAX_PLACES): PickerCap {
  const held = gazIdsOf(places);
  return {
    max,
    other: places.length - places.filter((p) => p.kind === "gaz").length,
    held,
    words: `Your list holds at most ${max} places.`,
  };
}

export interface PlacesChange {
  places: Place[];
  /** the places added, in order (the last one is the place to select). */
  added: Place[];
  /** the indexes of the removed places in the list as it was, ascending. */
  removed: number[];
  /** why a chosen place was not added (the cap, an id too long), the first such reason. */
  refused: string | null;
}

/**
 * The list after the picker's Apply. For every collection the picker showed: a place of it that is in the
 * list and no longer ticked leaves (only when the collection's places were listed, so an unread list never
 * removes anything), every other place stays where it is, and the newly ticked places are added at the end
 * in the table's order, through `addGazPlace` (so the cap and the id length hold).
 */
export function applyToPlaces(
  places: readonly Place[],
  results: readonly PickerResult[],
): PlacesChange {
  const drop = new Set<string>();
  for (const r of results) {
    if (!r.listed) continue;
    for (const row of r.rows) if (!r.selected.has(row.id)) drop.add(row.id);
  }
  // a place ticked in one collection stays, even when another collection lists the same id unticked
  for (const r of results) for (const id of r.selected) drop.delete(id);

  const removed: number[] = [];
  let next: Place[] = [];
  places.forEach((p, i) => {
    if (p.kind === "gaz" && drop.has(p.id)) removed.push(i);
    else next.push(p);
  });

  const added: Place[] = [];
  let refused: string | null = null;
  for (const r of results) {
    for (const row of r.rows) {
      if (!r.selected.has(row.id)) continue;
      if (next.some((p) => p.kind === "gaz" && p.id === row.id)) continue;
      const res = addGazPlace(next, row.id, row.name);
      if (!res.ok) {
        refused ??= res.reason ?? "Couldn't add a place.";
        continue;
      }
      next = res.places;
      added.push(next[next.length - 1]);
    }
  }
  return { places: next, added, removed, refused };
}

/** the index of the selected place after `removed` (indexes in the old list) left: `null` when it was one of
 * them or nothing was selected. */
export function indexAfter(index: number | null, removed: readonly number[]): number | null {
  if (index === null || removed.includes(index)) return null;
  return index - removed.filter((i) => i < index).length;
}

/** what the announcer says after Apply. */
export function changeWords(change: Pick<PlacesChange, "added" | "removed">): string {
  const a = change.added.length;
  const r = change.removed.length;
  const nameOf = (p: Place) => (p.kind === "gaz" ? p.name || p.id : "a place");
  const count = (n: number) => `${n} ${n === 1 ? "place" : "places"}`;
  if (!a && !r) return "No change to your places.";
  if (!a) return `Removed ${count(r)} from your places.`;
  const addedWords =
    a === 1 ? `Added ${nameOf(change.added[0])} to your places` : `Added ${count(a)} to your list`;
  return r ? `${addedWords} and removed ${count(r)}.` : `${addedWords}.`;
}

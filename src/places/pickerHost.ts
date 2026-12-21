// places/pickerHost.ts -- what this app's two hosts of the place picker (`<om-place-picker>` of
// `@oceanmetrics/places-ui`, in `PlacePickerDialog.svelte`) hand it and do with its answer: the Layers panel's
// Boundaries section ("Add boundaries" and each boundary's count button) and Summarize's "Pick from gazetteer". Both
// offer the same two outcomes, worded here: **Draw** (the collection's places drawn on the map: `?ov=` with `?ovp=` /
// `?ovx=`) and **Summarize these** (the ticked places added to the Summarize list: `#pl=`); the host decides which one
// is the primary action. Plain functions, no DOM and no runes; `PlaceLayerList.svelte` and `Places.svelte` only wire
// them.
import type { Layer } from "@oceanmetrics/places";
import {
  authorityGroups,
  chooserOrder,
  offeredCollections,
  type PickRow,
  type PlaceKind,
  type PlacesClient,
} from "@oceanmetrics/places-ui";
import { INSTANCE } from "../lib/brand/instance";
import { PLACES_SLUG } from "../lib/gazetteer/config";
import { MAX_SUBSET_IDS, type OvSubset } from "../lib/gazetteer/overlayUrl";
import type { Place } from "../lib/geo/placeCodec";
import { GAZETTEER_COLOR, SELECTION_COLOR, ZONE_OUTLINE_STROKE_BY_THEME } from "../lib/map/colors";
import type { ResolvedTheme } from "../lib/state/types";
import { MAX_PLACES, addGazPlace, gazIdsOf, hashFromPlaces, placesFromHash } from "./model";
import type { OverlayLayer } from "./overlays";
import type { PickerMapSpec } from "./pickerMap";
import { selectedFrom, subsetFor, subsetOfKnown, tooManyWords } from "./pickerSubset";

// ---- what the dialog hands back ----

/** the choice in one collection the picker showed, handed to the host on Apply. */
export interface PickerResult {
  slug: string;
  label: string;
  /** the collection's places as listed; with `listed` false (the index did not answer, or a place chosen from the
   * search) only the places chosen. */
  rows: PickRow[];
  listed: boolean;
  selected: Set<string>;
}

/**
 * One way to end the dialog, worded by the host for the choice as it stands (the dialog asks again on every
 * change). The buttons are shown in the order given; the `primary` one is drawn as the main action.
 */
export interface PickerAction {
  id: string;
  label: string;
  primary: boolean;
  /** why this action cannot be taken now: it is then disabled and the sentence is shown, else `null`. */
  problem: string | null;
  /** a short sentence about what the action would do (e.g. "2 will not fit"), shown in the footer; optional. */
  note?: string | null;
}

// ---- the collections on offer ----

/** the slugs of the place layers `keep` accepts, in the Layers panel's order: what the picker offers. */
export function offeredSlugs(
  layers: readonly OverlayLayer[],
  keep: (layer: OverlayLayer) => boolean = () => true,
): string[] {
  return layers.filter((l) => keep(l)).map((l) => l.slug);
}

/** the slugs on offer in the chooser's own order (the package's `authorityGroups`, which `group-by="authority"` draws),
 * so that `firstPickSlug` falls back on the entry the chooser shows first; a slug the manifest does not list keeps its
 * place after them. */
export async function chooserSlugs(
  client: PlacesClient,
  slugs: readonly string[],
  kinds: readonly PlaceKind[],
): Promise<string[]> {
  let layers: Layer[] = [];
  try {
    layers = await client.listLayers();
  } catch {
    // the element says the list cannot be read; the order is the panel's
  }
  const order = chooserOrder(authorityGroups(offeredCollections(layers, { kinds, only: slugs })));
  return [...order, ...slugs.filter((s) => !order.includes(s))];
}

/** a place layer as the picker's map draws it: its tiles, kind and credit, and its own colours at rest. */
export function pickerMapOf(layer: OverlayLayer | undefined): {
  map: PickerMapSpec;
  paint: { line: string; fill: string };
} | null {
  if (!layer?.pmtiles) return null;
  return {
    map: {
      pmtiles: layer.pmtiles,
      sourceLayer: layer.sourceLayer,
      kind: layer.kind,
      attribution: layer.attribution,
    },
    paint: { line: layer.lineColor, fill: layer.fillColor },
  };
}

/** the words the chooser adds to a collection the map draws now (the picker shows it after the title). */
export const DRAWN_WORDS = "drawn";

/** the manifest row the picker offers when the list of collections could not be read: the built-in one. */
export function builtInLayer(tiles: {
  pmtiles: string;
  sourceLayer: string;
  attribution: string;
}): Layer {
  return {
    slug: PLACES_SLUG,
    title: "National Marine Sanctuaries",
    geom_type: "MultiPolygon",
    place_type: "sanctuary",
    pmtiles: tiles.pmtiles,
    source_layer: tiles.sourceLayer,
    attribution: tiles.attribution,
    paint: { line: { "line-color": GAZETTEER_COLOR }, fill: { "fill-color": GAZETTEER_COLOR } },
  } as unknown as Layer;
}

/** the built-in collection as the picker's map draws it, while the manifest cannot be read. */
export function builtInMap(tiles: { pmtiles: string; sourceLayer: string; attribution: string }): {
  map: PickerMapSpec;
  paint: { line: string; fill: string };
} {
  return {
    map: { ...tiles, kind: "polygon" },
    paint: { line: GAZETTEER_COLOR, fill: GAZETTEER_COLOR },
  };
}

/**
 * The gazetteer client the picker reads, on this app's terms (the package has no place for them): a collection the
 * map draws now is marked "drawn" after its title (`status_label`, which the picker shows in brackets), and, for a
 * host that offers one, the built-in collection stands in when the list of collections cannot be read.
 */
export function pickerClientFor(
  client: PlacesClient,
  opts: { drawn?: readonly string[]; fallback?: Layer | null } = {},
): PlacesClient {
  const drawn = new Set(opts.drawn ?? []);
  const mark = (l: Layer): Layer => {
    if (!drawn.has(l.slug)) return l;
    const status = (l as { status_label?: string | null }).status_label;
    return { ...l, status_label: status ? `${status}, ${DRAWN_WORDS}` : DRAWN_WORDS } as Layer;
  };
  return {
    listLayers: (o) =>
      client.listLayers(o).then(
        (layers) => layers.map(mark),
        (e: unknown) => {
          if (opts.fallback) return [mark(opts.fallback)];
          throw e;
        },
      ),
    loadIndex: () => client.loadIndex(),
    search: (q, o) => client.search(q, o),
  };
}

/** the most places the Layers panel's picker holds: no cap of its own (Draw takes any number of a collection's places,
 * the largest holds about 13,000; `MAX_PICK_ROWS` of `resolve.ts`), only the element's need for one. */
export const MAX_PICK = 100_000;

// ---- the collection used last, shared by both hosts for the session ----

let lastSlug: string | null = null;

/** the collection the picker last showed when one of its actions was taken (either host), or `null`. */
export const lastPick = (): string | null => lastSlug;

/** remember the collection an action was taken on, so the next opening starts there. */
export function rememberPick(slug: string | null): void {
  lastSlug = slug;
}

/** a collection whose places can be places of the list: areas. */
export const isAreaLayer = (layer: OverlayLayer): boolean => layer.kind === "polygon";

/** the collections the Places picker opens on, the first that is offered: the built-in one, the sanctuaries
 * (`noaa_sanctuaries` since 0.13.0; the legacy `places` is never offered beside it, `lib/gazetteer/alias.ts`). */
export const FIRST_PICK_SLUGS: readonly string[] = [PLACES_SLUG];

/** the collection the chooser starts on: the one used last (when still offered), else the instance's own
 * default for summarizing (`places.summarize` in instance.json) when it is offered, i.e. drawable (a
 * collection with no PMTiles is not listed, so the default takes over the day its tiles are published),
 * else `FIRST_PICK_SLUGS`, else the first of the list; `null` when nothing is offered. */
export function firstPickSlug(
  slugs: readonly string[],
  last?: string | null,
  preferred: string | null | undefined = INSTANCE.places.summarize,
): string | null {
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

/**
 * What **Draw** does with the collection shown: its ticked places become its overlay. Nothing ticked draws every
 * place (adding a collection should not need a tick on each of its places); every place ticked is "all"; else the
 * subset, or too many single places to carry in a link.
 */
export function drawChoice(
  result: PickerResult,
  max = MAX_SUBSET_IDS,
): Exclude<LayerChoice, "none"> {
  if (result.selected.size === 0) return "all";
  const c = layerChoice(result, max);
  return c === "none" ? "all" : c;
}

const num = (v: number) => v.toLocaleString("en-US");

/** the Draw button: "Draw all 18", "Draw 3 of 18", "Draw 3 places" (the total not known), "Draw". */
export function drawLabel(result: PickerResult | null, n: number | null): string {
  if (!result) return "Draw";
  const c = drawChoice(result);
  if (c === "all") return n === null ? "Draw all" : `Draw all ${num(n)}`;
  const k = result.selected.size;
  if (n === null) return `Draw ${num(k)} ${k === 1 ? "place" : "places"}`;
  return `Draw ${num(k)} of ${num(n)}`;
}

/** what the announcer says after Draw. */
export function drawWords(choice: "all" | OvSubset, label: string, count: string): string {
  return choice === "all"
    ? `Drawing every place of ${label}.`
    : `Drawing ${count} places of ${label}.`;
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

/** the places the picker opens with (Summarize): the list's gazetteer places, by id with their names. */
export function placesValue(places: readonly Place[]): { id: string; name: string }[] {
  return places.flatMap((p) => (p.kind === "gaz" ? [{ id: p.id, name: p.name || p.id }] : []));
}

/** the ids of the list's gazetteer places. */
export const placesHeld = (places: readonly Place[]): string[] => gazIdsOf(places);

/**
 * The most places the picker may hold for the list (its `max`): the list's cap less its places that are no
 * gazetteer place (drawn, uploaded or entered ones), which the picker does not show. At least 1 (the picker's
 * own floor); a full list then refuses the next place in Summarize these.
 */
export function placesMax(places: readonly Place[], max = MAX_PLACES): number {
  const other = places.filter((p) => p.kind !== "gaz").length;
  return Math.max(1, max - other);
}

export interface PlacesChange {
  places: Place[];
  /** the places added, in order (the last one is the place to select). */
  added: Place[];
  /** the indexes of the removed places in the list as it was, ascending. */
  removed: number[];
  /** how many ticked places were left out because the list was full. */
  notFit: number;
  /** why a ticked place was not added for another reason (an id too long), the first such reason. */
  refused: string | null;
}

/**
 * The list after **Summarize these**. Every ticked place of every collection the picker showed is added at the
 * end, in the table's order, through `addGazPlace` (the id length holds) while the list has room (`max`); the
 * ones past the limit are counted in `notFit`. With `drop` (the picker was opened from Summarize, so it showed
 * the list's places ticked), a place of a shown collection that is in the list and no longer ticked leaves first
 * (only when that collection's places were listed, so an unread list never removes anything). Every other place
 * stays where it is.
 */
export function applyToPlaces(
  places: readonly Place[],
  results: readonly PickerResult[],
  opts: { drop?: boolean; max?: number } = {},
): PlacesChange {
  const { drop: dropping = true, max = MAX_PLACES } = opts;
  const drop = new Set<string>();
  if (dropping) {
    for (const r of results) {
      if (!r.listed) continue;
      for (const row of r.rows) if (!r.selected.has(row.id)) drop.add(row.id);
    }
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
  let notFit = 0;
  const seen = new Set<string>();
  for (const r of results) {
    for (const row of r.rows) {
      if (!r.selected.has(row.id) || seen.has(row.id)) continue;
      seen.add(row.id);
      if (next.some((p) => p.kind === "gaz" && p.id === row.id)) continue;
      if (next.length >= max) {
        notFit++;
        continue;
      }
      const res = addGazPlace(next, row.id, row.name);
      if (!res.ok) {
        refused ??= res.reason ?? "Couldn't add a place.";
        continue;
      }
      next = res.places;
      added.push(next[next.length - 1]);
    }
  }
  return { places: next, added, removed, notFit, refused };
}

/** the index of the selected place after `removed` (indexes in the old list) left: `null` when it was one of
 * them or nothing was selected. */
export function indexAfter(index: number | null, removed: readonly number[]): number | null {
  if (index === null || removed.includes(index)) return null;
  return index - removed.filter((i) => i < index).length;
}

/** what the announcer says after Summarize these: what was added and removed, then what did not fit. */
export function changeWords(
  change: Pick<PlacesChange, "added" | "removed"> & Partial<Pick<PlacesChange, "notFit">>,
  max = MAX_PLACES,
): string {
  const a = change.added.length;
  const r = change.removed.length;
  const f = change.notFit ?? 0;
  const nameOf = (p: Place) => (p.kind === "gaz" ? p.name || p.id : "a place");
  const count = (n: number) => `${num(n)} ${n === 1 ? "place" : "places"}`;
  const notFit = f ? ` ${num(f)} did not fit: Summarize takes at most ${num(max)} places.` : "";
  if (!a && !r) return f ? `No place added.${notFit}` : "No change to the places to summarize.";
  if (!a) return `Removed ${count(r)} from Summarize.${notFit}`;
  const addedWords = `Added ${a === 1 ? nameOf(change.added[0]) : count(a)} to Summarize`;
  return (r ? `${addedWords} and removed ${count(r)}.` : `${addedWords}.`) + notFit;
}

// ---- the two outcomes as the picker's buttons ----

/** the picker's two actions. */
export const DRAW = "draw";
export const SUMMARIZE = "summarize";

export interface ActionsInput {
  /** which host opened the picker: its outcome is the primary one (Layers: Draw; Summarize: Summarize these). */
  host: "layers" | "summarize";
  results: readonly PickerResult[];
  /** the collection shown (its choice is what Draw draws), `null` while none is. */
  shown: PickerResult | null;
  /** the shown collection's number of places, as the manifest gives it. */
  n: number | null;
  /** the Summarize list as it stands. */
  places: readonly Place[];
  /** may this collection's places be summarized (areas only)? */
  summarizable: (slug: string) => boolean;
  max?: number;
}

/**
 * The picker's footer buttons for the choice as it stands, primary first by host: **Draw** (refused when the
 * choice is too long to carry in a link) and **Summarize these** (refused when it would change nothing, or the
 * collection's places are not areas), with a note when some ticked places will not fit the list.
 */
export function pickerActions(input: ActionsInput): PickerAction[] {
  const { host, results, shown, n, places, summarizable, max = MAX_PLACES } = input;
  const dc = shown ? drawChoice(shown) : null;
  const draw: PickerAction = {
    id: DRAW,
    label: drawLabel(shown, n),
    primary: host === "layers",
    problem: !shown
      ? "Choose a collection to draw."
      : typeof dc === "object" && dc !== null && "tooMany" in dc
        ? tooManyWords(MAX_SUBSET_IDS)
        : null,
  };
  const areas = results.filter((r) => summarizable(r.slug));
  const change = applyToPlaces(places, areas, { drop: host === "summarize", max });
  const ticked = areas.some((r) => r.selected.size > 0);
  const nothing = !change.added.length && !change.removed.length && !change.notFit;
  const shownIsArea = !shown || summarizable(shown.slug);
  const summarize: PickerAction = {
    id: SUMMARIZE,
    label: "Summarize these",
    primary: host === "summarize",
    problem:
      !shownIsArea && !ticked
        ? "Only areas can be summarized: the places of this collection are lines or points."
        : nothing
          ? ticked
            ? "The ticked places are already in Summarize."
            : "Tick the places to summarize."
          : !change.added.length && !change.removed.length
            ? `Summarize is full: it takes at most ${num(max)} places.`
            : null,
    note: change.notFit
      ? `${num(change.added.length)} will be added to Summarize; ${num(change.notFit)} will not fit (at most ${num(max)} places).`
      : null,
  };
  return host === "summarize" ? [summarize, draw] : [draw, summarize];
}

// ---- Summarize these, from a host that holds only the link (the Layers panel) ----

/** the Summarize list a link holds (`#pl=`). */
export const placesOf = (pl: string | undefined): Place[] => placesFromHash(pl);

/**
 * Summarize these from the Layers panel: the ticked places added to the list `pl` holds (nothing is taken out),
 * and the place to select after (the last one added), or `null` when nothing was added.
 */
export function summarizeIntoLink(
  pl: string | undefined,
  results: readonly PickerResult[],
  max = MAX_PLACES,
): { pl: string | undefined; select: number | null; change: PlacesChange } {
  const change = applyToPlaces(placesFromHash(pl), results, { drop: false, max });
  return {
    pl: change.added.length ? hashFromPlaces(change.places) : pl,
    select: change.added.length ? change.places.length - 1 : null,
    change,
  };
}

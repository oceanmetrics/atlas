// the environmental layer's colour scale (0.23.0): what its `<om-ramp>`'s own chooser is handed (map 0.10.0: one chooser in every
// app, the palettes, Reversed and the colour scale, the same as on the places pages and the Dashboards Map; Ben 2026-12-23: "We need
// consistency across apps"), the domain a grid is held to, and the line under the bar. an ERDDAP grid offers the four modes: this
// day (or month), the places sliced over their whole record (the union of their published records; with none sliced, disabled:
// no place is selected), the whole dataset (its ERDDAP's range) and a custom pair; Copernicus Marine's tiles offer their server's
// range (the default) and a custom pair, which their server draws over (`CmemsSlot.setRange`). the link key is `lscale=`
// (link.ts carries it as written; `scaleOf` here reads it with the package's rule). plain TS in the data layer's lazy chunks (no
// svelte import: tests/lib-no-svelte.test.ts): the words and the context are `@oceanmetrics/map/scale`'s, the reads
// `@oceanmetrics/map/scale/read`'s (import()ed when a fixed mode or the open chooser needs them, with hyparquet), the earlier ids
// `@oceanmetrics/places/alias`'s. no rule is written here.
import {
  domainFor,
  formatScale,
  isUnavailable,
  outsideLine,
  parseScale,
  placesWords,
  providerRange,
  SCALE_MODES,
  SCALE_WHY,
  scaleLine,
  scaleWithin,
  TILE_SCALE_MODES,
  unionPlaceRanges,
  type DatasetRange,
  type PlaceRange,
  type PlacesRange,
  type ScaleContext,
  type ScaleMode,
  type ScaleRead,
} from "@oceanmetrics/map/scale";
import type { PlaceRead, ScaleReads } from "@oceanmetrics/map/scale/read";
import { canonicalPlaceId, earlierPlaceIds } from "@oceanmetrics/places/alias";

type Outside = Parameters<typeof outsideLine>[0];

/**
 * `lscale=` for a layer: a grid's any mode the package reads (none or `day` is this day's own range: undefined), a Copernicus
 * Marine layer's custom pair only (its server's own range is the default), else undefined
 */
export function scaleOf(
  layer: string | null | undefined,
  raw: string | null | undefined,
): string | undefined {
  if (layer?.startsWith("grid:")) return formatScale(parseScale(raw ?? null)) ?? undefined;
  const c = layer?.startsWith("cmems:") ? parseScale(raw ?? null) : null;
  return c?.custom ? (formatScale(c) ?? undefined) : undefined;
}

/** the ERDDAP grid drawn, as the scale reads it */
export interface ScaleGrid {
  /** the dataset's id on its server and the variable drawn */
  dataset: string;
  variable: string;
  /** the server (its ERDDAP root) and the variable's unit as the dataset states it (a kelvin conversion) */
  baseUrl: string;
  unit: string | null;
  grain: "day" | "month";
  /** a layer read from a URL: no statistics are published for it */
  fromUrl: boolean;
  /** the route its server answered on */
  fetch?: typeof fetch;
}

/** what the store hands the state, again on every change */
export interface ScaleProps {
  /** `lscale=` (read with `scaleOf`) */
  value: string | undefined;
  /** an ERDDAP grid; null for tiles */
  grid: ScaleGrid | null;
  /** Copernicus Marine's tiles: the variable and their server's own range (`CmemsSlot.ownRange()`); null for a grid */
  tiles?: { variable: string; range: [number, number] | null } | null;
  /** the statistics root (`<gazetteer>/stats/`) */
  root: string;
  /** the places the grid is sliced over (none: the view), and a place's name */
  placeIds: readonly string[];
  placeName: (id: string) => string;
  /** this slice's own range, the units, the cells beyond the range drawn */
  slice: [number, number] | null;
  units: string | null;
  outside: Outside;
  ondomain: (d: [number, number] | null) => void;
}

/** what `<om-ramp>` is handed (`scale-modes`, `scale`, `scale-context`) and the line under the bar */
export interface ScaleView {
  modes: readonly ScaleMode[];
  value: string | null;
  context: ScaleContext;
  line: string;
}

export interface ScaleState {
  update(p: ScaleProps): void;
  /** the chooser opened: read the places' and the dataset's ranges (each once a page) */
  open(): void;
  destroy(): void;
}

// ---- the reads: one set a page, each answer kept, a failure forgotten ----

let readsP: Promise<ScaleReads> | null = null;
const reads = () => (readsP ??= import("@oceanmetrics/map/scale/read").then((m) => m.scaleReads()));

/** the ids a place's statistics may be published under: its canonical id, the id as drawn, then each earlier one */
export function statsIds(id: string): string[] {
  const c = canonicalPlaceId(id);
  return [...new Set([c, id, ...earlierPlaceIds(c)])];
}

/** the places' records as one range (`unionPlaceRanges`), with the words that name them; null while any is read */
export function placesRead(
  got: readonly ScaleRead<PlaceRead>[],
  name: (id: string) => string,
  ids: readonly string[],
): { range: ScaleRead<PlacesRange>; words: string } {
  const range = unionPlaceRanges(got);
  const one =
    got.length === 1 && got[0] && !isUnavailable(got[0])
      ? (got[0].name ?? name(ids[0]))
      : ids.length === 1
        ? name(ids[0])
        : null;
  const words =
    range && !isUnavailable(range)
      ? placesWords(range, one)
      : (one ?? `the ${ids.length} places drawn`);
  return { range, words };
}

/** the domain the choice holds the grid to: null for this day (and while a fixed mode's range is read or cannot be had) */
export function heldDomain(
  value: string | null | undefined,
  place: ScaleRead<PlaceRange>,
  dataset: ScaleRead<DatasetRange>,
): [number, number] | null {
  const c = parseScale(value ?? null);
  if (c.mode === "day") return null;
  if (c.mode === "custom") return domainFor("custom", { custom: c.custom });
  const r = c.mode === "place" ? place : dataset;
  if (!r || isUnavailable(r)) return null;
  return domainFor(c.mode, c.mode === "place" ? { place: r } : { dataset: r });
}

/** the view of a tile layer's scale: their server's range (the default) or a custom pair; nothing is read */
export function tilesView(p: Pick<ScaleProps, "value" | "tiles" | "units">): ScaleView {
  const choice = scaleWithin(parseScale(p.value ?? null), TILE_SCALE_MODES);
  const own = p.tiles?.range ?? null;
  return {
    modes: TILE_SCALE_MODES,
    value: formatScale(choice),
    line: "",
    context: {
      place: "this place",
      variable: p.tiles?.variable ?? "",
      units: p.units,
      custom: choice.custom,
      datasetRange: own ? providerRange(own[0], own[1]) : { why: SCALE_WHY.noDatasetRange },
    },
  };
}

/** the state of the scale for the layer shown, handing each new view to `onview` */
export function scaleState(first: ScaleProps, onview: (v: ScaleView) => void): ScaleState {
  let p = first;
  let dead = false;
  let asked = false;
  // the two ranges, each for the key it was read for (the places' key: the grid and the ids in order)
  let placeR: { key: string; v: ScaleRead<PlacesRange>; words: string } | null = null;
  let datasetR: { key: string; v: ScaleRead<DatasetRange> } | null = null;
  let sent: string | null = null;
  const gridKey = () => (p.grid ? `${p.grid.baseUrl}|${p.grid.dataset}|${p.grid.variable}` : "");
  const placesKey = () => `${gridKey()}|${p.placeIds.join(",")}`;
  const choice = () => parseScale(p.value ?? null);

  // ---- what is read: a fixed mode's range when the link names it, both once the chooser has opened ----
  function load() {
    const g = p.grid;
    if (!g) return;
    const mode = choice().mode;
    const gk = gridKey(),
      pk = placesKey();
    if ((asked || mode === "place") && placeR?.key !== pk) {
      const ids = [...p.placeIds],
        name = p.placeName,
        root = p.root;
      // more places came into view: the range of those before stays drawn until theirs is read with them
      const before =
        placeR && placeR.key.startsWith(`${gk}|`) && placeR.v && !isUnavailable(placeR.v)
          ? placeR
          : null;
      const why = g.fromUrl ? SCALE_WHY.url : !ids.length ? SCALE_WHY.noPlace : null;
      placeR = { key: pk, v: why ? { why } : (before?.v ?? null), words: before?.words ?? "" };
      if (!why) {
        void reads()
          .then((r) =>
            Promise.all(
              ids.map((id) =>
                r.place({ root, dataset: g.dataset, variable: g.variable, ids: statsIds(id) }),
              ),
            ),
          )
          .then(
            (got) => {
              if (dead || placesKey() !== pk) return;
              const u = placesRead(got, name, ids);
              placeR = { key: pk, v: u.range, words: u.words };
              draw();
            },
            () => {
              if (!dead && placesKey() === pk) {
                placeR = { key: pk, v: { why: SCALE_WHY.statsFailed }, words: "" };
                draw();
              }
            },
          );
      }
    }
    if ((asked || mode === "dataset") && datasetR?.key !== gk) {
      datasetR = { key: gk, v: null };
      void reads()
        .then((r) =>
          r.dataset({
            baseUrl: g.baseUrl,
            dataset: g.dataset,
            variable: g.variable,
            unit: g.unit,
            fetch: g.fetch,
          }),
        )
        .then(
          (v) => {
            if (!dead && gridKey() === gk) {
              datasetR = { key: gk, v };
              draw();
            }
          },
          () => {
            if (!dead && gridKey() === gk) {
              datasetR = { key: gk, v: { why: SCALE_WHY.datasetFailed } };
              draw();
            }
          },
        );
    }
  }

  function context(): ScaleContext {
    const pr = placeR?.key === placesKey() ? placeR : null;
    const n = p.placeIds.length;
    return {
      place:
        pr?.words ||
        (n === 1 ? p.placeName(p.placeIds[0]) : n ? `the ${n} places drawn` : "this place"),
      variable: p.grid?.variable ?? "",
      grain: p.grid?.grain,
      units: p.units,
      slice: p.slice,
      placeRange:
        pr?.v ??
        (p.grid?.fromUrl ? { why: SCALE_WHY.url } : !n ? { why: SCALE_WHY.noPlace } : null),
      datasetRange: datasetR?.key === gridKey() ? datasetR.v : null,
      custom: choice().custom,
    };
  }

  // ---- the view, and the domain sent back when it changes ----
  function draw() {
    if (dead) return;
    if (!p.grid) return void onview(tilesView(p));
    const c = context(),
      ch = choice();
    const d = heldDomain(p.value, c.placeRange ?? null, c.datasetRange ?? null);
    const k = d ? d.join(":") : "";
    if (k !== sent) {
      sent = k;
      p.ondomain(d);
    }
    const beyond = ch.mode === "day" ? null : outsideLine(p.outside);
    const line = beyond ? `${scaleLine(ch, c)} ${beyond}` : scaleLine(ch, c);
    onview({ modes: SCALE_MODES, value: formatScale(ch), context: c, line });
  }

  load();
  draw();
  return {
    update(next) {
      // another layer: its domain is sent again (null until its range is read), never the last layer's
      const nk = next.grid ? `${next.grid.baseUrl}|${next.grid.dataset}|${next.grid.variable}` : "";
      if (nk !== gridKey()) {
        sent = null;
        asked = false;
      }
      p = next;
      load();
      draw();
    },
    open() {
      asked = true;
      load();
      draw();
    },
    destroy() {
      dead = true;
    },
  };
}

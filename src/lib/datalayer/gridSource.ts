// the data layer's ERDDAP slice (0.20.0): a `SliceSource` of `@oceanmetrics/engine` over what the layer is cut to, the
// lazy engine chunk (DuckDB-WASM on the Atlas's own self-hosted bundles, src/lib/engine/bundles.ts; Apache Arrow; the
// mask), loaded with the first slice and never on the first load. two regions:
// - the places drawn (the list's, then the drawn boundaries' in view, rules.ts `slicePlaces`): one lobe or two per
//   place (split at 180), each masked by its own place; a place too large for the grid is left out and counted.
// - the view: its box (two lobes across 180), every cell of the box at a stride that keeps the slice within
//   `VIEW_CELLS` (rules.ts `viewStride`): the axes the slice keys on are strided, and so is each slab request.
// every request goes through the patient fetch (or, for a server read from a URL, the route it answered on).
import { DUCKDB_BUNDLES, duckdb } from "../engine/bundles";
import {
  Engine,
  connectBrowser,
  fetchTimeAxis,
  lobeAxes,
  lobeMasks,
  patientFetch,
  pickStep,
  placeLobes,
  sliceSource,
  toDataset,
  type SliceSource,
} from "@oceanmetrics/engine";
import { axisSteps, overBudget, type StepPick } from "@oceanmetrics/map/layers";
import {
  strided,
  strideUrl,
  viewHeld,
  viewPolygons,
  viewStride,
  type Box,
  type Sliced,
} from "./rules";

const erddapFetch = ((input: RequestInfo | URL, init?: RequestInit) =>
  patientFetch(String(input), init)) as typeof fetch;

let engine: Engine | null = null;
const theEngine = () => (engine ??= new Engine(() => connectBrowser(duckdb, DUCKDB_BUNDLES)));

/** a place of the slice: its id, its name and its geometry as published (split at 180) */
export interface SlicePlace {
  id: string;
  name: string;
  geometry: { type: string; coordinates: unknown };
}

export type Region =
  { kind: "places"; places: SlicePlace[]; inView: number } | { kind: "view"; box: Box };

export interface GridSource {
  /** null when the view is held (rules.ts `viewHeld`): nothing is asked of the server */
  source: SliceSource | null;
  /** what was sliced, in the legend's terms */
  sliced: Sliced;
  lobes: number;
}

const boxPolygon = ([w, s, e, n]: Box) => ({
  type: "Polygon",
  coordinates: [
    [
      [w, s],
      [e, s],
      [e, n],
      [w, n],
      [w, s],
    ],
  ],
});

/** the slice over a region of `collection`'s variable */
export async function prepareGridSource(
  collection: unknown,
  variableName: string,
  region: Region,
  fetchFn: typeof fetch = erddapFetch,
  /** "Slice anyway": slice the view at whatever stride it takes */
  force = false,
): Promise<GridSource> {
  const eng = theEngine();
  const ds = toDataset(collection);
  const variable = ds.variables.find((v) => v.name === variableName);
  if (!variable) throw new Error(`${ds.id} has no variable ${variableName}`);
  const step = axisSteps(collection as Parameters<typeof axisSteps>[0]);
  if (region.kind === "places") {
    const lobes: ReturnType<typeof placeLobes> = [];
    const names: string[] = [];
    let skipped = 0;
    for (const p of region.places) {
      const own = placeLobes({ place_id: p.id, geometry: p.geometry as never });
      if (!own.length || overBudget(own, step)) {
        skipped++;
        continue;
      }
      lobes.push(...own);
      names.push(p.name);
    }
    if (!lobes.length)
      throw new Error(
        "the places drawn are too large to slice at this grid; zoom in, or draw fewer",
      );
    const axes = await lobeAxes(ds, lobes, { fetch: fetchFn });
    const { cells } = lobeMasks(ds, lobes, axes);
    return {
      source: sliceSource({
        dataset: ds,
        variable,
        axes,
        mask: cells,
        engine: eng,
        fetch: fetchFn,
      }),
      sliced: { kind: "places", names, inView: region.inView, skipped },
      lobes: lobes.length,
    };
  }
  const lobes = viewPolygons(region.box).flatMap((b, i) =>
    placeLobes({ place_id: `view-${i}`, geometry: boxPolygon(b) as never }),
  );
  const full = await lobeAxes(ds, lobes, { fetch: fetchFn });
  const k = viewStride(full.reduce((s, a) => s + a.lon.length * a.lat.length, 0));
  if (viewHeld(k, force))
    return { source: null, sliced: { kind: "held", stride: k }, lobes: lobes.length };
  const axes = full.map((a) => ({ lon: strided(a.lon, k), lat: strided(a.lat, k) }));
  const { cells } = lobeMasks(ds, lobes, axes);
  const strideFetch = ((input: RequestInfo | URL, init?: RequestInit) =>
    fetchFn(strideUrl(String(input), k), init)) as typeof fetch;
  return {
    source: sliceSource({
      dataset: ds,
      variable,
      axes,
      mask: cells,
      engine: eng,
      fetch: strideFetch,
    }),
    sliced: { kind: "view", stride: k, cells: cells.length },
    lobes: lobes.length,
  };
}

/** the step a period draws on the dataset's own time axis (null `t`: the last) and the record's last day (the engine reads
 * the axis once a url) */
export async function stepFor(
  collection: unknown,
  t: string | null,
  fetchFn: typeof fetch = erddapFetch,
): Promise<{ step: StepPick | null; latest: string | null }> {
  const ds = toDataset(collection);
  const a = await fetchTimeAxis(ds.baseUrl, ds.datasetId, { fetch: fetchFn });
  const last = a.steps[a.steps.length - 1] ?? null;
  return { step: pickStep(a, t), latest: last ? last.slice(0, 10) : null };
}

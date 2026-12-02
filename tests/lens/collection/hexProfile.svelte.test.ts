// The profile of a clicked HEXAGON in the REAL runes-based lens state (the "runes" project of vitest.config.ts):
// the other half of `atlas:profile`, beside the clicked raster point of sdmViews.svelte.test.ts. A hexagon is
// its FID, so a sibling Item answers with its own column of the values table at that FID, and a table source
// is keyed by the FID itself (no grid cell to compute). The collection is the synthetic biotrack_indicators
// (group x season x metric, one wide values table), which carries no hint: a fetch override adds one, and the
// last test proves the collection as published reads exactly as it did. The map is a stub; the hex click is
// captured from the layer's own interaction, so a test "clicks" through the lens's real handler.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { flushSync } from "svelte";
import { afterEach, describe, expect, it, vi, type Mock } from "vitest";
import type { CollectionLens } from "../../../src/lens/collection/state.svelte";
import type { Loaded } from "../../../src/lib/catalog/load";
import type { ProfileTableRows } from "../../../src/lib/catalog/profileTable";
import type { ValueColumn, ValuesSpec } from "../../../src/lib/catalog/values";
import type { HexInteractionOptions } from "../../../src/lib/map/layers/hex";
import type { MapHandle } from "../../../src/lib/map/map";
import { FIXTURE_BASE, fakeFetch, jsonResponse } from "../../catalog/support";

const captured: { opts: HexInteractionOptions | null } = { opts: null };
vi.mock("../../../src/lib/map/layers/hex", async (orig) => ({
  ...(await orig<typeof import("../../../src/lib/map/layers/hex")>()),
  installHexInteraction: (_map: unknown, opts: HexInteractionOptions) => {
    captured.opts = opts;
    return { destroy: () => void (captured.opts = null) };
  },
}));

const { createCollectionLens } = await import("../../../src/lens/collection/state.svelte");
const { createCellSelection } = await import("../../../src/lib/catalog/cellSelection");
const { createSelStore } = await import("../../../src/lib/state/sel.svelte");

const CATALOG = join(__dirname, "../../fixtures/catalog");
const COLLECTION_URL = `${FIXTURE_BASE}biotrack_indicators/collection.json`;
const VALUES_URL = `${FIXTURE_BASE}biotrack_indicators/values.parquet`;
const TABLE_URL = `${FIXTURE_BASE}biotrack_indicators/cells_long.parquet`;

// ---- the synthetic data ----

// three hexagons; the values table has one column per Item. 103 is missing from the winter columns (the model
// has no winter value there) and 102 holds an explicit null for sharks in winter
const FIDS = [101, 102, 103];
const COLUMNS: Record<string, ValueColumn> = {
  all_summer_richness: { fids: FIDS, values: [0.61, 0.72, 0.83] },
  all_winter_richness: { fids: [101, 102], values: [0.41, 0.42] },
  shark_summer_richness: { fids: FIDS, values: [0.31, 0.52, 0.73] },
  shark_winter_richness: { fids: [101, 102], values: [0.11, null] },
  all_summer_uncertainty: { fids: FIDS, values: [0.06, 0.07, 0.08] },
  all_winter_uncertainty: { fids: [101, 102], values: [0.04, 0.05] },
  shark_summer_uncertainty: { fids: FIDS, values: [0.03, 0.05, 0.07] },
  shark_winter_uncertainty: { fids: [101, 102], values: [0.01, 0.02] },
};
/** the long table of the group profile: every cell, group, season and metric, offset by 1 so that a value read
 * from it is never mistaken for one read from a sibling's column. Its key column is `cell_fid`. */
const TABLE: ProfileTableRows = Object.entries(COLUMNS).flatMap(([name, col]) => {
  const [group, season, metric] = name.split("_");
  return col.fids.map((fid, i) => ({
    cell_fid: fid,
    group,
    season,
    metric,
    value: col.values[i] === null ? null : 1 + (col.values[i] as number),
  }));
});

const SEASON = { dimension: "season", layout: "line" };
const GROUP = { dimension: "group", layout: "bars", source: { asset: "cells_long" } };

/** biotrack_indicators with `hint` as its `atlas:profile` and the long table among its assets. */
const withHint =
  (hint: unknown) =>
  (url: string): Response | undefined => {
    if (url !== COLLECTION_URL) return undefined;
    const c = JSON.parse(
      readFileSync(join(CATALOG, "biotrack_indicators/collection.json"), "utf8"),
    );
    c["atlas:profile"] = hint;
    c.assets.cells_long = {
      href: "./cells_long.parquet",
      type: "application/vnd.apache.parquet",
      roles: ["data"],
      "sdm:spatial_key": { column: "cell_fid", scheme: "places" },
    };
    return jsonResponse(c);
  };

// ---- the harness ----

type ReadValues = (source: string | ArrayBuffer, spec: ValuesSpec) => Promise<Loaded<ValueColumn>>;
const answer = (spec: ValuesSpec): Loaded<ValueColumn> => ({
  ok: true,
  value: COLUMNS[spec.valueColumn],
});

let lens: CollectionLens;
let stop: (() => void) | null = null;
let readValues: Mock<ReadValues>;
let readTable: Mock<(source: string | ArrayBuffer) => Promise<ProfileTableRows | null>>;

const settle = (check: () => void) =>
  vi.waitFor(() => {
    flushSync();
    check();
  });
/** the value columns read so far, sorted, each once however often it was asked for. */
const columnsRead = () => [...new Set(readValues.mock.calls.map((c) => c[1].valueColumn))].sort();
const pointsOf = (i: number) => lens.profiles[i].points.map((p) => [p.key, p.value, p.current]);

async function open(
  item: string,
  o: {
    override?: (url: string) => Response | undefined;
    table?: ProfileTableRows | null;
    values?: ReadValues;
  } = {},
): Promise<void> {
  vi.stubGlobal("history", { state: null, replaceState: () => undefined });
  readValues = vi.fn<ReadValues>(o.values ?? (async (_url, spec) => answer(spec)));
  readTable = vi.fn(async () => (o.table === undefined ? TABLE : o.table));
  // a map that answers every call the hex painter makes with nothing
  const map = {
    on: () => undefined,
    off: () => undefined,
    getSource: () => undefined,
    setFeatureState: () => undefined,
    getCanvas: () => ({ style: { cursor: "" } }),
    queryRenderedFeatures: () => [],
    project: ([lon, lat]: [number, number]) => ({ x: lon, y: lat }),
  };
  const handle = {
    map,
    camera: () => ({ lon: -90, lat: 25, zoom: 5 }),
    flyTo: vi.fn(),
    flyToBounds: vi.fn(),
  } as unknown as MapHandle;
  const selStore = createSelStore({
    search: `?c=biotrack_indicators&i=${item}&catalog=${encodeURIComponent(FIXTURE_BASE)}`,
    hash: "",
    pathname: "/",
  });
  stop = $effect.root(() => {
    lens = createCollectionLens({
      selStore,
      mapHandle: () => handle,
      cellSelection: createCellSelection(),
      loadOptions: {
        base: FIXTURE_BASE,
        fetchImpl: fakeFetch(o.override).fetch,
        cache: new Map(),
      },
      readValues,
      readProfileTable: readTable,
      fetchStyle: async () => null,
      valueSource: { pointValue: async () => null, pointValues: async () => ({ values: [] }) },
      cogExtent: { get: async () => null, size: 0, requests: 0 },
      histogram: { get: async () => null, size: 0, clear: () => undefined },
      rescale: { get: async () => null, size: 0, clear: () => undefined },
      storage: null,
    });
  });
  await settle(() => {
    expect(lens.item?.id).toBe(item);
    expect(lens.values).not.toBeNull();
    expect(captured.opts).not.toBeNull();
  });
}

/** a click on hexagon `fid`: the layer's interaction reports the cell with the value the lens holds for it. */
function click(fid: number): void {
  const o = captured.opts!;
  o.onClick({ fid, value: o.valueOf(fid) ?? null, lngLat: [-90, 25] });
  flushSync();
}

afterEach(() => {
  stop?.();
  stop = null;
  vi.unstubAllGlobals();
});

describe("the profile of a clicked hexagon (atlas:profile on a hex collection)", () => {
  it("none before a click; after it, each sibling Item's own column of the values table at that FID", async () => {
    await open("shark_summer_richness", { override: withHint(SEASON) });
    expect(lens.profiles).toEqual([]);
    click(102);
    expect(lens.cell).toMatchObject({ collection: "biotrack_indicators", fid: 102, value: 0.52 });
    await settle(() => expect(lens.profiles[0]?.loading).toBe(false));
    expect(lens.profiles).toHaveLength(1);
    expect(lens.profiles[0].spec).toMatchObject({ dimension: "season", layout: "line" });
    expect(lens.profiles[0].subject).toBe("Sharks · Richness");
    // summer is the column on the map; winter holds an explicit null for this cell: no data, never 0
    expect(pointsOf(0)).toEqual([
      ["summer", 0.52, true],
      ["winter", null, false],
    ]);
    click(101);
    await settle(() =>
      expect(pointsOf(0)).toEqual([
        ["summer", 0.31, true],
        ["winter", 0.11, false],
      ]),
    );
  });

  it("reads the sibling's column once, from the Item's own values asset, and no other group's", async () => {
    await open("shark_summer_richness", { override: withHint(SEASON) });
    const before = columnsRead();
    expect(before).not.toContain("shark_winter_richness");
    click(102);
    await settle(() => expect(lens.profiles[0]?.loading).toBe(false));
    click(101);
    click(103);
    await settle(() => expect(pointsOf(0)[0]).toEqual(["summer", 0.73, true]));
    // a click always read the other metric of the same group and season (`lens.siblings`); the profile adds
    // exactly the winter column of the same group and metric, and three clicks read it once
    expect(columnsRead().filter((c) => !before.includes(c))).toEqual([
      "shark_summer_uncertainty",
      "shark_winter_richness",
    ]);
    const winter = readValues.mock.calls.filter(
      (c) => c[1].valueColumn === "shark_winter_richness",
    );
    expect(winter).toEqual([
      [VALUES_URL, { keyColumn: "FID", valueColumn: "shark_winter_richness" }],
    ]);
    expect(columnsRead().some((c) => c.startsWith("all_"))).toBe(false);
    expect(readTable).not.toHaveBeenCalled();
  });

  it("is loading until the sibling's column lands, and shows the value then", async () => {
    let land: (v: Loaded<ValueColumn>) => void = () => undefined;
    const pending = new Promise<Loaded<ValueColumn>>((resolve) => (land = resolve));
    await open("shark_summer_richness", {
      override: withHint(SEASON),
      values: async (_url, spec) =>
        spec.valueColumn === "shark_winter_richness" ? pending : answer(spec),
    });
    click(101);
    await settle(() => expect(lens.profiles).toHaveLength(1));
    // the column on the map answers at once; the sibling is not read yet: null meanwhile, and loading
    expect(lens.profiles[0].loading).toBe(true);
    expect(pointsOf(0)).toEqual([
      ["summer", 0.31, true],
      ["winter", null, false],
    ]);
    land(answer({ keyColumn: "FID", valueColumn: "shark_winter_richness" }));
    await settle(() => expect(lens.profiles[0].loading).toBe(false));
    expect(pointsOf(0)[1]).toEqual(["winter", 0.11, false]);
  });

  it("a hexagon the sibling's column does not hold is no data", async () => {
    await open("shark_summer_richness", { override: withHint(SEASON) });
    click(103);
    await settle(() => expect(lens.profiles[0]?.loading).toBe(false));
    expect(pointsOf(0)).toEqual([
      ["summer", 0.73, true],
      ["winter", null, false],
    ]);
  });

  // regression: a sibling whose column could not be read left the profile `loading` for ever (nothing lands in
  // the column cache, so its value stayed "not read yet"); a read that fails is no data, and the next click asks
  // again
  it("REGRESSION: a sibling's column that cannot be read is no data, not a profile that loads for ever", async () => {
    let down = true;
    await open("shark_summer_richness", {
      override: withHint(SEASON),
      values: async (url, spec) =>
        spec.valueColumn === "shark_winter_richness" && down
          ? {
              ok: false,
              error: { kind: "http", url: String(url), message: "HTTP 503", status: 503 },
            }
          : answer(spec),
    });
    const winterReads = () =>
      readValues.mock.calls.filter((c) => c[1].valueColumn === "shark_winter_richness").length;
    click(101);
    await settle(() => expect(lens.profiles[0]?.loading).toBe(false));
    expect(pointsOf(0)).toEqual([
      ["summer", 0.31, true],
      ["winter", null, false],
    ]);
    expect(winterReads()).toBe(1);
    // the failure is of that click: the next one reads the column again, and shows it once it answers
    down = false;
    click(102);
    await settle(() => expect(winterReads()).toBe(2));
    click(101);
    await settle(() =>
      expect(pointsOf(0)).toEqual([
        ["summer", 0.31, true],
        ["winter", 0.11, false],
      ]),
    );
    expect(lens.profiles[0].loading).toBe(false);
  });

  it("follows the Item on the map: another season's Item keeps the cell and moves the current point", async () => {
    await open("shark_summer_richness", { override: withHint(SEASON) });
    click(101);
    await settle(() => expect(lens.profiles[0]?.loading).toBe(false));
    lens.selectDim("season", "winter");
    await settle(() => {
      expect(lens.item?.id).toBe("shark_winter_richness");
      expect(pointsOf(0)).toEqual([
        ["summer", 0.31, false],
        ["winter", 0.11, true],
      ]);
    });
  });
});

describe("a table source of a hex collection", () => {
  it("TABLE SOURCE: is read once, by the hexagon's FID in the key column the asset names", async () => {
    await open("shark_summer_richness", { override: withHint([SEASON, GROUP]) });
    click(102);
    await settle(() => expect(lens.profiles.map((p) => p.loading)).toEqual([false, false]));
    expect(lens.profiles.map((p) => p.spec.layout)).toEqual(["line", "bars"]);
    // the rows of cell_fid 102 for summer richness, one per group (the table's values are the columns' + 1)
    expect(pointsOf(1)).toEqual([
      ["all", 1.72, false],
      ["shark", 1.52, true],
    ]);
    expect(readTable.mock.calls).toEqual([[TABLE_URL]]);
    // the table answered the group profile: no other group's column was read for it
    expect(columnsRead().some((c) => c.startsWith("all_"))).toBe(false);
    // the season profile names no table: its sibling's column still answers
    expect(pointsOf(0)).toEqual([
      ["summer", 0.52, true],
      ["winter", null, false],
    ]);
    click(103);
    await settle(() =>
      expect(pointsOf(1)).toEqual([
        ["all", 1.83, false],
        ["shark", 1.73, true],
      ]),
    );
    expect(readTable).toHaveBeenCalledTimes(1);
  });

  it("a hexagon the table does not hold is no data in every bar", async () => {
    await open("shark_winter_richness", { override: withHint(GROUP) });
    click(103);
    await settle(() => expect(lens.profiles[0]?.loading).toBe(false));
    expect(pointsOf(0)).toEqual([
      ["all", null, false],
      ["shark", null, true],
    ]);
  });

  it("FALLBACK: an unreadable table hands the profile to the sibling Items' columns", async () => {
    await open("shark_summer_richness", { override: withHint(GROUP), table: null });
    click(102);
    await settle(() => expect(lens.profiles[0]?.loading).toBe(false));
    expect(pointsOf(0)).toEqual([
      ["all", 0.72, false],
      ["shark", 0.52, true],
    ]);
    expect(readTable).toHaveBeenCalledTimes(1);
    expect(columnsRead()).toContain("all_summer_richness");
  });
});

describe("a hex collection without the hint (the 1.0.0 shape)", () => {
  it("has no profile, reads no table and no other season's or group's column on a click", async () => {
    await open("shark_summer_richness");
    const before = columnsRead();
    click(102);
    expect(lens.cell).toMatchObject({ fid: 102, value: 0.52 });
    // the sibling metric of the same group and season is what a click always read; let it land
    await settle(() => expect(columnsRead()).toContain("shark_summer_uncertainty"));
    await new Promise((r) => setTimeout(r, 20));
    flushSync();
    expect(lens.profiles).toEqual([]);
    expect(readTable).not.toHaveBeenCalled();
    expect(
      columnsRead().filter((c) => !before.includes(c) && c !== "shark_summer_uncertainty"),
    ).toEqual([]);
    expect(columnsRead().some((c) => c.includes("winter") || c.startsWith("all_"))).toBe(false);
  });
});

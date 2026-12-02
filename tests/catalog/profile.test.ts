// The generic profile hook (`atlas:profile`, src/lib/catalog/profile.ts): one fixture per rule. The hint says
// how to draw; the values come from `cube:dimensions`, the sibling Items and (optionally) one long table. The
// `atlas:flower` alias must keep answering exactly what `flowerPetalsFor` answered.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { flowerPetalsFor } from "../../src/lib/catalog/flower";
import { hookSpec, hooksOf, unknownHooks } from "../../src/lib/catalog/hooks";
import { loadCatalog, loadItems, type CollectionEntry } from "../../src/lib/catalog/load";
import {
  PROFILE_FALLBACK_LAYOUT,
  PROFILE_HOOK,
  PROFILE_LAYOUTS,
  assetGridOf,
  flowerInputsOf,
  flowerRescaleTop,
  gridCellOf,
  meanOf,
  parseProfileHint,
  profileDomain,
  profileFromRows,
  profileSiblings,
  profileDimension,
  profileSummary,
  profileViewOf,
  profilesOf,
  type ProfileSpec,
} from "../../src/lib/catalog/profile";
import { readProfileTable } from "../../src/lib/catalog/profileTable";
import type { StacCollection, StacItem } from "../../src/lib/catalog/types";
import { DEMO_DIR, demoCollection, demoItems } from "./sdm/demo";
import { FIXTURE_BASE, fakeFetch } from "./support";

const withHint = (hint: unknown): StacCollection => demoCollection({ [PROFILE_HOOK]: hint });
const PRESENT_JAN = { scenario: "present", month: "1" };

describe("parseProfileHint: the hint is one object or a list, read leniently", () => {
  it("the closed list of layouts is flower, line, bars; an unknown one falls back to bars", () => {
    expect([...PROFILE_LAYOUTS]).toEqual(["flower", "line", "bars"]);
    expect(PROFILE_FALLBACK_LAYOUT).toBe("bars");
  });

  it("reads the demo collection's three hints in order", () => {
    expect(parseProfileHint(demoCollection())).toEqual([
      {
        dimension: "month",
        layout: "line",
        title: "Seasonal cycle",
        source: { asset: "seasonal" },
      },
      { dimension: "scenario", layout: "bars", title: "Scenarios" },
      { dimension: "month", layout: "flower", title: "Seasonal rose" },
    ]);
  });

  it("one object is a list of one; composite and the table's columns are carried", () => {
    const hint = {
      dimension: "month",
      layout: "line",
      composite: "annual",
      source: { asset: "t", dimension_column: "mon", value_column: "p" },
    };
    expect(parseProfileHint(withHint(hint))).toEqual([
      {
        dimension: "month",
        layout: "line",
        composite: "annual",
        source: { asset: "t", dimensionColumn: "mon", valueColumn: "p" },
      },
    ]);
  });

  it("HINT FALLBACK: a layout this build does not know is drawn as bars and says what was asked", () => {
    expect(parseProfileHint(withHint({ dimension: "month", layout: "ridgeline" }))).toEqual([
      { dimension: "month", layout: "bars", unknownLayout: "ridgeline" },
    ]);
  });

  it("HINT FALLBACK: no layout at all is bars, with nothing unknown to report", () => {
    expect(parseProfileHint(withHint({ dimension: "month" }))).toEqual([
      { dimension: "month", layout: "bars" },
    ]);
  });

  it("an entry without a dimension is dropped; a hint with no usable entry is null", () => {
    expect(
      parseProfileHint(withHint([{ layout: "line" }, { dimension: "month", layout: "line" }])),
    ).toEqual([{ dimension: "month", layout: "line" }]);
    for (const bad of [null, undefined, "line", 7, [], [{}], { layout: "flower" }, [["month"]]]) {
      expect(parseProfileHint(withHint(bad))).toBeNull();
    }
    expect(parseProfileHint(null)).toBeNull();
  });

  it("a source without an asset is ignored (the sibling Items answer)", () => {
    expect(parseProfileHint(withHint({ dimension: "month", layout: "line", source: {} }))).toEqual([
      { dimension: "month", layout: "line" },
    ]);
  });
});

describe("the registry: atlas:profile is a hook of its own, and never breaks an older reading", () => {
  it("a collection that declares it usably lists it; a malformed one degrades to the generic lens", () => {
    expect(hooksOf(demoCollection())).toEqual([PROFILE_HOOK]);
    expect(hookSpec(demoCollection(), PROFILE_HOOK)).toHaveLength(3);
    const broken = withHint({ layout: "line" });
    expect(hooksOf(broken)).toEqual([]);
    expect(unknownHooks(broken)).toEqual([]);
  });

  it("a hint from a newer catalog is reported as unknown and the collection still loads", () => {
    const newer = demoCollection({ "atlas:ridgeline": { dimension: "month" } });
    expect(unknownHooks(newer)).toEqual(["atlas:ridgeline"]);
    expect(hooksOf(newer)).toEqual([PROFILE_HOOK]);
  });
});

describe("profilesOf: atlas:flower is the same view with layout flower (the alias)", () => {
  let entry: CollectionEntry;
  let items: StacItem[];
  beforeAll(async () => {
    const o = { base: FIXTURE_BASE, fetchImpl: fakeFetch().fetch, cache: new Map() };
    const cat = await loadCatalog(o);
    if (!cat.ok) throw new Error("catalog fixture");
    entry = cat.value.entries.find((e) => e.id === "aquamaps_eov")!;
    const res = await loadItems(entry, o);
    if (!res.ok) throw new Error("items fixture");
    items = res.value.items;
  });

  it("a collection with only atlas:flower gets one flower profile, marked as the alias", () => {
    expect(profilesOf(entry.collection)).toEqual([
      { dimension: "eov", layout: "flower", composite: "all", alias: true },
    ]);
    expect(parseProfileHint(entry.collection)).toBeNull();
    expect(hooksOf(entry.collection)).toContain("atlas:flower");
    expect(hooksOf(entry.collection)).not.toContain(PROFILE_HOOK);
  });

  it("atlas:profile wins when a collection writes both; neither gives none", () => {
    const both = { ...entry.collection!, [PROFILE_HOOK]: { dimension: "eov", layout: "bars" } };
    expect(profilesOf(both as StacCollection)).toEqual([{ dimension: "eov", layout: "bars" }]);
    expect(profilesOf(demoCollection({ [PROFILE_HOOK]: undefined }))).toEqual([]);
    expect(profilesOf(null)).toEqual([]);
  });

  // REGRESSION (additive change): the flower drawn through the profile view is the flower `atlas:flower` drew.
  it("ALIAS PARITY: the profile view feeds the flower exactly what flowerPetalsFor fed it", () => {
    const bands = [50, 80, 60, 40, 20, null, 255, 50, 5];
    const selected = { eov: "all", metric: "risk" };
    const old = flowerPetalsFor(entry, items, selected, { values: bands })!;
    const [spec] = profilesOf(entry.collection);
    const view = profileViewOf({
      spec,
      collection: entry.collection,
      items,
      selected,
      valueOf: (s) => {
        const bidx = Object.values(s.item?.assets ?? {})
          .map((a) => a["atlas:bidx"])
          .find((b): b is number => typeof b === "number");
        const v = bidx ? bands[bidx - 1] : null;
        // the Byte nodata of the fixture, as `bandValueOf` reads it
        return v === 255 ? null : v;
      },
    })!;
    const now = flowerInputsOf(view, flowerRescaleTop(spec, [0, 1]));
    expect(now.components).toEqual(old.components);
    expect(now.center).toBe(old.center);
    expect(now.compositeLabel).toBe(old.compositeLabel);
    expect(view.subject).toBe(old.subject);
  });
});

describe("profileViewOf: one point per value of the dimension, in the cube's order", () => {
  const collection = demoCollection();
  const items = demoItems();
  const line: ProfileSpec = { dimension: "month", layout: "line", title: "Seasonal cycle" };
  const monthOf = (it: StacItem | null): number => Number(it?.properties?.["sdm:month"]);

  it("the dimension and its siblings come from cube:dimensions and the Items' place in it", () => {
    const dim = profileDimension(line, collection, items)!;
    expect(dim.values.map((v) => v.label)).toEqual([
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec",
    ]);
    const sibs = profileSiblings(dim, items, { scenario: "ssp585", month: "1" });
    expect(sibs.map((s) => s.item?.id)).toEqual(
      Array.from({ length: 12 }, (_, i) => `ssp585_m${String(i + 1).padStart(2, "0")}`),
    );
  });

  it("shapes a line: 12 points, the current one flagged, the other dimension as the subject", () => {
    const view = profileViewOf({
      spec: line,
      collection,
      items,
      selected: { scenario: "ssp245", month: "3" },
      valueOf: (s) => monthOf(s.item) / 100,
    })!;
    expect(view.title).toBe("Seasonal cycle");
    expect(view.subject).toBe("SSP2-4.5 (2050)");
    expect(view.points.map((p) => p.value)).toEqual([
      0.01, 0.02, 0.03, 0.04, 0.05, 0.06, 0.07, 0.08, 0.09, 0.1, 0.11, 0.12,
    ]);
    expect(view.points.filter((p) => p.current).map((p) => p.key)).toEqual(["3"]);
    expect(view.composite).toBeNull();
    expect(view.loading).toBe(false);
  });

  it("the heading falls back to the dimension's own label", () => {
    const view = profileViewOf({
      spec: { dimension: "scenario", layout: "bars" },
      collection,
      items,
      selected: PRESENT_JAN,
      valueOf: () => 1,
    })!;
    expect(view.title).toBe("Scenario");
    expect(view.subject).toBe("Jan");
    expect(view.points.map((p) => p.label)).toEqual([
      "Present (2000-2020)",
      "SSP2-4.5 (2050)",
      "SSP5-8.5 (2050)",
    ]);
  });

  it("no data is null, never zero; a value not read yet marks the view as loading", () => {
    const view = profileViewOf({
      spec: line,
      collection,
      items,
      selected: PRESENT_JAN,
      valueOf: (s) => (monthOf(s.item) === 2 ? null : monthOf(s.item) === 3 ? undefined : NaN),
    })!;
    expect(view.points.every((p) => p.value === null)).toBe(true);
    expect(view.loading).toBe(true);
  });

  it("a value of the dimension with no Item is a point without data (the reader decides)", () => {
    const fewer = items.filter((i) => i.id !== "present_m06");
    const view = profileViewOf({
      spec: line,
      collection,
      items: fewer,
      selected: PRESENT_JAN,
      valueOf: (s) => (s.item ? 0.5 : null),
    })!;
    expect(view.points).toHaveLength(12);
    expect(view.points[5].value).toBeNull();
    expect(view.points[4].value).toBe(0.5);
  });

  it("an Item marked atlas:absent is never read: null with its note", () => {
    const marked = items.map((i) =>
      i.id === "present_m02"
        ? ({ ...i, properties: { ...i.properties, "atlas:absent": true } } as StacItem)
        : i,
    );
    const asked: string[] = [];
    const view = profileViewOf({
      spec: line,
      collection,
      items: marked,
      selected: PRESENT_JAN,
      valueOf: (s) => (asked.push(s.value), 0.2),
    })!;
    expect(asked).not.toContain("2");
    expect(view.points[1]).toMatchObject({ value: null });
    expect(typeof view.points[1].note).toBe("string");
  });

  it("a composite is the whole, never a point; a flower without one gets the mean at its centre", () => {
    const withWhole = profileViewOf({
      spec: { dimension: "scenario", layout: "bars", composite: "present" },
      collection,
      items,
      selected: PRESENT_JAN,
      valueOf: (s) => (s.value === "present" ? 0.9 : 0.3),
    })!;
    expect(withWhole.points.map((p) => p.key)).toEqual(["ssp245", "ssp585"]);
    expect(withWhole.composite).toEqual({
      label: "Present (2000-2020)",
      value: 0.9,
      derived: false,
    });

    const rose = profileViewOf({
      spec: { dimension: "scenario", layout: "flower" },
      collection,
      items,
      selected: PRESENT_JAN,
      valueOf: (s) => (s.value === "present" ? 0.2 : s.value === "ssp245" ? 0.4 : null),
    })!;
    expect(rose.composite).toMatchObject({ label: "Mean", derived: true });
    expect(rose.composite!.value).toBeCloseTo(0.3, 12);
  });

  it("a dimension that is not in the cube gives no view", () => {
    expect(
      profileViewOf({
        spec: { dimension: "depth", layout: "line" },
        collection,
        items,
        selected: PRESENT_JAN,
        valueOf: () => 1,
      }),
    ).toBeNull();
  });

  it("meanOf ignores nulls and is null for none", () => {
    expect(meanOf([1, null, 3])).toBe(2);
    expect(meanOf([null, null])).toBeNull();
    expect(meanOf([])).toBeNull();
  });
});

describe("the flower layout, the chart domain and the text reading", () => {
  const collection = demoCollection();
  const items = demoItems();
  const view = profileViewOf({
    spec: { dimension: "scenario", layout: "flower", title: "Rose" },
    collection,
    items,
    selected: PRESENT_JAN,
    valueOf: (s) => (s.value === "present" ? 0.5 : s.value === "ssp245" ? 0.25 : null),
  })!;

  it("an atlas:profile flower over a declared range other than 0-100 is drawn as percent of its top", () => {
    expect(flowerRescaleTop(view.spec, [0, 1])).toBe(1);
    expect(flowerRescaleTop(view.spec, [0, 100])).toBeNull();
    expect(flowerRescaleTop(view.spec, null)).toBeNull();
    expect(flowerRescaleTop(view.spec, [0, 0])).toBeNull();
    const f = flowerInputsOf(view, 1);
    expect(f.components.map((c) => c.score)).toEqual([50, 25, null]);
    expect(f.center).toBeCloseTo(37.5, 12);
    expect(flowerInputsOf(view, 400).components.map((c) => c.score)).toEqual([0.125, 0.0625, null]);
  });

  it("the alias is never rescaled, whatever range is declared", () => {
    expect(flowerRescaleTop({ ...view.spec, alias: true }, [0, 1])).toBeNull();
    expect(flowerInputsOf(view).components.map((c) => c.score)).toEqual([0.5, 0.25, null]);
  });

  it("the domain is the declared range widened to hold every value, else 0 to the largest value", () => {
    expect(profileDomain(view, [0, 1])).toEqual([0, 1]);
    expect(profileDomain(view, [0, 0.3])).toEqual([0, 0.5]);
    expect(profileDomain(view)).toEqual([0, 0.5]);
    const empty = {
      ...view,
      points: view.points.map((p) => ({ ...p, value: null })),
      composite: null,
    };
    expect(profileDomain(empty)).toEqual([0, 1]);
  });

  it("the summary names every point, no data in words, and the whole", () => {
    expect(profileSummary(view, (v) => v.toFixed(2))).toBe(
      "Rose, Jan: Present (2000-2020) 0.50, SSP2-4.5 (2050) 0.25, SSP5-8.5 (2050) no data; Mean 0.38",
    );
  });
});

describe("gridCellOf: the 1-based, row-major cell of a north-up grid", () => {
  const shape = [16, 24];
  const transform = [0.25, 0, -71, 0, -0.25, 44];

  it("the north-west cell is 1, the next one east 2, the first of the second row ncol + 1", () => {
    expect(gridCellOf(-70.9, 43.9, shape, transform)).toBe(1);
    expect(gridCellOf(-70.6, 43.9, shape, transform)).toBe(2);
    expect(gridCellOf(-70.9, 43.6, shape, transform)).toBe(25);
    expect(gridCellOf(-65.01, 40.01, shape, transform)).toBe(16 * 24);
  });

  it("a point on a cell's west or north edge belongs to that cell", () => {
    expect(gridCellOf(-70.75, 44, shape, transform)).toBe(2);
  });

  it("outside the grid, a rotated grid, a south-up grid or a malformed one is null", () => {
    expect(gridCellOf(-71.1, 43.9, shape, transform)).toBeNull();
    expect(gridCellOf(-64.99, 43.9, shape, transform)).toBeNull();
    expect(gridCellOf(-70.9, 39.9, shape, transform)).toBeNull();
    expect(gridCellOf(-70.9, 43.9, shape, [0.25, 0.1, -71, 0, -0.25, 44])).toBeNull();
    expect(gridCellOf(-70.9, 43.9, shape, [0.25, 0, -71, 0, 0.25, 40])).toBeNull();
    expect(gridCellOf(-70.9, 43.9, [16], transform)).toBeNull();
    expect(gridCellOf(-70.9, 43.9, undefined, undefined)).toBeNull();
    expect(gridCellOf(NaN, 43.9, shape, transform)).toBeNull();
  });

  it("the grid is the data asset's proj:shape and proj:transform", () => {
    const data = demoItems()[0].assets!.data;
    expect(assetGridOf(data)).toEqual({ shape, transform });
    expect(assetGridOf({ href: "x" })).toBeNull();
  });
});

describe("profileFromRows: one key's profile out of a long table", () => {
  const rows = [
    { cell: 7, scenario: "present", month: 1, value: 0.1 },
    { cell: 7, scenario: "present", month: 2, value: null },
    { cell: 7, scenario: "ssp245", month: 1, value: 0.9 },
    { cell: 8, scenario: "present", month: 1, value: 0.5 },
    { cell: 7n, scenario: "present", month: 3n, value: "0.3" },
  ];
  const opts = { key: 7, keyColumn: "cell", dimensionColumn: "month", valueColumn: "value" };

  it("keeps the key's rows at the current value of every other dimension the table has", () => {
    const got = profileFromRows(rows, { ...opts, others: { scenario: "present", month: "1" } });
    expect([...got]).toEqual([
      ["1", 0.1],
      ["2", null],
      ["3", 0.3],
    ]);
  });

  it("a dimension the table has no column for does not filter; a missing value is absent, not zero", () => {
    const got = profileFromRows(rows, { ...opts, key: 8, others: { depth: "0" } });
    expect([...got]).toEqual([["1", 0.5]]);
    expect(profileFromRows(rows, { ...opts, key: 99 }).size).toBe(0);
  });

  it("FIXTURE: the demo's seasonal table answers a cell's 12 months for a scenario", async () => {
    const buf = readFileSync(join(DEMO_DIR, "seasonal.parquet"));
    const table = await readProfileTable(
      buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
    );
    expect(table).not.toBeNull();
    const cell = gridCellOf(-67.6, 42.4, [16, 24], [0.25, 0, -71, 0, -0.25, 44])!;
    expect(cell).toBe(6 * 24 + 13 + 1);
    const got = profileFromRows(table!, {
      key: cell,
      keyColumn: "cell",
      dimensionColumn: "month",
      valueColumn: "value",
      others: { scenario: "present", month: "1" },
    });
    expect([...got.keys()]).toEqual([
      "1",
      "2",
      "3",
      "4",
      "5",
      "6",
      "7",
      "8",
      "9",
      "10",
      "11",
      "12",
    ]);
    // the pixel the browser check clicks: 0.589 in January, near zero in summer
    expect(got.get("1")).toBeCloseTo(0.589, 3);
    expect(got.get("8")!).toBeLessThan(0.01);
    // a land cell (the masked north-west corner) has no rows
    expect(
      profileFromRows(table!, {
        key: 1,
        keyColumn: "cell",
        dimensionColumn: "month",
        valueColumn: "value",
      }).size,
    ).toBe(0);
  });

  it("an unreadable table is null (the sibling Items then answer)", async () => {
    expect(await readProfileTable(new ArrayBuffer(8))).toBeNull();
  });
});

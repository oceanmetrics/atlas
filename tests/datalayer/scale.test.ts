// the environmental layer's colour scale (0.23.0, src/lib/datalayer/scale.ts): `lscale=` read with the package's rule, the ids a
// place's statistics are asked under, the union of the places sliced, the domain held, and what `<om-ramp>`'s chooser is handed for
// an ERDDAP grid (with places sliced, with none, read from a URL) and for Copernicus Marine's tiles
import { describe, expect, it, vi } from "vitest";
import { SCALE_WHY } from "@oceanmetrics/map/scale";
import type { PlaceRead } from "@oceanmetrics/map/scale/read";
import {
  heldDomain,
  placesRead,
  scaleOf,
  scaleState,
  statsIds,
  tilesView,
  type ScaleProps,
  type ScaleView,
} from "../../src/lib/datalayer/scale";

// the reads, as `@oceanmetrics/map/scale/read` gives them (its own tests read real parquet footers)
const asked: { place: string[][]; dataset: string[] } = { place: [], dataset: [] };
const RECORDS: Record<string, PlaceRead> = {
  "ONMS:FKNMS": {
    min: 14.47,
    max: 33.6,
    basis: "cell",
    first: "1985-04-01",
    last: "2026-12-20",
    name: "Florida Keys National Marine Sanctuary",
    placeId: "ONMS:FKNMS",
  },
  "ONMS:FGBNMS": {
    min: 16.19,
    max: 32.49,
    basis: "cell",
    first: "1985-04-01",
    last: "2026-12-21",
    name: "Flower Garden Banks National Marine Sanctuary",
    placeId: "NMS:FGBNMS",
  },
};
vi.mock("@oceanmetrics/map/scale/read", () => ({
  scaleReads: () => ({
    place: async (u: { ids: string[] }) => {
      asked.place.push(u.ids);
      return (
        RECORDS[u.ids[0]] ?? { why: "no statistics are published for this layer at this place" }
      );
    },
    dataset: async (d: { dataset: string }) => {
      asked.dataset.push(d.dataset);
      return { min: -2, max: 34, source: "colorBar", converted: false };
    },
  }),
}));

const MUR = "grid:jplMURSST41:analysed_sst";
const GLORYS = "cmems:cmems_mod_glo_phy_my_0.083deg_P1M-m:thetao";
const name = (id: string) =>
  ({ "ONMS:FKNMS": "Florida Keys", "ONMS:FGBNMS": "Flower Garden Banks" })[id] ?? id;
const settle = () => new Promise((r) => setTimeout(r, 0));
function props(o: Partial<ScaleProps> = {}): ScaleProps {
  return {
    value: undefined,
    grid: {
      dataset: "dhw_5km",
      variable: "CRW_SST",
      baseUrl: "https://erddap.example/erddap",
      unit: "Celsius",
      grain: "day",
      fromUrl: false,
    },
    root: "https://storage.example/gazetteer/stats/",
    placeIds: ["ONMS:FKNMS"],
    placeName: name,
    slice: [22.2, 27.1],
    units: "°C",
    outside: null,
    ondomain: () => {},
    ...o,
  };
}
function run(p: ScaleProps) {
  const views: ScaleView[] = [];
  const s = scaleState(p, (v) => views.push(v));
  return { s, views, last: () => views.at(-1)! };
}

describe("lscale= read with the package's rule (scaleOf)", () => {
  it("a grid: place, dataset, a custom pair; none, day or anything else is this day's own range", () => {
    expect(scaleOf(MUR, "place")).toBe("place");
    expect(scaleOf(MUR, "dataset")).toBe("dataset");
    expect(scaleOf(MUR, "\u22122:30")).toBe("-2:30");
    expect(scaleOf(MUR, "day")).toBeUndefined();
    expect(scaleOf(MUR, "31:20")).toBeUndefined();
    expect(scaleOf(MUR, "wide")).toBeUndefined();
    expect(scaleOf(MUR, undefined)).toBeUndefined();
  });
  it("tiles keep only a custom pair (their server's own range is the default); no layer, no scale", () => {
    expect(scaleOf(GLORYS, "5:25")).toBe("5:25");
    expect(scaleOf(GLORYS, "place")).toBeUndefined();
    expect(scaleOf(GLORYS, "dataset")).toBeUndefined();
    expect(scaleOf(undefined, "5:25")).toBeUndefined();
  });
});

describe("the ids and the places as one range", () => {
  it("a place's statistics are asked under its canonical id, the id as drawn, then each earlier one", () => {
    expect(statsIds("ONMS:FKNMS")).toEqual(["ONMS:FKNMS", "NMS:FKNMS"]);
    expect(statsIds("NMS:FKNMS")).toEqual(["ONMS:FKNMS", "NMS:FKNMS"]);
    expect(statsIds("MRGID:8371")).toEqual(["MRGID:8371"]);
  });
  it("several places sliced: the union of their records, and how many have none", () => {
    const u = placesRead(
      [RECORDS["ONMS:FKNMS"], RECORDS["ONMS:FGBNMS"], { why: SCALE_WHY.noStats }],
      name,
      ["ONMS:FKNMS", "ONMS:FGBNMS", "MRGID:1"],
    );
    expect(u.range).toMatchObject({ min: 14.47, max: 33.6, count: 2, missing: 1 });
    expect(u.words).toBe("the 2 places drawn (1 more has no published statistics)");
  });
  it("the domain held: none for this day; the place, the dataset, a custom pair; none while read", () => {
    const ds = { min: -2, max: 34, source: "colorBar" as const, converted: false };
    expect(heldDomain(undefined, RECORDS["ONMS:FKNMS"], ds)).toBeNull();
    expect(heldDomain("place", RECORDS["ONMS:FKNMS"], ds)).toEqual([14.47, 33.6]);
    expect(heldDomain("dataset", null, ds)).toEqual([-2, 34]);
    expect(heldDomain("20:30", null, null)).toEqual([20, 30]);
    expect(heldDomain("place", null, ds)).toBeNull();
  });
});

describe("an ERDDAP grid in the chooser", () => {
  it("the four modes, this day drawn, the line; nothing read before the chooser opens", async () => {
    const before = asked.place.length;
    const { last } = run(props());
    await settle();
    expect(last().modes).toEqual(["day", "place", "dataset", "custom"]);
    expect(last().value).toBeNull();
    expect(last().line).toBe(
      "Colour scale: this day's own range (22.2 to 27.1 °C), so the colours change from day to day.",
    );
    expect(asked.place.length).toBe(before);
  });
  it("opened: the place's record under its ids and the dataset's range; a held mode's domain goes back to the slot", async () => {
    const held: ([number, number] | null)[] = [];
    const { s, last } = run(props({ value: "place", ondomain: (d) => held.push(d) }));
    s.open();
    await settle();
    await settle();
    expect(asked.place.at(-1)).toEqual(["ONMS:FKNMS", "NMS:FKNMS"]);
    expect(asked.dataset.at(-1)).toBe("dhw_5km");
    expect(held).toEqual([null, [14.47, 33.6]]);
    expect(last().context).toMatchObject({
      place: "Florida Keys National Marine Sanctuary",
      datasetRange: { min: -2, max: 34 },
    });
    expect(last().line).toBe(
      "Colour scale held at the lowest and highest daily cell value in Florida Keys National Marine Sanctuary, 1985\u20132026: 14.5 to 33.6 °C.",
    );
  });
  it("the view sliced, no place: This place is disabled with the reason, and its link falls back to this day", async () => {
    const held: ([number, number] | null)[] = [];
    const { s, last } = run(props({ value: "place", placeIds: [], ondomain: (d) => held.push(d) }));
    s.open();
    await settle();
    expect(last().context.placeRange).toEqual({ why: SCALE_WHY.noPlace });
    expect(held).toEqual([null]);
  });
  it("a grid read from a URL: no published statistics, said", async () => {
    const { s, last } = run(props({ grid: { ...props().grid!, fromUrl: true } }));
    s.open();
    await settle();
    expect(last().context.placeRange).toEqual({ why: SCALE_WHY.url });
  });
  it("a custom pair: its link value and its domain, the cells beyond it on the line", () => {
    const held: ([number, number] | null)[] = [];
    const { last } = run(
      props({ value: "20:30", outside: { below: 0, above: 3 }, ondomain: (d) => held.push(d) }),
    );
    expect(held).toEqual([[20, 30]]);
    expect(last().value).toBe("20:30");
    expect(last().line).toMatch(
      /^Colour scale held at a custom range: 20\.0 to 30\.0 °C\. 3 cells/,
    );
  });
});

describe("Copernicus Marine's tiles in the chooser", () => {
  it("their server's range (the default, said as Copernicus Marine's) and a custom pair; nothing read, no domain", () => {
    const held: ([number, number] | null)[] = [];
    const { s, last } = run(
      props({
        grid: null,
        tiles: { variable: "thetao", range: [-1.79, 29.44] },
        ondomain: (d) => held.push(d),
      }),
    );
    s.open();
    expect(last().modes).toEqual(["dataset", "custom"]);
    expect(last().value).toBe("dataset");
    expect(last().context.datasetRange).toEqual({
      min: -1.79,
      max: 29.44,
      source: "provider",
      converted: false,
      by: "Copernicus Marine",
    });
    expect(held).toEqual([]);
  });
  it("without their server's range, Whole dataset is disabled with the reason", () => {
    expect(
      tilesView({ value: undefined, tiles: { variable: "thetao", range: null }, units: null })
        .context.datasetRange,
    ).toEqual({ why: SCALE_WHY.noDatasetRange });
  });
});

import { describe, expect, it } from "vitest";
import {
  createTitilerStatisticsSource,
  dropDegenerateRings,
  NO_AREA_MESSAGE,
  REJECTED_MESSAGE,
  statisticsFailure,
} from "../../src/lib/raster/statistics";
import type { AreaGeometry, Ring } from "../../src/lib/geo/types";

const square = (x: number, y: number, d: number): Ring => [
  [x, y],
  [x + d, y],
  [x + d, y + d],
  [x, y + d],
  [x, y],
];
// what 10^-3 deg quantising leaves of a tiny island: a closed ring of three positions
const sliver: Ring = [
  [5, 5],
  [5.001, 5],
  [5, 5],
];

describe("dropDegenerateRings (ATL-01)", () => {
  it("keeps a valid outer ring and drops its three-point hole", () => {
    const g: AreaGeometry = { type: "Polygon", coordinates: [square(0, 0, 10), sliver] };
    expect(dropDegenerateRings(g)).toEqual({ type: "Polygon", coordinates: [square(0, 0, 10)] });
  });
  it("keeps a valid hole", () => {
    const g: AreaGeometry = { type: "Polygon", coordinates: [square(0, 0, 10), square(2, 2, 1)] };
    expect(dropDegenerateRings(g)).toEqual(g);
  });
  it("drops a multipolygon part whose outer ring is degenerate, with its holes", () => {
    const g: AreaGeometry = {
      type: "MultiPolygon",
      coordinates: [[square(0, 0, 10)], [sliver, square(5, 5, 1)]],
    };
    expect(dropDegenerateRings(g)).toEqual({
      type: "MultiPolygon",
      coordinates: [[square(0, 0, 10)]],
    });
  });
  it("is null when every ring is degenerate", () => {
    expect(dropDegenerateRings({ type: "Polygon", coordinates: [sliver] })).toBeNull();
    expect(
      dropDegenerateRings({ type: "MultiPolygon", coordinates: [[sliver], [sliver]] }),
    ).toBeNull();
  });
});

describe("statisticsFailure: what the failure says (ATL-01)", () => {
  const http = (status: number) => Object.assign(new Error(`HTTP ${status}`), { status });
  it("a 422 is a rejected outline, not a network failure", () => {
    expect(statisticsFailure("u", http(422))).toEqual({
      kind: "http",
      url: "u",
      status: 422,
      message: REJECTED_MESSAGE,
    });
    expect(REJECTED_MESSAGE).not.toMatch(/tile server|reach/i);
  });
  it("a 5xx and a transport failure stay network failures", () => {
    expect(statisticsFailure("u", http(503)).kind).toBe("network");
    expect(statisticsFailure("u", new TypeError("Failed to fetch"))).toMatchObject({
      kind: "network",
      message: "Failed to fetch",
    });
  });
});

describe("the statistics source with degenerate rings", () => {
  const HOST = { host: "https://t.example" };
  it("sends no three-point ring", async () => {
    let sent: unknown;
    const src = createTitilerStatisticsSource(async (_u, body) => {
      sent = body;
      return { properties: { statistics: { b1: { count: 1, mean: 1 } } } };
    }, HOST);
    await src.statistics({
      cogUrl: "https://b.example/x.tif",
      geometry: { type: "Polygon", coordinates: [square(0, 0, 10), sliver] },
    });
    expect((sent as { geometry: { coordinates: Ring[] } }).geometry.coordinates).toHaveLength(1);
  });
  it("does not send an outline with no usable area", async () => {
    let calls = 0;
    const src = createTitilerStatisticsSource(async () => {
      calls++;
      return {};
    }, HOST);
    const res = await src.statistics({
      cogUrl: "https://b.example/x.tif",
      geometry: { type: "Polygon", coordinates: [sliver] },
    });
    expect(calls).toBe(0);
    expect(res).toMatchObject({ ok: false, error: { message: NO_AREA_MESSAGE } });
  });
  it("a 422 answer reads as a rejected outline", async () => {
    const src = createTitilerStatisticsSource(async () => {
      throw Object.assign(new Error("HTTP 422"), { status: 422 });
    }, HOST);
    const res = await src.statistics({
      cogUrl: "https://b.example/x.tif",
      geometry: { type: "Polygon", coordinates: [square(0, 0, 10)] },
    });
    expect(res).toMatchObject({ ok: false, error: { kind: "http", message: REJECTED_MESSAGE } });
  });
});

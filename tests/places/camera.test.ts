import { describe, expect, it } from "vitest";
import {
  centerZoomForBbox,
  centerZoomForGeometry,
  MAX_ZOOM,
  MIN_ZOOM,
  placesFrame,
} from "../../src/places/camera";
import type { AreaGeometry } from "../../src/lib/geo/types";

describe("centerZoomForBbox", () => {
  it("centres on the bbox midpoint", () => {
    const cz = centerZoomForBbox([-100, 40, -96, 44]);
    expect(cz.lon).toBeCloseTo(-98);
    expect(cz.lat).toBeCloseTo(42);
  });

  it("a wider bbox gets a smaller (more zoomed-out) zoom than a narrower one", () => {
    const wide = centerZoomForBbox([-160, 10, -60, 60]);
    const narrow = centerZoomForBbox([-100, 40, -99, 41]);
    expect(wide.zoom).toBeLessThan(narrow.zoom);
  });

  it("clamps to [MIN_ZOOM, MAX_ZOOM] for a degenerate (point-like) or a whole-globe bbox", () => {
    const point = centerZoomForBbox([-100, 40, -100, 40]);
    expect(point.zoom).toBeLessThanOrEqual(MAX_ZOOM);
    const globe = centerZoomForBbox([-180, -90, 180, 90]);
    expect(globe.zoom).toBeGreaterThanOrEqual(MIN_ZOOM);
  });

  it("reads a dateline-aware bbox (xmax > 180) literally, never re-wrapping it", () => {
    const cz = centerZoomForBbox([178, 51, 183, 53]);
    expect(cz.lon).toBeCloseTo(180.5);
  });

  it("never calls fitBounds -- centre+zoom only (CLAUDE.md)", () => {
    // static assertion via source scan lives in tests/map/no-fitbounds.test.ts for src/lib/map and
    // src/lens; this is the behavioural half for places' own camera helper.
    expect(centerZoomForBbox([-100, 40, -96, 44])).not.toHaveProperty("bounds");
  });
});

describe("centerZoomForGeometry", () => {
  it("delegates to the geometry's own bbox", () => {
    const square = {
      type: "Polygon" as const,
      coordinates: [
        [
          [0, 0],
          [0, 2],
          [2, 2],
          [2, 0],
          [0, 0],
        ] as [number, number][],
      ],
    };
    expect(centerZoomForGeometry(square)).toEqual(centerZoomForBbox([0, 0, 2, 2]));
  });
});

// ATL-05: the map follows a place when it is added (and when a link names one, PLC-10)
describe("placesFrame", () => {
  const sq = (x0: number, y0: number, x1: number, y1: number): AreaGeometry => ({
    type: "Polygon",
    coordinates: [
      [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
        [x0, y0],
      ],
    ],
  });
  const read: Record<string, AreaGeometry> = { "A:1": sq(-82, 24, -80, 26) };
  const geometryOf = (id: string) => read[id];
  const never = () => false;

  it("frames a drawn place by its own geometry", () => {
    expect(
      placesFrame([{ kind: "geom", geometry: sq(-100, 40, -96, 44) }], geometryOf, never),
    ).toEqual(centerZoomForBbox([-100, 40, -96, 44]));
  });
  it("waits for a gazetteer place not read yet", () => {
    expect(placesFrame([{ kind: "gaz", id: "B:2" }], geometryOf, never)).toBe("wait");
  });
  it("frames the union of several places once they are read", () => {
    expect(
      placesFrame(
        [
          { kind: "gaz", id: "A:1" },
          { kind: "geom", geometry: sq(-90, 20, -88, 22) },
        ],
        geometryOf,
        never,
      ),
    ).toEqual(centerZoomForBbox([-90, 20, -80, 26]));
  });
  it("a failed place does not hold the frame; nothing with a geometry is null", () => {
    const failed = (id: string) => id === "B:2";
    expect(
      placesFrame(
        [
          { kind: "gaz", id: "B:2" },
          { kind: "gaz", id: "A:1" },
        ],
        geometryOf,
        failed,
      ),
    ).toEqual(centerZoomForBbox([-82, 24, -80, 26]));
    expect(
      placesFrame([{ kind: "gaz", id: "B:2" }, { kind: "zone" }], geometryOf, failed),
    ).toBeNull();
  });
});

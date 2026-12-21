// geo/antimeridian.ts: a place cut at +/-180 read in one longitude frame (`joinCutParts`), and its
// outline without the cut (`outlineWithoutCut`). Synthetic fixtures shaped like the gazetteer's
// `BOEM:PA:ALB` (cut short of 180, at +/-179.9998, by another tool) and `BOEM:PA:ALA` / `ONMS:PMNM`
// (cut at 180 exactly, unwrapped by the places client into two parts that share the x = 180 edge).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CUT_TOL, joinCutParts, onCut, outlineWithoutCut } from "../../src/lib/geo/antimeridian";
import { bboxOf, type AreaGeometry, type Position } from "../../src/lib/geo/types";

const box = (x0: number, y0: number, x1: number, y1: number): Position[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
  [x0, y0],
];

/** ALB as the gazetteer stores it: two parts at the two ends of the map, cut 2e-4 short of 180 */
const ALB_LIKE: AreaGeometry = {
  type: "MultiPolygon",
  coordinates: [
    [
      [
        [173.5, 56],
        [179.9998, 56.1],
        [179.99987, 57.2],
        [179.9997, 59],
        [173.5, 59],
        [173.5, 56],
      ],
    ],
    [
      [
        [-179.9998, 56.1],
        [-174, 56.5],
        [-174, 58],
        [-179.99976, 58.4],
        [-179.9997, 57.9],
        [-179.9998, 56.1],
      ],
    ],
  ],
};

/** ALA / PMNM after the client's unwrap: two parts that abut along x = 180 over 50..55 */
const SHARED_180: AreaGeometry = {
  type: "MultiPolygon",
  coordinates: [[box(175, 50, 180, 55)], [box(180, 50, 186, 55)]],
};

/** every outline segment that runs along the antimeridian */
const cutSegments = (paths: Position[][]) =>
  paths.flatMap((p) =>
    p.slice(1).flatMap((b, i) => (onCut(p[i][0]) && onCut(b[0]) ? [[p[i], b]] : [])),
  );

describe("joinCutParts: one longitude frame for a place cut at the antimeridian", () => {
  it("regression BOEM:PA:ALB: parts cut at +/-179.9998 are framed into one place 173.5..186", () => {
    const g = joinCutParts(ALB_LIKE);
    expect(bboxOf(g)).toEqual([173.5, 56, 186, 59]);
    // the eastern part is shifted by 360 and its cut vertices set to 180, as are the western part's
    expect(g.type === "MultiPolygon" && g.coordinates[1][0]).toEqual([
      [180, 56.1],
      [186, 56.5],
      [186, 58],
      [180, 58.4],
      [180, 57.9],
      [180, 56.1],
    ]);
    expect(g.type === "MultiPolygon" && g.coordinates[0][0].map(([x]) => x)).toEqual([
      173.5, 180, 180, 180, 173.5, 173.5,
    ]);
  });

  it("leaves a place alone unless one part touches 180 and another -180 (the same object)", () => {
    const poly: AreaGeometry = { type: "Polygon", coordinates: [box(179, 0, 180, 1)] };
    expect(joinCutParts(poly)).toBe(poly);
    expect(joinCutParts(SHARED_180)).toBe(SHARED_180); // already one frame (the client's unwrap)
    const east: AreaGeometry = { type: "MultiPolygon", coordinates: [[box(170, 0, 180, 1)]] };
    expect(joinCutParts(east)).toBe(east);
  });

  it("a part a tolerance away from the line is not a cut: the shared msens fixture stays apart", () => {
    // normalize-multipolygon-split-global05: parts at 179.9..179.95 and -179.95..-179.9 must not be
    // dragged together (unwrap.ts pins it for the analysis input; the same holds here)
    const fx = JSON.parse(
      readFileSync("tests/fixtures/places/normalize-multipolygon-split-global05.json", "utf8"),
    );
    const g = fx.geometry as AreaGeometry;
    expect(joinCutParts(g)).toBe(g);
    const near: AreaGeometry = {
      type: "MultiPolygon",
      coordinates: [[box(179, 0, 180 - 2 * CUT_TOL, 1)], [box(-180 + 2 * CUT_TOL, 0, -179, 1)]],
    };
    expect(joinCutParts(near)).toBe(near);
  });

  it("shifts every western part, a detached one too (the places client's own rule)", () => {
    const g = joinCutParts({
      type: "MultiPolygon",
      coordinates: [[box(170, 0, 180, 1)], [box(-180, 0, -170, 1)], [box(-165, 2, -164, 3)]],
    });
    expect(bboxOf(g)).toEqual([170, 0, 196, 3]);
  });
});

describe("outlineWithoutCut: the outline of a cut place without the cut", () => {
  it("drops the edge two parts share on 180 and keeps the rest of each ring, in ring order", () => {
    const paths = outlineWithoutCut(SHARED_180)!;
    expect(paths).toEqual([
      // west part: from the corner after its cut edge (180,50 -> 180,55) round to its start
      [
        [180, 55],
        [175, 55],
        [175, 50],
        [180, 50],
      ],
      // east part: its cut edge is its last (180,55 -> 180,50)
      [
        [180, 50],
        [186, 50],
        [186, 55],
        [180, 55],
      ],
    ]);
    expect(cutSegments(paths)).toEqual([]);
  });

  it("regression BOEM:PA:ALB: the two sides of the cut have different vertices and still both go", () => {
    const paths = outlineWithoutCut(joinCutParts(ALB_LIKE))!;
    expect(paths).not.toBeNull();
    expect(cutSegments(paths)).toEqual([]);
    // what is left is the place's own edges: the west, north and south of each part
    expect(paths.flat().some(([x]) => x === 173.5)).toBe(true);
    expect(paths.flat().some(([x]) => x === 186)).toBe(true);
  });

  it("an edge along 180 that no other part shares is the place's own edge: nothing is dropped", () => {
    const one: AreaGeometry = { type: "Polygon", coordinates: [box(175, 50, 180, 55)] };
    expect(outlineWithoutCut(one)).toBeNull();
    const apart: AreaGeometry = {
      type: "MultiPolygon",
      coordinates: [[box(175, 50, 180, 55)], [box(180, 60, 186, 65)]], // no latitude in common
    };
    expect(outlineWithoutCut(apart)).toBeNull();
    const elsewhere: AreaGeometry = {
      type: "MultiPolygon",
      coordinates: [[box(-120, 33, -119, 34)], [box(-118, 33, -117, 34)]],
    };
    expect(outlineWithoutCut(elsewhere)).toBeNull();
  });

  it("only the shared stretch goes: a part longer on the cut keeps its unshared run", () => {
    const g: AreaGeometry = {
      type: "MultiPolygon",
      coordinates: [
        [
          [
            [175, 50],
            [180, 50],
            [180, 52],
            [180, 58],
            [175, 58],
            [175, 50],
          ],
        ],
        [box(180, 50, 186, 52)],
      ],
    };
    const segs = cutSegments(outlineWithoutCut(g)!);
    expect(segs).toEqual([
      [
        [180, 52],
        [180, 58],
      ],
    ]);
  });

  it("onCut reads 180, -180 and 540 as the antimeridian within the tolerance", () => {
    expect([180, -180, 540, 179.9995, -179.9995, 180.0004].every((x) => onCut(x))).toBe(true);
    expect([0, 179.99, -179.99, 360].some((x) => onCut(x))).toBe(false);
  });
});

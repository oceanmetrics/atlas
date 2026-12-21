// geo/antimeridian.ts -- a gazetteer place stored CUT at the antimeridian, read and drawn as one place.
//
// The gazetteer cuts a place that crosses +/-180 into parts on each side, and the places client's
// `getPlace(id, { unwrap: true })` shifts the western parts by +360 so the place runs on past 180. The
// client's test is exact to 1e-6 degrees: one part must touch 180 - 1e-6 and another -180 + 1e-6.
// `BOEM:PA:ALB` (Aleutian Basin) was cut by another tool: its cut vertices sit at 179.9998 and
// -179.9998, so the client leaves it as it came, two parts at the two ends of the map, its box the
// whole globe (the index bbox reads -179.9998..179.9999) and the camera framing it at longitude 0.
// {@link joinCutParts} is the same rule with a tolerance of a metre-scale {@link CUT_TOL}.
//
// A place the client did unwrap (`BOEM:PA:ALA`, `ONMS:PMNM`) is still two polygons that share the
// x = 180 edge. A fill draws them as one shape, but the selection's outline layer draws every ring
// edge, the cut included, as a line straight through the place. {@link outlineWithoutCut} gives the
// rings' paths without the edges two parts share on the cut, so the outline is the place's own.
//
// Both rules are for DRAWING and FRAMING. Coverage (`coverage.ts`) frames every vertex into the
// grid's own longitudes and is unchanged by either: a part shifted by 360 covers the same cells.
import { closeRing, polygonsOf, type AreaGeometry, type Position, type Ring } from "./types";

/** how far (degrees of longitude) a cut vertex may sit from +/-180: 1e-3, the g1 codec's own
 * quantum (about 110 m at the equator, 30 m in the Aleutians). ALB's cut vertices are within 3e-4. */
export const CUT_TOL = 1e-3;

const shiftRings = (rings: Ring[], dx: number): Ring[] =>
  rings.map((r) => r.map(([x, y]) => [x + dx, y] as Position));

/**
 * A MultiPolygon cut at the antimeridian, its parts in one longitude frame: when one part touches
 * 180 and another -180 (each within `tol`), every part whose longitude centre is west of 0 is shifted
 * by +360 (the places client's own rule), and a vertex within `tol` of 180 is set to 180 so the parts
 * abut exactly. Anything else, a Polygon included, is returned unchanged (the same object).
 */
export function joinCutParts(geom: AreaGeometry, tol = CUT_TOL): AreaGeometry {
  if (geom.type !== "MultiPolygon") return geom;
  let east = false;
  let west = false;
  for (const rings of geom.coordinates) {
    for (const ring of rings) {
      for (const [x] of ring) {
        if (x >= 180 - tol) east = true;
        if (x <= -180 + tol) west = true;
      }
    }
  }
  if (!(east && west)) return geom;
  const parts = geom.coordinates.map((rings) => {
    let x0 = Infinity;
    let x1 = -Infinity;
    for (const ring of rings) {
      for (const [x] of ring) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
      }
    }
    const moved = (x0 + x1) / 2 < 0 ? shiftRings(rings, 360) : rings;
    return moved.map((r) => r.map(([x, y]) => [Math.abs(x - 180) <= tol ? 180 : x, y] as Position));
  });
  return { type: "MultiPolygon", coordinates: parts };
}

/** is this longitude on the antimeridian (180 + k * 360, within `tol`)? */
export function onCut(x: number, tol = CUT_TOL): boolean {
  const d = (((x - 180) % 360) + 360) % 360;
  return d <= tol || d >= 360 - tol;
}

interface CutEdge {
  part: number;
  y0: number;
  y1: number;
}

/**
 * The outline of a place cut at the antimeridian, without the cut: every ring of `geom` as one or
 * more paths (closed rings first, as `densifyGeometry` writes them), broken where an edge runs along
 * the antimeridian AND another part has an edge along it over an overlapping stretch of latitude (the
 * two sides of one cut). An edge along 180 that no other part shares is a real edge of the place and
 * stays. `null` when nothing is shared: draw the polygons' own outline.
 */
export function outlineWithoutCut(geom: AreaGeometry, tol = CUT_TOL): Position[][] | null {
  const polys = polygonsOf(geom).map((rings) => rings.map(closeRing));
  if (polys.length < 2) return null;
  const isCutEdge = (a: Position, b: Position) =>
    onCut(a[0], tol) && onCut(b[0], tol) && a[1] !== b[1];
  const edges: CutEdge[] = [];
  polys.forEach((rings, part) => {
    for (const r of rings) {
      for (let i = 0; i + 1 < r.length; i++) {
        if (isCutEdge(r[i], r[i + 1])) {
          edges.push({
            part,
            y0: Math.min(r[i][1], r[i + 1][1]),
            y1: Math.max(r[i][1], r[i + 1][1]),
          });
        }
      }
    }
  });
  if (!edges.length) return null;
  edges.sort((a, b) => a.y0 - b.y0);
  // shared: another part's cut edge overlaps this one by a positive stretch of latitude
  const shared = (part: number, y0: number, y1: number): boolean => {
    for (const e of edges) {
      if (e.y0 >= y1) break;
      if (e.part !== part && Math.min(y1, e.y1) - Math.max(y0, e.y0) > 0) return true;
    }
    return false;
  };
  let any = false;
  const paths: Position[][] = [];
  polys.forEach((rings, part) => {
    for (const r of rings) {
      const drop = (i: number) =>
        isCutEdge(r[i], r[i + 1]) &&
        shared(part, Math.min(r[i][1], r[i + 1][1]), Math.max(r[i][1], r[i + 1][1]));
      const m = r.length - 1; // edges 0..m-1, ring[i] -> ring[i + 1]
      let first = -1;
      for (let i = 0; i < m; i++) {
        if (drop(i)) {
          first = i;
          break;
        }
      }
      if (first < 0) {
        paths.push(r);
        continue;
      }
      any = true;
      // walk once round the ring from the edge after a dropped one, so no path is cut at the ring's seam
      let path: Position[] = [];
      for (let k = 1; k <= m; k++) {
        const i = (first + k) % m;
        if (drop(i)) {
          if (path.length >= 2) paths.push(path);
          path = [];
          continue;
        }
        if (!path.length) path.push(r[i]);
        path.push(r[i + 1]);
      }
      if (path.length >= 2) paths.push(path);
    }
  });
  return any ? paths : null;
}

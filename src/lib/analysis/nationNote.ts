// analysis/nationNote.ts -- what a national flower's 100 is, said under the flower (atlas 0.17.0).
//
// The owner read "All US waters" at 91 against "100 = national average" and could not tell whether
// that was right. It is: the national average is per km2 over EVERY U.S. cell of the scoring grid
// (msens `R/share.R`), and the release's all-areas zone is the union of the region outlines, which
// leaves part of that area out, and with it part of each component's national total.
//
// A lazy module (FlowerPanel imports it when the national scope is on): the static path of the
// marinesensitivity instance is within a few hundred bytes of its budget. Pure, no DOM.
import { companionKey } from "./scope";

/** the sentence under every national flower: what its 100 is (msens `R/share.R`: a component's share
 * of the national total over the place's share of the national area, the nation being every U.S.
 * cell of the scoring grid counted whole, never the release's all-areas zone row). */
export const NATION_AVERAGE_DEFINITION =
  "100 = the national average: a component's amount per km² over every U.S. cell of the scoring grid.";

/** a place's part of the nation, read from its national components and their `pct_nation` companions */
export interface NationCoverage {
  /** the place's share of the national area, % (`pct_nation / v10 * 100`, one value for every component) */
  areaPct: number;
  /** the least and the most of a component's national total that lies outside the place, % */
  outsideMin: number;
  outsideMax: number;
  /** components with a companion, and how many of them score below 100 */
  n: number;
  below: number;
}

/**
 * {@link NationCoverage} of a zone's `metrics` over the national `componentKeys`, from each component's
 * `pct_nation_global` companion (`extrisk_bird_v10_global` -> `extrisk_bird_pct_nation_global`):
 * `v10 = 100 * pct_nation / areaPct`, so `areaPct = 100 * pct_nation / v10`. `null` when no component
 * has both (productivity has no companion; a pre-v10 release none).
 */
export function nationCoverage(
  metrics: Readonly<Record<string, unknown>>,
  componentKeys: readonly string[],
): NationCoverage | null {
  const area: number[] = [];
  const outside: number[] = [];
  let below = 0;
  for (const key of componentKeys) {
    const pctKey = companionKey(key, "pct_nation_global");
    const v = metrics[key];
    const p = pctKey ? metrics[pctKey] : undefined;
    if (typeof v !== "number" || typeof p !== "number" || !(v > 0) || !Number.isFinite(p)) continue;
    area.push((100 * p) / v);
    outside.push(100 - p);
    if (v < 100) below++;
  }
  if (!area.length) return null;
  area.sort((a, b) => a - b);
  return {
    areaPct: area[Math.floor(area.length / 2)],
    outsideMin: Math.min(...outside),
    outsideMax: Math.max(...outside),
    n: area.length,
    below,
  };
}

/** the all-areas zone's area is the nation's when it covers at least this share of it, % */
export const NATION_WHOLE_PCT = 99.95;

const pct = (v: number, digits: number) => `${v.toFixed(digits)} %`;

/**
 * Why the release's all-areas zone ("All US waters") does not score 100 on every component: it is the
 * union of the region outlines, which leave out part of the grid's U.S. area and the share of each
 * component's national total that lies there. `null` when the zone covers the
 * nation (no sentence is needed) or `cov` is null.
 */
export function allAreasNationNote(label: string, cov: NationCoverage | null): string | null {
  if (!cov || cov.areaPct >= NATION_WHOLE_PCT) return null;
  const left = 100 - cov.areaPct;
  const range =
    Math.round(cov.outsideMin) === Math.round(cov.outsideMax)
      ? pct(Math.round(cov.outsideMin), 0)
      : `${Math.round(cov.outsideMin)} to ${pct(Math.round(cov.outsideMax), 0)}`;
  const reads =
    cov.below === cov.n
      ? "so its scores are below 100"
      : cov.below === 0
        ? "so its scores are above 100"
        : "so its scores are not 100";
  return (
    `${label} is the union of the region outlines and covers ${pct(cov.areaPct, 1)} of the grid's U.S. area. ` +
    `The ${pct(left, 1)} it leaves out holds ${range} of each component's national total, ${reads}.`
  );
}

/** the lines under a national flower: the definition, then, given the all-areas zone's `metrics` (null for
 * any other place), why that zone is not 100 */
export function flowerNationNotes(
  allAreasMetrics: Readonly<Record<string, unknown>> | null,
  componentKeys: readonly string[],
  label: string,
): string[] {
  const note = allAreasMetrics
    ? allAreasNationNote(label, nationCoverage(allAreasMetrics, componentKeys))
    : null;
  return note ? [NATION_AVERAGE_DEFINITION, note] : [NATION_AVERAGE_DEFINITION];
}

// the legend's colour scale is @oceanmetrics/map's <om-ramp> (map 0.5.2), the one the places pages and the Dashboards
// Map draw: a bar the width it is given, ticks under its ends (and middle) with the values, the units with the high one,
// the layer's histogram in its `above` slot and the clicked value as its marker. these are the Atlas's rules for what it
// hands the element.

/**
 * the units the high tick carries: a unit of measure (°C, %, × national avg), never a word that only names the kind of
 * value. "score" (the scores are an index, the title says so) and "value" (CollectionLegend's stand-in for a unit a STAC
 * Item does not give) are left off, so a tick reads "1.00", not "1.00 score"
 */
export function tickUnit(unit: string | null | undefined): string {
  const u = (unit ?? "").trim();
  return u === "score" || u === "value" ? "" : u;
}

/** the element draws two ticks (the ends) or three (and the middle); a caller asking for more gets three */
export function tickCount(ticks: number | null | undefined): 2 | 3 {
  return (ticks ?? 2) >= 3 ? 3 : 2;
}

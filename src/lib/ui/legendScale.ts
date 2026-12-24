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

/**
 * the ticks the element draws (0.23.1, map 0.10.3; Frank Muller-Karger asked for more numbers on the bar): by itself
 * (`"auto"`, no count asked) three on a phone (the ends and the middle) and five on a larger screen, fewer when their labels
 * would touch; a caller that asks for a count gets 2, 3 or 5, the nearest the element draws at or under it
 */
export function tickCount(ticks: number | null | undefined): "auto" | 2 | 3 | 5 {
  if (ticks == null) return "auto";
  return ticks >= 5 ? 5 : ticks >= 3 ? 3 : 2;
}

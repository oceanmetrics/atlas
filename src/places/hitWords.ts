// places/hitWords.ts -- the words of one place search hit (the Places panel's "Add a place" and the top bar's search):
// its kind of place, the TITLE of its collection (never the slug), its area, and the other collections the same place is
// in (`GazHit.also`, the gazetteer's copies of one place folded into one hit). Plain and tested; the components only render.
import type { GazHit } from "../lib/gazetteer/resolve";

export interface HitWords {
  /** "protected area · 11,764 km² · NOAA National Marine Sanctuaries" */
  meta: string;
  /** "Also in 6 other collections", `null` when the place is in one */
  also: string | null;
  /** the titles of those collections, in the hit's order, once each */
  alsoTitles: string[];
}

/** a collection's words without its title: the slug with spaces (`noaa_hapc` -> "noaa hapc"), until the manifest is read */
const plainSlug = (slug: string) => slug.replace(/_/g, " ");

export function hitWords(
  hit: Pick<GazHit, "placeType" | "collection" | "areaKm2" | "also">,
  titleOf: (slug: string) => string | undefined,
): HitWords {
  const title = (slug: string) => titleOf(slug) ?? plainSlug(slug);
  const area =
    hit.areaKm2 !== null
      ? `${hit.areaKm2.toLocaleString("en-US", { maximumFractionDigits: 0 })} km²`
      : "";
  // counted by collection: a place with two copies in one collection (two HAPC features) is in it once
  const colls = [...new Set(hit.also.map((a) => a.collection))];
  const alsoTitles = [...new Set(colls.map(title))];
  const n = colls.length;
  return {
    // the area before the collection's title, which is long and is cut first in a narrow list
    meta: [hit.placeType.replace(/_/g, " "), area, title(hit.collection)]
      .filter(Boolean)
      .join(" · "),
    also: n ? `Also in ${n} other collection${n === 1 ? "" : "s"}` : null,
    alsoTitles,
  };
}

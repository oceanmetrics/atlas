// gazetteer/placeLink.ts -- `?place=<id>`: a gazetteer place by its id, the link another app gives the Atlas (the Places
// app's page of a place: `https://oceanmetrics.io/atlas/?place=ONMS:FKNMS`). The URL parse (`state/codec.ts`, an instance
// with the Places tool) adds it to the list by reference (a `p.` token, `#pl=`) and selects it; the shell then opens the
// Places tool and frames the place once its outline is read. `formatSel` never writes the key back: from then on the
// place is in `#pl=` like any other. Text only (the `p.` token's id is `encodeName`d), never the g1 codec.
import { MAX_ID_CHARS, encodeName } from "../geo/placeName";
import { MAX_PLACES } from "../../places/limits";
import { canonicalPlaceId } from "./alias";

/** the `p.` token of a gazetteer place by id, without a name (the list shows the place's own once it is read). */
export const gazToken = (id: string): string => `p.${encodeName(id)}.`;

/**
 * `pl` with each id of `ids` (the `place` key may repeat; a legacy id is made canonical) added once, by reference, and the
 * last of them selected (`sel=place:<i>`, its index in the list). A place already in the list is selected, not added
 * again; an id that is empty or too long for a token is ignored, and so is a place past `max`. `null` when no id is usable.
 */
export function linkPlaces(
  pl: string | undefined,
  ids: readonly string[],
  max = MAX_PLACES,
): { pl: string; sel: string } | null {
  const tokens = pl ? pl.split("~") : [];
  let at = -1;
  for (const raw of ids) {
    const id = canonicalPlaceId(raw.trim());
    if (!id || encodeName(id).length > MAX_ID_CHARS) continue;
    const token = gazToken(id);
    let i = tokens.findIndex((t) => t.startsWith(token));
    if (i < 0 && tokens.length < max) i = tokens.push(token) - 1;
    if (i >= 0) at = i;
  }
  return at < 0 ? null : { pl: tokens.join("~"), sel: `place:${at}` };
}

/** the place ids a link names (`?place=`, canonical, non-empty): the shell frames them once they are read. */
export const linkedPlaceIds = (search: string): string[] =>
  new URLSearchParams(search)
    .getAll("place")
    .map((id) => canonicalPlaceId(id.trim()))
    .filter(Boolean);

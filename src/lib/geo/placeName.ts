// geo/placeName.ts -- the text half of the place codec: how an id or a name is written inside a token. Split from
// `placeCodec.ts` (which re-exports it) so the URL parse can write a `p.` token for `?place=` (`gazetteer/placeLink.ts`)
// without the g1 geometry codec entering the first load.

/** a `p.` token's place_id, percent-encoded (the longest gazetteer ids are ~40 characters raw) */
export const MAX_ID_CHARS = 120;

export const UNRESERVED = /[A-Za-z0-9_-]/;

/**
 * Percent-encoded UTF-8 over the unreserved set `A-Za-z0-9_-`.
 *
 * NOT `encodeURIComponent`, which leaves `.` and `~` raw — and those two ARE the grammar's
 * delimiters, so a place called "St. George ~ Basin" would split into pieces that are not places.
 */
export function encodeName(s: string): string {
  let out = "";
  for (const byte of new TextEncoder().encode(s)) {
    const ch = String.fromCharCode(byte);
    out += UNRESERVED.test(ch) ? ch : "%" + byte.toString(16).toUpperCase().padStart(2, "0");
  }
  return out;
}

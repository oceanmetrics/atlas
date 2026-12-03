// Expert reviews of a surface (stac-sdm 1.1, README "Review Object"): `sdm:reviews` on the Item, else on its
// Collection. A review says that someone who knows the taxon or the region looked at the map: who (a name, a
// persistent identifier such as an ORCID iD, an affiliation), when, a rating from 1 to 5 and a comment.
//
//   current     a review counts for the surface on screen unless it names another `version` than the Item's
//               (`properties.version`, else the Collection's `version`, the STAC version extension). The spec: "a
//               review does not carry over to a new run of the model". A review that names no version, and any
//               review of an Item that states no version, counts: nothing says it is of another run.
//   mean        of the ratings of the current reviews alone; a review without a rating is listed, never counted.
//   no contact  a STAC document is public, and the spec forbids a contact detail in it. The schema rejects an `@`
//               in `name`, `id` and `affiliation`; a document that carries one anyway is NOT repeated here: the
//               name becomes "Reviewer", the affiliation is dropped, the `id` is not linked, and an address in
//               the comment is replaced. A viewer must not be the place such a detail gets published.
//   degrade     an entry that is not an object, has no `reviewer` object or no usable `date` (both REQUIRED) is
//               skipped; a `rating` that is not an integer from 1 to 5 is no rating. Never an error.
//
// Pure: no DOM, no network.
import type { StacCollection, StacItem } from "../catalog/types";
import { sdmField } from "./diagnostics";

/** what a reviewer is called when the document gives no name it may show. */
export const ANONYMOUS_REVIEWER = "Reviewer";
/** what stands where a comment held an address. */
export const REDACTED = "[contact detail removed]";
export const MAX_RATING = 5;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() ? v.trim() : undefined;

// ---- no contact details --------------------------------------------------------------------------------

/** a run that reads as a telephone number: seven or more digits, with the separators people write between them. */
const PHONE_RE = /\+?\d(?:[\s().-]*\d){6,}/;
/** an email address inside running text. */
const EMAIL_RE = /[^\s<>()[\],;:"']+@[^\s<>()[\],;:"']+/g;

/** true when `text` holds something that looks like a contact detail: an `@`, or a telephone number. */
export function looksLikeContact(text: string): boolean {
  return text.includes("@") || PHONE_RE.test(text);
}

/** a name or an affiliation as it may be shown: trimmed, or undefined when it is empty or looks like a contact. */
export function safeLabel(v: unknown): string | undefined {
  const t = str(v);
  return t && !looksLikeContact(t) ? t : undefined;
}

/** the reviewer's `id` as a link: an `http(s)` URL with no user information (the schema's rule), else undefined. */
export function safeReviewerUrl(v: unknown): string | undefined {
  const t = str(v);
  if (!t || !/^https?:\/\/[^@\s]+$/i.test(t)) return undefined;
  try {
    const u = new URL(t);
    return (u.protocol === "https:" || u.protocol === "http:") && !u.username && !u.password
      ? u.href
      : undefined;
  } catch {
    return undefined;
  }
}

/** a comment as it may be shown: an address in it is replaced, the rest is kept as written. (Numbers are left
 * alone: "between 1200-1500 m" is what a comment on a distribution says, so a telephone rule would eat it.) */
export function safeComment(v: unknown): string | undefined {
  const t = str(v);
  return t ? t.replace(EMAIL_RE, REDACTED) : undefined;
}

// ---- one review ----------------------------------------------------------------------------------------

export interface Review {
  /** the name to show: the reviewer's, else "Reviewer". */
  name: string;
  /** the reviewer's persistent identifier, to link the name to. */
  url?: string;
  affiliation?: string;
  /** the day of the review, `YYYY-MM-DD` (the date part of a date-time). */
  date: string;
  /** the day as a person reads it: "20 Nov 2026". */
  dateLabel: string;
  /** 1 to 5, or null: reviewed, no rating. */
  rating: number | null;
  comment?: string;
  /** the version the review names, as written. */
  version?: string;
  /** false when the review names another version than the Item's: marked, and left out of the mean. */
  current: boolean;
}

/** `YYYY-MM-DD` (optionally followed by `T...`) as a real calendar day, or null. */
export function reviewDay(v: unknown): { date: string; label: string } | null {
  const t = str(v);
  const m = t ? /^(\d{4})-(\d{2})-(\d{2})(?:T.+)?$/.exec(t) : null;
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12 || d < 1 || d > new Date(Date.UTC(y, mo, 0)).getUTCDate()) return null;
  return { date: `${m[1]}-${m[2]}-${m[3]}`, label: `${d} ${MONTHS[mo - 1]} ${y}` };
}

/** a `version` as text: a string, or the number a loose document writes; undefined for none. */
export function versionText(v: unknown): string | undefined {
  return typeof v === "number" && Number.isFinite(v) ? String(v) : str(v);
}

/** the version of the surface on screen: the Item's `version`, else its Collection's; null when neither says. */
export function itemVersionOf(
  item: StacItem | null,
  collection: StacCollection | null,
): string | null {
  return versionText(item?.properties?.version) ?? versionText(collection?.version) ?? null;
}

/** one `sdm:reviews` entry against the version on screen, or null for an entry that is not a review. */
export function parseReview(raw: unknown, itemVersion: string | null): Review | null {
  if (!isRecord(raw) || !isRecord(raw.reviewer)) return null;
  const day = reviewDay(raw.date);
  if (!day) return null;
  const url = safeReviewerUrl(raw.reviewer.id);
  const affiliation = safeLabel(raw.reviewer.affiliation);
  const r = raw.rating;
  const rating =
    typeof r === "number" && Number.isInteger(r) && r >= 1 && r <= MAX_RATING ? r : null;
  const comment = safeComment(raw.comment);
  const version = versionText(raw.version);
  return {
    name: safeLabel(raw.reviewer.name) ?? ANONYMOUS_REVIEWER,
    ...(url ? { url } : {}),
    ...(affiliation ? { affiliation } : {}),
    date: day.date,
    dateLabel: day.label,
    rating,
    ...(comment ? { comment } : {}),
    ...(version ? { version } : {}),
    current: version === undefined || itemVersion === null || version === itemVersion,
  };
}

// ---- the list and its summary --------------------------------------------------------------------------

export interface ReviewSummary {
  /** the mean rating of the current reviews that gave one; null when none did. */
  mean: number | null;
  /** how many ratings the mean is of. */
  rated: number;
  /** the reviews of the version on screen (with or without a rating). */
  current: number;
  /** the reviews of another version: listed, not counted. */
  other: number;
}

export interface Reviews {
  /** the reviews of the version on screen first, then those of another version; newest first within each. */
  list: Review[];
  summary: ReviewSummary;
  /** the version the reviews were compared with, or null. */
  itemVersion: string | null;
}

/** the summary of a list of parsed reviews: the mean of the current ratings, and the counts beside it. */
export function summarize(list: readonly Review[]): ReviewSummary {
  const current = list.filter((r) => r.current);
  const ratings = current.flatMap((r) => (r.rating === null ? [] : [r.rating]));
  return {
    mean: ratings.length > 0 ? ratings.reduce((a, b) => a + b, 0) / ratings.length : null,
    rated: ratings.length,
    current: current.length,
    other: list.length - current.length,
  };
}

/** `sdm:reviews` (Item, else Collection) as the panel shows it, or null when there is no usable review. */
export function reviewsOf(
  item: StacItem | null,
  collection: StacCollection | null,
): Reviews | null {
  const raw = sdmField(item, collection, "sdm:reviews");
  if (!Array.isArray(raw)) return null;
  const itemVersion = itemVersionOf(item, collection);
  const list = raw
    .map((r) => parseReview(r, itemVersion))
    .filter((r): r is Review => r !== null)
    .map((r, i) => ({ r, i }))
    // current first, then newest first; entries of the same day keep the document's order
    .sort(
      (a, b) =>
        Number(b.r.current) - Number(a.r.current) || b.r.date.localeCompare(a.r.date) || a.i - b.i,
    )
    .map((x) => x.r);
  return list.length > 0 ? { list, summary: summarize(list), itemVersion } : null;
}

// ---- the words -----------------------------------------------------------------------------------------

/** a mean as a person reads it: one decimal, none when it is whole ("4", "4.5", "3.7"). */
export function formatRating(mean: number): string {
  return String(Math.round(mean * 10) / 10);
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** the summary as text, for the eye beside the stars and for a screen reader: "4 of 5, 2 reviews". */
export function summaryText(s: ReviewSummary): string {
  if (s.mean !== null)
    return `${formatRating(s.mean)} of ${MAX_RATING}, ${plural(s.rated, "review", "reviews")}`;
  if (s.current > 0) return `Reviewed, no rating (${plural(s.current, "review", "reviews")})`;
  return "No review of this version";
}

/** what the summary leaves out of the mean, as one sentence, or "" when it counts everything. */
export function summaryNote(s: ReviewSummary): string {
  const parts: string[] = [];
  const unrated = s.current - s.rated;
  if (s.mean !== null && unrated > 0)
    parts.push(`${plural(unrated, "review", "reviews")} of this version gave no rating`);
  if (s.other > 0)
    parts.push(
      `${plural(s.other, "review is", "reviews are")} of another version and ${s.other === 1 ? "is" : "are"} not counted`,
    );
  if (parts.length === 0) return "";
  const text = parts.join("; ");
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}

/** one review's rating as text: "4 of 5", or "reviewed, no rating". */
export function ratingText(rating: number | null): string {
  return rating === null ? "reviewed, no rating" : `${rating} of ${MAX_RATING}`;
}

/** how full each of the five stars is for `value` (0 to 5), each from 0 to 1: 3.5 = [1, 1, 1, 0.5, 0]. */
export function starFills(value: number | null): number[] {
  const v =
    value === null || !Number.isFinite(value) ? 0 : Math.min(MAX_RATING, Math.max(0, value));
  return Array.from(
    { length: MAX_RATING },
    (_, i) => Math.round(Math.min(1, Math.max(0, v - i)) * 100) / 100,
  );
}

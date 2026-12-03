// Expert reviews of a surface (src/lib/sdm/reviews.ts, stac-sdm 1.1 `sdm:reviews`): one rule per test. The three
// that must not regress: a review of another version is never in the mean, a contact detail a document should
// not hold is never repeated, and a malformed entry is skipped without an error.
import { describe, expect, it } from "vitest";
import type { StacCollection, StacItem } from "../../../src/lib/catalog/types";
import {
  ANONYMOUS_REVIEWER,
  REDACTED,
  formatRating,
  itemVersionOf,
  looksLikeContact,
  parseReview,
  ratingText,
  reviewDay,
  reviewsOf,
  safeComment,
  safeLabel,
  safeReviewerUrl,
  starFills,
  summarize,
  summaryNote,
  summaryText,
} from "../../../src/lib/sdm/reviews";
import { demoCollection, demoItem } from "./demo";

const ORCID = "https://orcid.org/0000-0002-1825-0097";
const coll = (extra: Record<string, unknown>): StacCollection =>
  ({ type: "Collection", id: "c", ...extra }) as unknown as StacCollection;
const item = (properties: Record<string, unknown>): StacItem =>
  ({ type: "Feature", id: "i", properties, assets: {}, links: [] }) as unknown as StacItem;
const review = (over: Record<string, unknown> = {}) => ({
  reviewer: { name: "Josiah Carberry", id: ORCID, affiliation: "Example University" },
  date: "2026-11-20",
  rating: 4,
  comment: "Core range is right.",
  version: "2",
  ...over,
});

describe("one review", () => {
  it("carries who, when, the rating, the comment and the version", () => {
    expect(parseReview(review(), "2")).toEqual({
      name: "Josiah Carberry",
      url: ORCID,
      affiliation: "Example University",
      date: "2026-11-20",
      dateLabel: "20 Nov 2026",
      rating: 4,
      comment: "Core range is right.",
      version: "2",
      current: true,
    });
  });

  it("a reviewer with an id and no name is 'Reviewer', linked to the id", () => {
    const r = parseReview(review({ reviewer: { id: "https://example.org/reviewers/r-017" } }), "2");
    expect(r).toMatchObject({
      name: ANONYMOUS_REVIEWER,
      url: "https://example.org/reviewers/r-017",
    });
    expect(r?.affiliation).toBeUndefined();
  });

  it("a reviewer with a name and no id is plain text: no url", () => {
    const r = parseReview(review({ reviewer: { name: "Josiah Carberry" } }), "2");
    expect(r?.name).toBe("Josiah Carberry");
    expect(r?.url).toBeUndefined();
  });

  it("a review without a rating is 'reviewed, no rating'; a rating that is not an integer from 1 to 5 is none", () => {
    expect(parseReview(review({ rating: undefined }), "2")?.rating).toBeNull();
    for (const bad of [0, 6, 4.5, "4", null, NaN]) {
      expect(parseReview(review({ rating: bad }), "2")?.rating).toBeNull();
    }
    for (const ok of [1, 2, 3, 4, 5])
      expect(parseReview(review({ rating: ok }), "2")?.rating).toBe(ok);
    expect(ratingText(null)).toBe("reviewed, no rating");
    expect(ratingText(4)).toBe("4 of 5");
  });

  it("the day of a date-time is its date; a date that is not a calendar day is no date", () => {
    expect(reviewDay("2026-11-20")).toEqual({ date: "2026-11-20", label: "20 Nov 2026" });
    expect(reviewDay("2026-02-03T10:15:00Z")).toEqual({ date: "2026-02-03", label: "3 Feb 2026" });
    expect(reviewDay("2024-02-29")?.label).toBe("29 Feb 2024");
    for (const bad of [
      "2026-13-01",
      "2026-02-30",
      "2025-02-29",
      "20/11/2026",
      "2026-11",
      "",
      20261120,
    ])
      expect(reviewDay(bad)).toBeNull();
  });

  it("DEGRADE: an entry that is not a review is skipped, never an error", () => {
    for (const bad of [
      null,
      "a review",
      42,
      [],
      {},
      { date: "2026-11-20", rating: 4 }, // no reviewer
      { reviewer: "Josiah Carberry", date: "2026-11-20" }, // a reviewer that is not an object
      { reviewer: { name: "Josiah Carberry" } }, // no date
      { reviewer: { name: "Josiah Carberry" }, date: "last week" },
    ]) {
      expect(parseReview(bad, "2")).toBeNull();
    }
  });
});

describe("NO CONTACT DETAIL is ever repeated", () => {
  it("a name or an affiliation that holds an @ is not shown: 'Reviewer', no affiliation", () => {
    const r = parseReview(
      review({
        reviewer: {
          name: "j.carberry@example.org",
          id: ORCID,
          affiliation: "write to lab@example.org",
        },
      }),
      "2",
    );
    expect(r?.name).toBe(ANONYMOUS_REVIEWER);
    expect(r?.affiliation).toBeUndefined();
    expect(r?.url).toBe(ORCID);
    expect(JSON.stringify(r)).not.toContain("@");
  });

  it("a name that reads as a telephone number is not shown either", () => {
    expect(safeLabel("+1 (401) 555-0100")).toBeUndefined();
    expect(safeLabel("Josiah Carberry, 401 555 0100")).toBeUndefined();
    expect(looksLikeContact("UMR 7266, Example University")).toBe(false);
    expect(safeLabel("  Josiah Carberry ")).toBe("Josiah Carberry");
    expect(safeLabel("")).toBeUndefined();
    expect(safeLabel(7)).toBeUndefined();
  });

  it("an id is linked only as an http(s) URL with no user information", () => {
    expect(safeReviewerUrl(ORCID)).toBe(ORCID);
    expect(safeReviewerUrl("http://example.org/r/1")).toBe("http://example.org/r/1");
    for (const bad of [
      "mailto:j.carberry@example.org",
      "https://user@example.org/r/1",
      "https://user:secret@example.org/r/1",
      "javascript:alert(1)",
      "0000-0002-1825-0097",
      "https://example.org/a b",
      "tel:+14015550100",
      "",
      null,
    ]) {
      expect(safeReviewerUrl(bad)).toBeUndefined();
    }
  });

  it("an address in a comment is replaced; the rest of the comment, numbers included, is kept", () => {
    expect(safeComment("Ask me at j.carberry@example.org for the records.")).toBe(
      `Ask me at ${REDACTED} for the records.`,
    );
    expect(safeComment("Too deep: the species lives between 1200-1500 m.")).toBe(
      "Too deep: the species lives between 1200-1500 m.",
    );
    expect(safeComment("  ")).toBeUndefined();
  });
});

describe("a review of another version", () => {
  it("is marked, and is LEFT OUT OF THE MEAN", () => {
    const got = reviewsOf(
      item({ version: "2" }),
      coll({
        "sdm:reviews": [
          review({ rating: 4 }),
          review({ rating: 5 }),
          review({ rating: 1, version: "1" }),
        ],
      }),
    )!;
    expect(got.itemVersion).toBe("2");
    expect(got.list.map((r) => r.current)).toEqual([true, true, false]);
    expect(got.summary).toEqual({ mean: 4.5, rated: 2, current: 2, other: 1 });
    expect(summaryText(got.summary)).toBe("4.5 of 5, 2 reviews");
    expect(summaryNote(got.summary)).toBe("1 review is of another version and is not counted.");
  });

  it("the Item's version wins over the Collection's; the Collection's stands in when the Item states none", () => {
    expect(itemVersionOf(item({ version: "3" }), coll({ version: "2" }))).toBe("3");
    expect(itemVersionOf(item({}), coll({ version: "2" }))).toBe("2");
    expect(itemVersionOf(item({ version: 2 }), null)).toBe("2");
    expect(itemVersionOf(item({}), coll({}))).toBeNull();
    expect(itemVersionOf(null, null)).toBeNull();
  });

  it("a review that names no version, or any review of an Item that states none, counts", () => {
    expect(parseReview(review({ version: undefined }), "2")?.current).toBe(true);
    expect(parseReview(review({ version: "1" }), null)?.current).toBe(true);
    expect(parseReview(review({ version: "1" }), "2")?.current).toBe(false);
    // a loose document writes a number: 2 is version "2"
    expect(parseReview(review({ version: 2 }), "2")?.current).toBe(true);
  });

  it("when every review is of another version there is no mean, and the summary says so", () => {
    const got = reviewsOf(item({ version: "3" }), coll({ "sdm:reviews": [review(), review()] }))!;
    expect(got.summary).toEqual({ mean: null, rated: 0, current: 0, other: 2 });
    expect(summaryText(got.summary)).toBe("No review of this version");
    expect(summaryNote(got.summary)).toBe("2 reviews are of another version and are not counted.");
  });
});

describe("the summary", () => {
  it("is the mean of the ratings given; a review without a rating is listed, not counted", () => {
    const s = summarize([
      parseReview(review({ rating: 5 }), "2")!,
      parseReview(review({ rating: 2 }), "2")!,
      parseReview(review({ rating: undefined }), "2")!,
    ]);
    expect(s).toEqual({ mean: 3.5, rated: 2, current: 3, other: 0 });
    expect(summaryText(s)).toBe("3.5 of 5, 2 reviews");
    expect(summaryNote(s)).toBe("1 review of this version gave no rating.");
  });

  it("one review is 'review', a whole mean has no decimal, a third is one decimal", () => {
    expect(summaryText(summarize([parseReview(review({ rating: 4 }), "2")!]))).toBe(
      "4 of 5, 1 review",
    );
    expect(formatRating(4)).toBe("4");
    expect(formatRating(11 / 3)).toBe("3.7");
    expect(formatRating(4.5)).toBe("4.5");
  });

  it("reviews without any rating: reviewed, no rating", () => {
    const s = summarize([parseReview(review({ rating: undefined }), "2")!]);
    expect(s.mean).toBeNull();
    expect(summaryText(s)).toBe("Reviewed, no rating (1 review)");
    expect(summaryNote(s)).toBe("");
  });

  it("the stars of a value: full, part, empty", () => {
    expect(starFills(4)).toEqual([1, 1, 1, 1, 0]);
    expect(starFills(3.5)).toEqual([1, 1, 1, 0.5, 0]);
    expect(starFills(11 / 3)).toEqual([1, 1, 1, 0.67, 0]);
    expect(starFills(null)).toEqual([0, 0, 0, 0, 0]);
    expect(starFills(9)).toEqual([1, 1, 1, 1, 1]);
    expect(starFills(-1)).toEqual([0, 0, 0, 0, 0]);
  });
});

describe("reviewsOf: the list a panel shows", () => {
  it("is absent without the field, with an empty list, or when no entry is usable", () => {
    expect(reviewsOf(item({}), coll({}))).toBeNull();
    expect(reviewsOf(null, null)).toBeNull();
    expect(reviewsOf(item({}), coll({ "sdm:reviews": [] }))).toBeNull();
    expect(reviewsOf(item({}), coll({ "sdm:reviews": "five stars" }))).toBeNull();
    expect(reviewsOf(item({}), coll({ "sdm:reviews": [null, { rating: 5 }] }))).toBeNull();
  });

  it("skips the malformed entries and keeps the rest", () => {
    const got = reviewsOf(
      item({}),
      coll({ "sdm:reviews": [null, review({ rating: 3 }), { rating: 5 }] }),
    )!;
    expect(got.list).toHaveLength(1);
    expect(got.summary.mean).toBe(3);
  });

  it("the Item's own reviews win over the Collection's", () => {
    const got = reviewsOf(
      item({ "sdm:reviews": [review({ rating: 1 })] }),
      coll({ "sdm:reviews": [review({ rating: 5 })] }),
    )!;
    expect(got.summary.mean).toBe(1);
  });

  it("lists the reviews of this version first, newest first, then those of another version", () => {
    const got = reviewsOf(
      item({ version: "2" }),
      coll({
        "sdm:reviews": [
          review({ date: "2026-12-01", version: "1", comment: "old, newest" }),
          review({ date: "2026-11-20", comment: "a" }),
          review({ date: "2026-11-25", comment: "b" }),
          review({ date: "2026-11-20", comment: "c" }),
        ],
      }),
    )!;
    expect(got.list.map((r) => r.comment)).toEqual(["b", "a", "c", "old, newest"]);
  });

  it("the demo collection: two reviews of version 2 (mean 4.5), one of version 1, no contact detail", () => {
    const got = reviewsOf(demoItem("present_m01"), demoCollection())!;
    expect(got.itemVersion).toBe("2");
    expect(got.summary).toEqual({ mean: 4.5, rated: 2, current: 2, other: 1 });
    expect(got.list.map((r) => [r.name, r.rating, r.current, r.version])).toEqual([
      ["Reviewer", 5, true, "2"],
      ["Josiah Carberry", 4, true, "2"],
      ["Josiah Carberry", 2, false, "1"],
    ]);
    expect(got.list[1].url).toBe(ORCID);
    expect(JSON.stringify(got)).not.toContain("@");
  });
});

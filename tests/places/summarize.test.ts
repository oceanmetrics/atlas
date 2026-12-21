// The words of the Summarize tool (src/places/summarize.ts): the sentence, the two views, the Table's empty notes.
import { describe, expect, it } from "vitest";
import { summarizeOptions, summarizeSentence, tableNote } from "../../src/places/summarize";

describe("summarizeSentence", () => {
  it("names the current item", () => {
    expect(summarizeSentence("Fin whale")).toBe("Summarize Fin whale over the places you choose.");
  });
  it("says a layer when there is no item", () => {
    expect(summarizeSentence(null)).toBe("Summarize a layer over the places you choose.");
  });
  it("the Scores lens (0.18.0) says what its two views hold, whatever the item", () => {
    expect(summarizeSentence(null, "scores")).toBe(
      "See the scores of the places you choose; the Table lists species and ranks every Program Area.",
    );
    expect(summarizeSentence("Score", "scores")).toBe(summarizeSentence(null, "scores"));
    expect(summarizeSentence("Fin whale", "species")).toBe(summarizeSentence("Fin whale"));
  });
});

describe("summarizeOptions: Places | Table", () => {
  it("two options, the Table one carrying the count only when it is not zero", () => {
    expect(summarizeOptions(0)).toEqual([
      { value: "places", label: "Places" },
      { value: "table", label: "Table" },
    ]);
    expect(summarizeOptions(3).map((o) => o.label)).toEqual(["Places", "Table (3)"]);
  });
});

describe("tableNote: what the Table view says when it has no table", () => {
  it("no place chosen: says so (the panel adds the way to the Places view)", () => {
    expect(tableNote(true, 0)).toBe("No places chosen yet.");
  });
  it("a lens that cannot summarize an item over places says so in one line", () => {
    expect(tableNote(false, 2)).toMatch(/not available/);
  });
  it("a table to show: no note", () => {
    expect(tableNote(true, 2)).toBeNull();
  });
});

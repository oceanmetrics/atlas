// places/summarize.ts -- the words of the Summarize tool (`SummarizePanel.svelte`): what it does, its two views
// and the Table view's empty states. Plain functions, so a test can assert them.
/** structurally `Tabs.svelte`'s `TabOption` (a plain `tsc` cannot read a `.svelte` file's module exports). */
export interface SummarizeOption {
  value: string;
  label: string;
}

/** the one sentence at the top: names the current item when there is one. The Scores lens (0.18.0) says what
 * its two views hold instead: each place's scores, and the Table's species and Program Areas. */
export function summarizeSentence(subject: string | null, lens?: string): string {
  if (lens === "scores")
    return "See the scores of the places you choose; the Table lists species and ranks every Program Area.";
  return subject
    ? `Summarize ${subject} over the places you choose.`
    : "Summarize a layer over the places you choose.";
}

/** the two views; the Table option carries the count of chosen places when it is not zero. */
export function summarizeOptions(count: number): SummarizeOption[] {
  return [
    { value: "places", label: "Places" },
    { value: "table", label: count > 0 ? `Table (${count})` : "Table" },
  ];
}

/** the Table view's one-line note when it has no table to show, else `null`. */
export function tableNote(summarizable: boolean, count: number): string | null {
  if (!summarizable) return "Summaries over places are not available for this layer yet.";
  if (count === 0) return "No places chosen yet.";
  return null;
}

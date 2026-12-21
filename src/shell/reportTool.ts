// The Report tool as the shell reaches it: one lazily loaded module (`loadReport` in
// `virtual:instance-modules`), so an instance whose rail has no Report carries none of it. The pane
// (ReportPane.svelte: the subject sentence, Open report and the recent reports) is its own chunk, and
// so is the instance's Places flow, which Summarize shows as its Places view (0.18.0); the subject rules
// are the plain functions the panel header and the Table read.
export { lastClickedInPlaces, reportSubjects, type ReportSubject } from "../lib/state/subjects";

export const components = {
  Pane: () => import("./ReportPane.svelte"),
  // the instance's Places flow, Summarize's Places view (MarineSensitivity/atlas 0.10.93's Places panel: the
  // list, pick mode and the Program Area picker, the gazetteer picker, draw, coordinates, upload, the
  // selected place's results)
  Places: () => import("../places/ReportPlaces.svelte"),
};

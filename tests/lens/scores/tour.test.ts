// The Scores lens' tour stops (src/lens/scores/tour.ts, 0.18.0): the rail they walk is this instance's
// (Layers · Details · Summarize · Report), each step opens its own tool, the Table step lands on the ranked
// Program Areas, and every anchor is an attribute selector. Before 0.18.0 the Scores lens walked the
// Collections stops ("Collections maps a published layer"), on an instance with no Collections lens.
import { afterEach, describe, expect, it, vi } from "vitest";

// the request is a runes module (`$state`), which this plain-Node project does not compile: a stand-in records it
const tableTabRequest = vi.hoisted(() => ({ tab: null as string | null }));
vi.mock("../../../src/shell/tableTab.svelte", () => ({
  requestTableTab: (tab: string) => (tableTabRequest.tab = tab),
}));

import { SCORES_TOUR_STEPS } from "../../../src/lens/scores/tour";
import { SPECIES_TOUR_STEPS, type TourActions } from "../../../src/shell/tour";
import { TOOL_ORDER } from "../../../src/shell/tools";

function fakeActions(lens: "scores" | "species" = "scores") {
  const calls = { setLens: [] as string[], selectTool: [] as string[] };
  const a: TourActions = {
    getLens: () => lens,
    setLens: (l) => calls.setLens.push(l),
    selectTool: (t) => calls.selectTool.push(t),
    snapshot: () => {},
    restore: () => {},
  };
  return { a, calls };
}

afterEach(() => void (tableTabRequest.tab = null));

describe("SCORES_TOUR_STEPS", () => {
  it("walks map, release, lenses, layers, click, details, Summarize, its Table and Report", () => {
    expect(SCORES_TOUR_STEPS.map((s) => s.id)).toEqual([
      "map",
      "release",
      "lenses",
      "layers",
      "click",
      "details",
      "places",
      "table",
      "report",
    ]);
  });

  it("every rail entry of this instance has its step, by the entry's own label", () => {
    const titles = SCORES_TOUR_STEPS.map((s) => s.title);
    for (const t of ["Layers", "Details", "Summarize", "Report"]) expect(titles).toContain(t);
    expect(TOOL_ORDER).toEqual(["layers", "details", "places", "report"]);
    // regression (0.18.0): no step names a rail entry this instance does not have
    expect(SCORES_TOUR_STEPS.map((s) => s.element)).not.toContain('[data-tour="rail-table"]');
    expect(SCORES_TOUR_STEPS.map((s) => s.description).join(" ")).not.toMatch(/Collections/);
  });

  it("each tool step opens exactly its own tool", () => {
    for (const [id, tool] of [
      ["layers", "layers"],
      ["details", "details"],
      ["places", "places"],
      ["table", "table"],
      ["report", "report"],
    ] as const) {
      const { a, calls } = fakeActions();
      SCORES_TOUR_STEPS.find((s) => s.id === id)?.before?.(a);
      expect(calls.selectTool, id).toEqual([tool]);
      expect(calls.setLens).toEqual([]);
    }
  });

  it("the Table step lands on the ranked Program Areas (Summarize's tabs as its anchor)", () => {
    const { a } = fakeActions();
    const step = SCORES_TOUR_STEPS.find((s) => s.id === "table");
    step?.before?.(a);
    expect(tableTabRequest.tab).toBe("zones");
    expect(step?.element).toBe('[data-tour="summarize-tabs"]');
  });

  it("the map step switches to Scores only when the tour started elsewhere", () => {
    const from = fakeActions("species");
    SCORES_TOUR_STEPS[0]?.before?.(from.a);
    expect(from.calls.setLens).toEqual(["scores"]);
    const on = fakeActions("scores");
    SCORES_TOUR_STEPS[0]?.before?.(on.a);
    expect(on.calls.setLens).toEqual([]);
  });

  it("every anchor is a data-tour or data-testid attribute; copy is at most two sentences", () => {
    for (const step of SCORES_TOUR_STEPS) {
      expect(step.element, step.id).toMatch(/\[data-(tour|testid)="[a-z0-9-]+"\]/);
      const sentences = step.description.split(/(?<=[.!?])\s+/).filter(Boolean);
      expect(sentences.length, step.id).toBeLessThanOrEqual(2);
    }
  });
});

describe("SPECIES_TOUR_STEPS on this instance", () => {
  it("regression (0.18.0): the last step points back to Scores, not to a Collections lens it has not", () => {
    expect(SPECIES_TOUR_STEPS.find((s) => s.id === "back")?.description).toBe(
      "Switch to Scores to see the sensitivity scores.",
    );
  });
});

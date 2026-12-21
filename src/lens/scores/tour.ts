// The guided tour's stops on the Scores lens (MarineSensitivity/atlas 0.10.83's `SCORES_TOUR_STEPS`, brought
// up to the 0.18.0 rail: Layers · Details · Summarize · Report). Plain data like `src/shell/tour.ts`, but
// reached only through this lens' lazy module (`shell.ts`), so an instance without the lens carries none of
// it. Before 0.18.0 the Scores lens walked the Collections stops ("Collections maps a published layer").
import type { TourStep } from "../../shell/tour";
import { requestTableTab } from "../../shell/tableTab.svelte";

export const SCORES_TOUR_STEPS: TourStep[] = [
  {
    id: "map",
    element: '[data-tour="map"]',
    side: "left",
    align: "start",
    title: "The map",
    description:
      "Colour is the combined sensitivity score for each 0.05° cell of US waters (red high, blue low).",
    // guarded, as the Collections and Species first steps are: an unneeded setLens() restarts the lens' load
    before: (a) => {
      if (a.getLens() !== "scores") a.setLens("scores");
    },
  },
  {
    id: "release",
    element: '[data-tour="version-chip"]',
    side: "bottom",
    align: "start",
    title: "The release",
    description: "You are looking at this release; every published release is here.",
  },
  {
    id: "lenses",
    element: '[data-tour="lens-switch"]',
    side: "bottom",
    title: "The lenses",
    description: "Scores ranks places; Species shows one species' distribution.",
  },
  {
    id: "layers",
    element: '[data-tour="rail-layers"]',
    side: "right",
    title: "Layers",
    description:
      "Choose the score layer, Program Areas or cells, and the outlines. Add place boundaries, such as EEZs or sanctuaries, to see them on the map.",
    before: (a) => a.selectTool("layers"),
  },
  {
    id: "click",
    element: '[data-tour="map"]',
    side: "left",
    align: "start",
    title: "Click",
    description: "Click a cell or a Program Area for its score and a link to its details.",
  },
  {
    id: "details",
    element: '[data-tour="rail-details"]',
    side: "right",
    title: "Details",
    description: "The flower for what you clicked; add it to your places or open its table.",
    before: (a) => a.selectTool("details"),
  },
  {
    // Summarize's Places view: the Places flow (`ReportPlaces.svelte`'s `[data-tour="places-heading"]`)
    id: "places",
    element: '[data-tour="places-heading"]',
    side: "right",
    title: "Summarize",
    description:
      "Choose places: a Program Area, the gazetteer, your own drawn area, coordinates or a file.",
    before: (a) => a.selectTool("places"),
  },
  {
    // Summarize's Table view, on the ranked Program Areas (the panel opens on Species otherwise)
    id: "table",
    element: '[data-tour="summarize-tabs"]',
    side: "right",
    title: "Table",
    description: "Every Program Area ranked; tick some and report on them.",
    before: (a) => {
      requestTableTab("zones");
      a.selectTool("table");
    },
  },
  {
    id: "report",
    element: '[data-tour="rail-report"]',
    side: "right",
    title: "Report",
    description: "Build a printable, downloadable report on your places.",
    before: (a) => a.selectTool("report"),
  },
];

// placePicker/types.ts -- what a host hands the place picker and what it gets back. Plain data.
import type { PickerMapSpec, PickerPaint } from "./mapStyle";
import type { PickRow } from "./rows";

/** one gazetteer collection the picker can show. */
export interface PickerCollection {
  slug: string;
  label: string;
  /** its number of places, for the chooser; `null` when not known. */
  n: number | null;
  /** its tiles, drawn on the picker's own map. */
  map: PickerMapSpec;
  /** the collection's own colours: a place that is not chosen. */
  paint: Pick<PickerPaint, "line" | "fill">;
  /** a short line under its title in the chooser (its kind of place, e.g. "protected area"). */
  note?: string | null;
  /** drawn on the host's own map now: the chooser marks it "drawn". */
  drawn?: boolean;
}

/** the collections under one heading of the chooser. */
export interface PickerGroup {
  label: string;
  collections: PickerCollection[];
}

/** the choice in one collection the picker showed, handed to the host on Apply. */
export interface PickerResult {
  slug: string;
  label: string;
  /** the collection's places as listed; with `listed` false (the index did not answer) only the places
   * clicked on the map. */
  rows: PickRow[];
  listed: boolean;
  selected: Set<string>;
}

/**
 * One way to end the dialog, worded by the host for the choice as it stands (the picker asks again on every
 * change). The buttons are shown in the order given; the `primary` one is drawn as the main action.
 */
export interface PickerAction {
  id: string;
  label: string;
  primary: boolean;
  /** why this action cannot be taken now: it is then disabled and the sentence is shown, else `null`. */
  problem: string | null;
  /** a short sentence about what the action would do (e.g. "2 will not fit"), shown in the footer; optional. */
  note?: string | null;
}

/** a host's cap on the number of places (a list of at most 20): see `selection.ts` `roomFor`. */
export interface PickerCap {
  /** the most places the host's list holds. */
  max: number;
  /** the host's places that are no gazetteer place. */
  other: number;
  /** the ids of the gazetteer places in the host's list. */
  held: readonly string[];
  /** what to say when the list is full. */
  words: string;
}

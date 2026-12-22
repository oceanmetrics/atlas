// the environmental layer's pickers (0.22.0): the layer, and the depth of a 3-D layer. not native selects: macOS opens a
// select's menu with the chosen item over the field, so at the bottom of a window it showed three items of the whole
// catalog. each is a button that opens a popover (../ui/Popover.svelte, which opens on the side with more room) with
// a filter field and the list, grouped by dataset as `@oceanmetrics/map/layers` `layerChoices` gives them. the filter
// and the arrow keys are the place picker's own rules (`@oceanmetrics/places-ui` `filterChooser`, `chooserOrder`,
// `stepIn`), so the two pickers search and move alike.
import {
  chooserOrder,
  filterChooser,
  stepIn,
  type PickerCollection,
  type PickerGroup,
} from "@oceanmetrics/places-ui";

/** a choice: its value, its words, and the code behind the words (searched too, and its tooltip) */
export interface PickChoice {
  value: string;
  label: string;
  code?: string;
}

/** a heading and its choices; a heading of "" is a list with no heading (None, the depths) */
export interface PickGroup {
  label: string;
  choices: PickChoice[];
}

/** the entry after the list that is not a choice: "Add a layer from a URL" */
export const PICK_ACTION = "\u0000action";

/** the choices grouped by their `group` in the order they come, those with none under no heading */
export function pickGroups(choices: readonly (PickChoice & { group?: string })[]): PickGroup[] {
  const out: PickGroup[] = [];
  for (const c of choices) {
    const label = c.group ?? "";
    const g = out.find((x) => x.label === label) ?? out[out.push({ label, choices: [] }) - 1];
    g.choices.push({ value: c.value, label: c.label, code: c.code });
  }
  return out;
}

// the place picker's collections are the choices: the words are the title, the value the slug, the code the note
const asChooser = (groups: readonly PickGroup[]): PickerGroup[] =>
  groups.map((g) => ({
    label: g.label,
    collections: g.choices.map(
      (c) =>
        ({
          label: c.label,
          slug: c.value,
          note: c.code ?? null,
          choice: c,
        }) as unknown as PickerCollection,
    ),
  }));
const fromChooser = (groups: readonly PickerGroup[]): PickGroup[] =>
  groups.map((g) => ({
    label: g.label,
    choices: g.collections.map((c) => (c as unknown as { choice: PickChoice }).choice),
  }));

/** the groups left by the filter: every word in the choice's words, its code or its heading (case and accents ignored) */
export const filterPick = (groups: readonly PickGroup[], q: string): PickGroup[] =>
  fromChooser(filterChooser(asChooser(groups), q));

/** the values in the order they are read, then the action when there is one */
export const pickOrder = (groups: readonly PickGroup[], action: boolean): string[] => [
  ...chooserOrder(asChooser(groups)),
  ...(action ? [PICK_ACTION] : []),
];

/**
 * the value the key moves to: ArrowDown and ArrowUp one entry (stopping at the ends; from none, the first); null for any
 * other key (Home and End stay in the filter field, as in any text field)
 */
export const stepPick = (order: readonly string[], current: string | null, key: string) =>
  key === "ArrowDown" || key === "ArrowUp" ? stepIn(order, current, key) : null;

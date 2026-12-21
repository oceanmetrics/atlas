// places/pickerKit.ts -- the place picker as ONE lazy load: the shared `<om-place-picker>` element
// (`@oceanmetrics/places-ui/define`, which registers it), this app's dialog around it (`PlacePickerDialog.svelte`:
// the Modal, the map, the actions) and this app's rules for its two hosts (`pickerHost.ts`). None of it is in the
// first load: a host calls `loadPickerKit()` the first time its button is pressed, and the same promise serves
// every later call.
import type { PlacesClient } from "@oceanmetrics/places-ui";

export interface PickerKit {
  Picker: typeof import("./PlacePickerDialog.svelte").default;
  host: typeof import("./pickerHost");
}

let kit: Promise<PickerKit> | null = null;

/** the element, the dialog and the host rules, loaded once; a failed load is forgotten, so the next press tries
 * again. */
export function loadPickerKit(): Promise<PickerKit> {
  kit ??= Promise.all([
    import("@oceanmetrics/places-ui/define"),
    import("./PlacePickerDialog.svelte"),
    import("./pickerHost"),
  ]).then(
    ([, picker, host]) => ({ Picker: picker.default, host }),
    (e: unknown) => {
      kit = null;
      throw e;
    },
  );
  return kit;
}

/** the places of a collection for the dialog's choice (the gazetteer client, lazy like every use of it). */
export function loadPickerRows(slug: string, opts: { areasOnly?: boolean } = {}) {
  return import("../lib/gazetteer/resolve").then((m) => m.listCollectionPlaces(slug, opts));
}

/** the app's gazetteer client, for the element to read the manifest, the index and the search through. */
export function loadPickerClient(): Promise<PlacesClient> {
  return import("../lib/gazetteer/resolve").then((m) => m.pickerClient());
}

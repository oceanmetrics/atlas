// places/pickerKit.ts -- the place picker as ONE lazy load: the dialog (`lib/placePicker/PlacePicker.svelte`)
// and this app's rules for its two hosts (`pickerHost.ts`). Neither is in the first load: a host calls
// `loadPickerKit()` the first time its button is pressed, and the same promise serves every later call.
export interface PickerKit {
  Picker: typeof import("../lib/placePicker/PlacePicker.svelte").default;
  host: typeof import("./pickerHost");
}

let kit: Promise<PickerKit> | null = null;

/** the dialog and the host rules, loaded once; a failed load is forgotten, so the next press tries again. */
export function loadPickerKit(): Promise<PickerKit> {
  kit ??= Promise.all([
    import("../lib/placePicker/PlacePicker.svelte"),
    import("./pickerHost"),
  ]).then(
    ([picker, host]) => ({ Picker: picker.default, host }),
    (e: unknown) => {
      kit = null;
      throw e;
    },
  );
  return kit;
}

/** the places of a collection for the picker's table (the gazetteer client, lazy like every use of it). */
export function loadPickerRows(slug: string, opts: { areasOnly?: boolean } = {}) {
  return import("../lib/gazetteer/resolve").then((m) => m.listCollectionPlaces(slug, opts));
}

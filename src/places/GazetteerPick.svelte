<script lang="ts">
  // "Pick from gazetteer" of Summarize's Places view: the button and the place picker it opens (`<om-place-picker>`
  // of @oceanmetrics/places-ui in `PlacePickerDialog.svelte`, all of it one lazy kit, `pickerKit.ts`). The one
  // Summarize host of the picker: both Places flows mount it (`Places.svelte`, and `ReportPlaces.svelte` on an
  // instance with the Report tool), so neither keeps a picker of its own (`tests/placePicker/wiring.test.ts`).
  //
  // The dialog opens on a chooser of the collections whose places are areas (grouped by authority, the same
  // manifest as the Layers panel's Place boundaries, `mapStore.overlays`) and one search over places and
  // collections, then a map of a collection's places and a table of them. Its primary action is Summarize these:
  // a chosen place is in the list BY REFERENCE (a `p.` token carrying the place_id, never the geometry), a place
  // of the list that is dropped leaves it, and the picker holds no more than the list has room for. Its other
  // action, Draw, draws the collection on the map (Layers' Place boundaries). The rules are `pickerHost.ts`; while
  // the manifest cannot be read the built-in collection is the one on offer.
  import { tick } from "svelte";
  import Pill from "../lib/ui/Pill.svelte";
  import { notify } from "../lib/ui/announcer";
  import type { Place } from "../lib/geo/placeCodec";
  import type { SelStore } from "../lib/state/sel.svelte";
  import type { PlacesMapStore } from "./placesMap.svelte";
  import { hashFromPlaces } from "./model";
  import { loadPickerClient, loadPickerKit, loadPickerRows, type PickerKit } from "./pickerKit";
  import type { PlacesClient } from "@oceanmetrics/places-ui";
  import type { PickerResult } from "./pickerHost";
  import {
    PLACES_ATTRIBUTION,
    PLACES_SLUG,
    PLACES_SOURCE_LAYER,
    gazetteerDataBase,
    placesTilesUrl,
  } from "../lib/gazetteer/config";

  interface Props {
    /** the Summarize list (`#pl=`) as it stands. */
    places: readonly Place[];
    /** the selected place of the list, or `null`. */
    selectedIndex: number | null;
    selStore: SelStore;
    mapStore: PlacesMapStore;
    /** the host stops what would also want the pointer (a draw session, pick mode) before the dialog opens. */
    beforeOpen?: () => void;
    /** each place added, for the host's recent places. */
    remember?: (p: Place) => void;
    /** the indexes of the list's places the picker took out (ascending), for a host's own index of them. */
    onRemoved?: (removed: number[]) => void;
  }
  let { places, selectedIndex, selStore, mapStore, beforeOpen, remember, onRemoved }: Props =
    $props();

  let pickOpen = $state(false);
  let kit = $state.raw<PickerKit | null>(null);
  let pickClient = $state.raw<PlacesClient | null>(null);
  let pickBusy = $state(false);
  let pickOpener: HTMLElement | null = null;
  let pickBar: HTMLElement | undefined = $state();

  /** the slugs on offer in the chooser's order, read as the dialog opens */
  let pickOrder = $state<string[]>([]);
  /** Summarize sums areas only */
  const AREA_KINDS = ["polygon"] as const;
  const offered = $derived(mapStore.overlays.groups.flatMap((g) => g.layers));
  const builtIn = (): string[] => [PLACES_SLUG];
  const pickSlugs = $derived.by(() => {
    if (!kit || !pickOpen) return [];
    const slugs = kit.host.offeredSlugs(offered, kit.host.isAreaLayer);
    return slugs.length ? slugs : builtIn();
  });
  const pickSlug = $derived(
    kit && pickOpen ? kit.host.firstPickSlug(pickOrder, kit.host.lastPick()) : null,
  );
  const overlayOf = (slug: string) => mapStore.overlays.layers.find((l) => l.slug === slug);
  /** the built-in collection's tiles, offered (and drawn) while the manifest cannot be read */
  const builtInTiles = () => ({
    pmtiles: placesTilesUrl(gazetteerDataBase()),
    sourceLayer: PLACES_SOURCE_LAYER,
    attribution: PLACES_ATTRIBUTION,
  });

  async function openPicker() {
    if (pickBusy) return;
    beforeOpen?.();
    pickOpener = pickBar?.querySelector<HTMLElement>("button") ?? null;
    pickBusy = true;
    try {
      kit ??= await loadPickerKit();
      // the app's gazetteer client (the element marks the collections the map draws, `drawn`, and offers the
      // built-in collection when the list of collections cannot be read, `fallback`)
      pickClient = await loadPickerClient();
      const slugs = kit.host.offeredSlugs(offered, kit.host.isAreaLayer);
      pickOrder = await kit.host.chooserSlugs(
        pickClient,
        slugs.length ? slugs : builtIn(),
        AREA_KINDS,
      );
      pickOpen = true;
    } catch {
      notify("The place picker could not be loaded. Try again.");
    } finally {
      pickBusy = false;
    }
  }

  function closePicker() {
    pickOpen = false;
    const opener = pickOpener;
    pickOpener = null;
    void tick().then(() => {
      if (opener?.isConnected) opener.focus();
    });
  }

  function applyPicker(results: PickerResult[], shown: string, action: string) {
    if (!kit) return;
    const { applyToPlaces, changeWords, indexAfter } = kit.host;
    kit.host.rememberPick(shown); // the next opening (either host) starts where this one was
    if (action === kit.host.DRAW) {
      const layer = overlayOf(shown);
      const result = results.find((r) => r.slug === shown);
      if (!layer || !result) return;
      const choice = kit.host.drawChoice(result);
      if (typeof choice === "object" && "tooMany" in choice) return;
      mapStore.overlays.choose(layer.slug, choice);
      notify(
        `${kit.host.drawWords(choice, layer.label, mapStore.overlays.countWords(layer))} It is listed under Place boundaries in Layers.`,
      );
      return;
    }
    const change = applyToPlaces(places, results, { drop: true });
    if (!change.added.length && !change.removed.length) {
      notify(change.refused ?? changeWords(change));
      return;
    }
    for (const p of change.added) remember?.(p);
    mapStore.fitPlaces(change.added);
    if (change.removed.length) onRemoved?.(change.removed);
    const kept = indexAfter(selectedIndex, change.removed);
    selStore.set({
      pl: hashFromPlaces(change.places),
      sel: change.added.length
        ? `place:${change.places.length - 1}`
        : kept === null
          ? selectedIndex === null
            ? selStore.sel.sel
            : undefined
          : `place:${kept}`,
    });
    notify(change.refused ? `${changeWords(change)} ${change.refused}` : changeWords(change));
  }
</script>

<section
  class="pick-bar"
  aria-label="Pick from gazetteer"
  data-testid="gazetteer-pick"
  bind:this={pickBar}
>
  <Pill label="Pick from gazetteer" pressed={pickOpen} onclick={openPicker} />
  <span class="pick-note">A map and a table of each collection's places</span>
</section>

{#if pickOpen && kit && pickSlug && pickClient}
  {@const host = kit.host}
  {@const theme = host.pickerTheme(document.documentElement.dataset.theme)}
  {@const held = host.placesHeld(places)}
  <kit.Picker
    open={true}
    title="Pick places"
    client={pickClient}
    slugs={pickSlugs}
    kinds={AREA_KINDS}
    slug={pickSlug}
    start="chooser"
    {theme}
    colors={host.pickerColors(theme)}
    drawn={mapStore.overlays.on}
    fallback={host.builtInLayer(builtInTiles())}
    value={host.placesValue(places)}
    max={host.placesMax(places)}
    loadRows={(slug) => loadPickerRows(slug, { areasOnly: true })}
    initial={(_slug, rows) => host.placesInitial(held, rows)}
    actions={(results, shown) => {
      const all = host.pickerActions({
        host: "summarize",
        results,
        shown,
        n: shown ? (overlayOf(shown.slug)?.n ?? null) : null,
        places,
        summarizable: () => true,
      });
      // the built-in collection (the manifest could not be read) is no boundary the Layers panel can draw
      return all.filter((a) => a.id !== host.DRAW || (shown && overlayOf(shown.slug)));
    }}
    onapply={applyPicker}
    onclose={closePicker}
  />
{/if}

<style>
  .pick-bar {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    flex-wrap: wrap;
  }

  .pick-note {
    font-size: var(--text-xs);
    color: var(--text-secondary);
  }
</style>

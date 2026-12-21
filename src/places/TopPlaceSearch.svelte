<script lang="ts">
  // The top bar's place search (ATL-09, 0.13.0: one search; the Ocean Metrics bar's own place search, which left for the
  // Places site, is off in this app). A field and a dropdown of hits on the Collections lens and in the phone's search
  // dialog; in the Species lens the species search's text drives `query` and only the hits render (its dropdown's places
  // part). Adding a hit puts the place in the Places list by reference and selects it, the map frames it once its
  // outline is read, and `onAdded` opens the Places tool. A place already in the list is selected and framed again.
  // A lazy chunk of an instance with the place search (`__PLACE_SEARCH__` in Shell.svelte: Summarize on the rail, `places.search` not false), loaded on the first focus of
  // the plain field the shell shows until then (ATL-06: nothing of the search on a first load); `initial` and `autofocus`
  // carry what was typed there and the focus across the swap.
  import { onMount, untrack } from "svelte";
  import { notify } from "../lib/ui/announcer";
  import { uid } from "../lib/ui/uid";
  import type { GazHit } from "../lib/gazetteer/resolve";
  import type { SelStore } from "../lib/state/sel.svelte";
  import type { PlacesMapStore } from "./placesMap.svelte";
  import { MAX_PLACES, findOrAddGazPlace, hashFromPlaces, placesFromHash } from "./model";
  import { createPlaceSearch } from "./placeSearch.svelte";
  import PlaceHits from "./PlaceHits.svelte";

  interface Props {
    selStore: SelStore;
    mapStore: PlacesMapStore;
    /** a place was added (or found): open the Places tool */
    onAdded?: () => void;
    label?: string;
    /** given: the text of another search (the species search) drives this one, and only its hits render */
    query?: string;
    /** the dropdown in the flow (the phone's dialog), not over the page */
    inline?: boolean;
    /** text typed in the shell's plain field before this chunk loaded */
    initial?: string;
    /** take the focus on mount (the plain field had it) */
    autofocus?: boolean;
  }

  let {
    selStore,
    mapStore,
    onAdded,
    label = "Search places",
    query,
    inline = false,
    initial = "",
    autofocus = false,
  }: Props = $props();

  const driven = $derived(query !== undefined);
  // driven by the species search: fewer hits, under its own list
  const search = createPlaceSearch({ limit: untrack(() => query) === undefined ? 6 : 3 });
  $effect(() => {
    if (query !== undefined) search.set(query);
  });

  let open = $state(false);
  let input = $state<HTMLInputElement | null>(null);
  const listId = uid("place-search");
  onMount(() => {
    if (driven) return;
    if (initial) search.set(initial);
    if (autofocus && input) {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }
  });
  const titleOf = (slug: string) => mapStore.overlays.layers.find((l) => l.slug === slug)?.label;
  const atCap = $derived(placesFromHash(selStore.sel.pl).length >= MAX_PLACES);
  const showHits = $derived((driven || open) && search.query.trim() !== "");

  function add(hit: GazHit) {
    const r = findOrAddGazPlace(placesFromHash(selStore.sel.pl), hit.id, hit.name);
    if (!r.ok) {
      notify(r.reason ?? "Couldn't add that place.");
      return;
    }
    selStore.set({ pl: hashFromPlaces(r.places), sel: `place:${r.index}` });
    mapStore.fitPlaces([{ kind: "gaz", id: hit.id }]);
    notify(`${hit.name} is in Places.`);
    if (!driven) search.clear();
    open = false;
    onAdded?.();
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === "Escape" && open) {
      open = false;
      e.stopPropagation();
    }
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="place-search"
  class:place-search--inline={inline || driven}
  onfocusout={(e) => {
    const next = e.relatedTarget as Node | null;
    if (!next || !e.currentTarget.contains(next)) open = false;
  }}
  onkeydown={onKey}
>
  {#if !driven}
    <input
      bind:this={input}
      type="search"
      class="place-search-input"
      aria-label={label}
      placeholder={label}
      autocomplete="off"
      aria-controls={showHits ? listId : undefined}
      value={search.query}
      onfocus={() => {
        open = true;
        search.warm();
      }}
      oninput={(e) => {
        open = true;
        search.set(e.currentTarget.value);
      }}
    />
  {/if}
  {#if showHits}
    <div class="place-search-drop" id={listId} data-testid="top-place-hits">
      {#if driven}<p class="place-search-head">Places</p>{/if}
      {#if search.searching && !search.hits.length}
        <p class="place-search-note" role="status">Searching places…</p>
      {:else if search.error}
        <p class="place-search-note" role="alert">Couldn't search places ({search.error}).</p>
      {:else if search.searched && !search.hits.length}
        <p class="place-search-note">No places match "{search.query.trim()}".</p>
      {/if}
      {#if search.hits.length}
        <PlaceHits
          hits={search.hits}
          {titleOf}
          {atCap}
          onAdd={add}
          label="Places found"
          wrap={driven}
        />
      {/if}
    </div>
  {/if}
</div>

<style>
  .place-search {
    position: relative;
    flex: 1;
    min-width: 0;
  }

  .place-search-input {
    width: 100%;
    height: 100%;
    min-height: 28px;
    border: none;
    background: none;
    color: var(--text-primary);
    font: inherit;
    font-size: var(--text-sm);
    outline: none;
  }

  .place-search-drop {
    position: absolute;
    top: calc(100% + var(--space-2));
    left: calc(var(--space-6) * -1);
    width: min(420px, 92vw);
    max-height: min(420px, 70vh);
    overflow: auto;
    z-index: 30;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-2);
    border: 1px solid var(--overlay-border, var(--border-control));
    border-radius: var(--radius-card);
    background: var(--overlay-bg, var(--surface-raised));
    box-shadow: var(--overlay-shadow, var(--elev-3));
  }

  /* the phone's search dialog: the field's icon stays by the input, the hits run below (as the species picker's do) */
  :global(.search-field-phone:has(> .search-field-phone-control > .place-search--inline)) {
    align-items: flex-start;
  }

  .place-search--inline .place-search-drop {
    position: static;
    width: auto;
    max-height: none;
    margin-top: var(--space-2);
    border: none;
    box-shadow: none;
    padding: 0;
    background: none;
  }

  .place-search-head {
    margin: 0;
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--text-secondary);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  .place-search-note {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--text-secondary);
  }
</style>

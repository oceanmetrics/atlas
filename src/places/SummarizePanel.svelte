<script lang="ts">
  // The Summarize tool (the rail's old "Places" and "Table" entries, one panel): a sentence that says what it
  // does, then two views of the same job -- Places (the list to compute over: pick from the gazetteer, draw,
  // upload, coordinates; `Places.svelte`, unchanged) and Table (the current item summarised over those places,
  // `PlaceSummaryTable.svelte`). The view is chrome, like the rail tool (`ui=` token, v5); the places
  // themselves stay `#pl=` in the URL. Tabs, not a pill: both views show the same selection a different way
  // (control grammar, `Tabs.svelte`).
  //
  // 0.18.0: the same panel on every instance and lens. An instance with the Report tool hands in its own Places
  // flow (`placesView`: `ReportPlaces.svelte`, with Program Areas, pick mode and each place's results), and the
  // Scores lens its own table (`table`: species, the ranked Program Areas and composition); without them the
  // views are `Places.svelte` and the Collections lens' summary.
  import type { Component, Snippet } from "svelte";
  import Tabs from "../lib/ui/Tabs.svelte";
  import type { Sel } from "../lib/state/types";
  import type { SelStore } from "../lib/state/sel.svelte";
  import type { MapHandle } from "../lib/map/map";
  import type { SummarizeView } from "../lib/state/legacy";
  import type { PlacesMapStore } from "./placesMap.svelte";
  import type { PlaceSummaries } from "./summary.svelte";
  import { placesFromHash } from "./model";
  import { summarizeOptions, summarizeSentence, tableNote } from "./summarize";
  import Places from "./Places.svelte";

  interface Props {
    sel: Sel;
    selStore: SelStore;
    mapHandle: MapHandle | undefined;
    mapStore: PlacesMapStore;
    summaries?: PlaceSummaries;
    view: SummarizeView;
    onview: (view: SummarizeView) => void;
    /** `PlaceSummaryTable.svelte`, loaded by the shell when the Table view is open (null until then). */
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    TableComp?: Component<any> | null;
    /** the instance's own Places flow (an instance with the Report tool); omitted = `Places.svelte`. */
    placesView?: Snippet;
    /** the lens' own Table view (the Scores lens); omitted = the Collections lens' summary or its note. */
    table?: Snippet;
  }
  let {
    sel,
    selStore,
    mapHandle,
    mapStore,
    summaries,
    view,
    onview,
    TableComp = null,
    placesView,
    table,
  }: Props = $props();

  const count = $derived(placesFromHash(sel.pl).length);
  // only the Collections lens summarises an item over places; the Species lens has no such table
  const summarizable = $derived(sel.lens === "collection" && !!summaries);
  const sentence = $derived(
    summarizeSentence(summarizable ? (summaries?.subject ?? null) : null, sel.lens),
  );
  const options = $derived(summarizeOptions(count));
  const note = $derived(tableNote(summarizable, count));
</script>

<div class="summarize" data-testid="summarize">
  <p class="what" data-testid="summarize-what">{sentence}</p>
  <div data-tour="summarize-tabs">
    <Tabs
      {options}
      value={view}
      ariaLabel="Summarize view"
      onchange={(v) => onview(v as SummarizeView)}
    />
  </div>
  <div class="view" role="tabpanel" aria-label={view === "table" ? "Table" : "Places"}>
    {#if view === "table"}
      {#if table}
        {@render table()}
      {:else if note}
        <p class="note" role="status" data-testid="summarize-table-note">
          {note}
          {#if summarizable && count === 0}
            <button type="button" class="link" onclick={() => onview("places")}
              >Choose places in the Places view</button
            >
          {/if}
        </p>
      {:else if TableComp && summaries}
        <TableComp {summaries} />
      {:else}
        <p class="note" role="status">Loading the table…</p>
      {/if}
    {:else if placesView}
      {@render placesView()}
    {:else}
      <Places {sel} {selStore} {mapHandle} {mapStore} {summaries} />
    {/if}
  </div>
</div>

<style>
  .summarize {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .what,
  .note {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--text-secondary);
  }
  .view {
    padding-top: var(--space-2);
  }
  .link {
    border: 0;
    background: none;
    padding: 0;
    font: inherit;
    color: var(--accent);
    text-decoration: underline;
    cursor: pointer;
  }
  .link:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
  }
</style>

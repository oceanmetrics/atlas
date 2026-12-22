<script lang="ts">
  // the one legend of the Atlas layer and the environmental layer (0.21.0: in 0.20.0 the environmental layer had its
  // own card at the top of the map). the shell hands it the lens's own legend (`atlas`, a snippet) wherever a lens
  // legend goes: the bottom corner of a wide window, the phone's Legend dialog.
  // - a wide window: one panel, a section for each layer, the layer drawn on top first (the environmental layer when its
  //   row is above the Atlas layer's); side by side names the map each is on. each heading folds its section, so a folded panel is two lines.
  // - a phone (under 900 px): small tabs, the ARIA tabs pattern (the arrows, Home and End move and choose); the tab
  //   chosen last is kept while the page is open, and the value popup's tabs are the same choice (ui.svelte.ts).
  import type { Snippet } from "svelte";
  import type { Sel } from "../lib/state/types";
  import { compareDrawn } from "../lib/datalayer/rules";
  import {
    ATLAS_LAYER,
    ENV_LAYER,
    partHeading,
    partsInOrder,
    tabLabel,
    type Part,
  } from "../lib/datalayer/together";
  import { tabsKeyTarget } from "../lib/ui/tabsKeys";
  import DataLegend from "./DataLegend.svelte";
  import type { DataLayer } from "./store.svelte";
  import { ui } from "./ui.svelte";

  let {
    store,
    sel,
    set,
    atlas = null,
  }: {
    store: DataLayer;
    sel: Sel;
    set: (patch: Partial<Sel>) => void;
    /** the lens's own legend; null while the lens has none */
    atlas?: Snippet | null;
  } = $props();

  let width = $state(typeof window === "undefined" ? 1440 : window.innerWidth);
  const side = $derived(!ui.phone && compareDrawn(sel.lcmp, width) === "side");
  const parts = $derived(partsInOrder(store.over, !!atlas));
  const tab = $derived(parts.includes(ui.tab) ? ui.tab : parts[0]);
  const shown = (p: Part) =>
    p === "atlas" ? (store.atlasName() ?? ATLAS_LAYER) : (store.name ?? ENV_LAYER);

  function key(e: KeyboardEvent, i: number) {
    const j = tabsKeyTarget(i, parts.length, e.key);
    if (j === null) return;
    e.preventDefault();
    ui.tab = parts[j];
    document.getElementById(`dl-tab-${parts[j]}`)?.focus();
  }
</script>

<svelte:window bind:innerWidth={width} />

{#snippet body(p: Part)}
  {#if p === "atlas" && atlas}
    {@render atlas()}
  {:else}
    <DataLegend {store} {sel} {set} />
  {/if}
{/snippet}

{#if ui.phone}
  {#if parts.length > 1}
    <div class="dl-tabs" role="tablist" aria-label="Layers in the legend">
      {#each parts as p, i (p)}
        <button
          type="button"
          role="tab"
          id={`dl-tab-${p}`}
          class="dl-tab"
          aria-selected={tab === p}
          aria-controls={`dl-part-${p}`}
          aria-label={tabLabel(p, shown(p))}
          tabindex={tab === p ? 0 : -1}
          onclick={() => (ui.tab = p)}
          onkeydown={(e) => key(e, i)}>{shown(p)}</button
        >
      {/each}
    </div>
  {/if}
  {#each parts as p (p)}
    <div
      class="dl-part"
      id={`dl-part-${p}`}
      role={parts.length > 1 ? "tabpanel" : undefined}
      aria-labelledby={parts.length > 1 ? `dl-tab-${p}` : undefined}
      hidden={tab !== p}
    >
      {@render body(p)}
    </div>
  {/each}
{:else}
  <section class="dl-panel" aria-label="Legend" data-testid="legend-panel">
    {#each parts as p (p)}
      <h2 class="dl-head">
        <button
          type="button"
          aria-expanded={!ui.folded[p]}
          aria-controls={`dl-part-${p}`}
          onclick={() => (ui.folded[p] = !ui.folded[p])}
          ><span class="dl-chev" aria-hidden="true">▾</span>{partHeading(p, side)}</button
        >
      </h2>
      <div class="dl-part" id={`dl-part-${p}`} hidden={ui.folded[p]}>
        {@render body(p)}
      </div>
    {/each}
  </section>
{/if}

<style>
  /* the corner and the card the lens legends had on their own (SpeciesLegend.svelte, CollectionLegend.svelte) */
  .dl-panel {
    position: absolute;
    right: var(--space-3);
    bottom: calc(var(--space-2) + 22px + var(--space-2));
    z-index: 5;
    max-width: calc(100% - 2 * var(--space-3));
    max-height: calc(100% - 3 * var(--space-3) - 22px);
    overflow-y: auto;
    padding: var(--space-1) var(--space-3) var(--space-2);
    border-radius: var(--radius-control);
    background: var(--surface-raised);
    color: var(--text-primary);
    box-shadow: var(--elev-2);
  }
  :global(.stage[data-panel-dock="right"]) .dl-panel {
    right: auto;
    left: var(--space-3);
  }
  :global(.stage[data-panel-maximized="true"]) .dl-panel {
    display: none;
  }
  .dl-head {
    margin: 0;
    font-size: var(--text-xs);
  }
  .dl-head + .dl-part,
  .dl-part + .dl-head {
    margin-top: var(--space-1);
  }
  .dl-part + .dl-head {
    padding-top: var(--space-1);
    border-top: 1px solid var(--divider);
  }
  .dl-head button {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    width: 100%;
    min-height: 28px;
    padding: 0;
    border: 0;
    background: none;
    color: var(--text-secondary);
    font: inherit;
    font-weight: 600;
    letter-spacing: 0.02em;
    text-transform: uppercase;
    text-align: left;
    cursor: pointer;
  }
  .dl-head button[aria-expanded="false"] .dl-chev {
    transform: rotate(-90deg);
  }
  .dl-chev {
    display: inline-block;
    width: 1em;
    transition: transform 0.15s;
  }
  .dl-head button:focus-visible,
  .dl-tab:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
  }
  /* a lens legend inside a part: its own card's corner and chrome dropped (as LegendChip.svelte does in its dialog) */
  .dl-part {
    position: relative;
  }
  .dl-part :global(.species-legend),
  .dl-part :global(.scores-legend),
  .dl-part :global(.collection-legend) {
    position: static;
    padding: 0;
    background: none;
    box-shadow: none;
  }
  .dl-tabs {
    display: flex;
    gap: var(--space-1);
    margin-bottom: var(--space-2);
    border-bottom: 1px solid var(--divider);
  }
  .dl-tab {
    margin-bottom: -1px;
    flex: 0 1 auto;
    min-width: 0;
    max-width: 60%;
    min-height: var(--size-touch, 44px);
    padding: 0 var(--space-3);
    overflow: hidden;
    border: 0;
    border-bottom: 3px solid transparent;
    background: none;
    color: var(--text-secondary);
    font: inherit;
    font-size: var(--text-sm);
    text-overflow: ellipsis;
    white-space: nowrap;
    cursor: pointer;
  }
  .dl-tab[aria-selected="true"] {
    border-bottom-color: var(--border-accent);
    color: var(--text-primary);
    font-weight: 600;
  }
  @media (forced-colors: active) {
    .dl-tab[aria-selected="true"] {
      border-bottom-color: Highlight;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .dl-chev {
      transition: none;
    }
  }
</style>

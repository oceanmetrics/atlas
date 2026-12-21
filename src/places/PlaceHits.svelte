<script lang="ts">
  // The hits of a place search (`placeSearch.svelte.ts`): one row per place, its collection by title, the other
  // collections it is in under a disclosure, and Add. Shared by the Places panel and the top bar's search; the words are
  // `hitWords.ts`.
  import type { GazHit } from "../lib/gazetteer/resolve";
  import { hitWords } from "@oceanmetrics/places-ui";

  interface Props {
    hits: GazHit[];
    /** a collection's title from the gazetteer manifest (`undefined` while it is not read) */
    titleOf: (slug: string) => string | undefined;
    /** the list is full: Add is off */
    atCap?: boolean;
    onAdd: (hit: GazHit) => void;
    label?: string;
    /** a narrow list (the species search's dropdown): names and words wrap rather than being cut */
    wrap?: boolean;
  }

  let {
    hits,
    titleOf,
    atCap = false,
    onAdd,
    label = "Places found",
    wrap = false,
  }: Props = $props();
</script>

<ul class="hit-list" class:hit-list--wrap={wrap} aria-label={label}>
  {#each hits as hit (hit.id)}
    {@const words = hitWords(hit, titleOf)}
    <li class="hit-row">
      <span class="hit-text">
        <span class="hit-name">{hit.name}</span>
        <span class="hit-meta">{words.meta}</span>
        {#if words.also}
          <details class="hit-also">
            <summary>{words.also}</summary>
            <span>{words.alsoTitles.join("; ")}</span>
          </details>
        {/if}
      </span>
      <button
        type="button"
        class="hit-add"
        aria-label={`Add ${hit.name} to Places`}
        disabled={atCap}
        onclick={() => onAdd(hit)}
      >
        Add
      </button>
    </li>
  {/each}
</ul>

<style>
  .hit-list {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .hit-list--wrap .hit-name,
  .hit-list--wrap .hit-meta {
    white-space: normal;
  }

  .hit-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    padding: var(--space-1) var(--space-2);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
  }

  .hit-text {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .hit-name {
    font-size: var(--text-sm);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hit-meta,
  .hit-also {
    font-size: var(--text-xs);
    color: var(--text-secondary);
  }

  .hit-meta {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hit-also summary {
    cursor: pointer;
  }

  .hit-add {
    flex: none;
    min-height: 28px;
    padding: 0 var(--space-3);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: none;
    color: var(--text-primary);
    font: inherit;
    font-size: var(--text-sm);
    cursor: pointer;
  }

  .hit-add:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  @media (pointer: coarse) {
    .hit-add {
      min-height: 44px;
    }
  }
</style>

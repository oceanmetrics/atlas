<script lang="ts">
  // What stands around a model's numbers (stac-sdm 1.1), for an Item or collection that carries any:
  //
  //   Expert review    `sdm:reviews`: the mean rating of the reviews of THIS version as stars, with how many it
  //                    is of, then each review: its stars, who (linked to the reviewer's identifier, never a
  //                    contact detail), the affiliation, the day and the comment. A review of another version
  //                    is marked "review of version X" and is not in the mean.
  //   Limiting areas   `sdm:areas`: one row per area with its roles as chips (Background, Mask), a title, how it
  //                    was made, its citation, a link to the geometry and, for a gazetteer, its ids as text.
  //                    An area whose asset the app can draw (a PMTiles archive) offers "Show on map"; a mask
  //                    says in plain words that no value outside it is not a low value.
  //
  // Each block is absent when its field is absent or holds nothing usable. A lazy chunk, like the diagnostics
  // panel beside it (`CollectionLens.svelte` imports it only when `hasModelContext`); every rule is in
  // `lib/sdm/reviews.ts` and `lib/sdm/areas.ts`, and which areas are on the map is the lens' (`lim=`).
  import type { StacCollection, StacItem } from "../../../lib/catalog/types";
  import { MASK_NOTE, areasOf, gazetteerIdsText, linkParts } from "../../../lib/sdm/areas";
  import { ratingText, reviewsOf, summaryNote, summaryText } from "../../../lib/sdm/reviews";
  import Stars from "./Stars.svelte";

  interface Props {
    item: StacItem | null;
    collection: StacCollection | null;
    /** the asset keys of the areas whose outline is on the map (`lim=`). */
    areasShown?: readonly string[];
    /** switch one area's outline on or off; without it no row offers "Show on map". */
    onToggleArea?: (key: string, on: boolean) => void;
  }
  let { item, collection, areasShown = [], onToggleArea }: Props = $props();

  const reviews = $derived(reviewsOf(item, collection));
  const areas = $derived(areasOf(item, collection));
</script>

{#if reviews}
  {@const s = reviews.summary}
  <section class="ctx" data-testid="sdm-reviews" aria-label="Expert review">
    <h4 class="head">Expert review</h4>
    <p class="summary" data-testid="sdm-reviews-summary">
      <!-- the text beside the stars says the same thing, so a screen reader hears it once -->
      {#if s.mean !== null}<Stars value={s.mean} size={18} />{/if}
      <b>{summaryText(s)}</b>
    </p>
    {#if summaryNote(s)}<p class="note" data-testid="sdm-reviews-note">{summaryNote(s)}</p>{/if}
    <ul class="list">
      {#each reviews.list as r, i (i)}
        <li class="row" class:other={!r.current} data-testid="sdm-review">
          <p class="row-head">
            {#if r.rating !== null}
              <Stars value={r.rating} label={`Rated ${ratingText(r.rating)}`} />
            {:else}
              <span class="sub">{ratingText(r.rating)}</span>
            {/if}
            {#if !r.current}
              <span class="chip" data-testid="sdm-review-version"
                >review of version {r.version}</span
              >
            {/if}
          </p>
          <p class="who">
            {#if r.url}
              <a href={r.url} target="_blank" rel="noopener noreferrer">{r.name}</a>
            {:else}
              <b>{r.name}</b>
            {/if}{#if r.affiliation}<span class="sub">, {r.affiliation}</span>{/if}
            <span class="sub">· <time datetime={r.date}>{r.dateLabel}</time></span>
          </p>
          {#if r.comment}<p class="comment">{r.comment}</p>{/if}
        </li>
      {/each}
    </ul>
  </section>
{/if}

{#if areas.length > 0}
  <section class="ctx" data-testid="sdm-areas" aria-label="Limiting areas">
    <h4 class="head">Limiting areas</h4>
    <p class="note">
      The areas that limited the model: where it was fitted, where its output is kept.
    </p>
    <ul class="list">
      {#each areas as a, i (i)}
        <li class="row" data-testid="sdm-area">
          <p class="row-head">
            <b>{a.title}</b>
            {#each a.roles as role (role.role)}
              <span class="chip" title={role.meaning} data-testid="sdm-area-role">{role.label}</span
              >
            {/each}
          </p>
          {#if a.description}<p class="note">{a.description}</p>{/if}
          {#if a.mask}<p class="mask-note" data-testid="sdm-area-mask-note">{MASK_NOTE}</p>{/if}
          {#if a.gazetteer}
            {@const g = a.gazetteer}
            <p class="note" data-testid="sdm-area-gazetteer">
              {#if g.name}
                Gazetteer:
                {#if g.url}
                  <a href={g.url} target="_blank" rel="noopener noreferrer">{g.name}</a>
                {:else}
                  {g.name}
                {/if}
              {/if}
              {#if g.ids.length > 0}
                <span class="ids">{g.name ? "· " : ""}{gazetteerIdsText(g)}</span>
              {/if}
            </p>
          {/if}
          {#if a.citation}
            <p class="note cite">
              {#each linkParts(a.citation) as part, j (j)}{#if part.url}<a
                    href={part.url}
                    target="_blank"
                    rel="noopener noreferrer">{part.text}</a
                  >{:else}{part.text}{/if}{/each}
            </p>
          {/if}
          {#if (a.overlay && onToggleArea) || a.source}
            <p class="actions">
              {#if a.overlay && onToggleArea}
                {@const key = a.overlay.key}
                <label class="toggle" data-testid="sdm-area-toggle" data-area-key={key}>
                  <input
                    type="checkbox"
                    checked={areasShown.includes(key)}
                    onchange={(e) => onToggleArea(key, e.currentTarget.checked)}
                  />
                  <span class="swatch" aria-hidden="true"></span>
                  Show on map
                </label>
              {/if}
              {#if a.source}
                <a href={a.source.url} target="_blank" rel="noopener noreferrer">{a.source.label}</a
                >
              {/if}
            </p>
          {/if}
        </li>
      {/each}
    </ul>
  </section>
{/if}

<style>
  .ctx {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding-top: var(--space-2);
    border-top: 1px solid var(--divider);
  }
  .head {
    margin: 0;
    font-size: var(--text-md);
  }
  p {
    margin: 0;
  }
  .summary {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    font-size: var(--text-sm);
  }
  .note,
  .sub {
    font-size: var(--text-xs);
    font-weight: 400;
    color: var(--text-secondary);
  }
  .list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
  }
  .row {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: var(--space-1) 0;
    border-bottom: 1px solid var(--divider);
    font-size: var(--text-sm);
  }
  .row:last-child {
    border-bottom: 0;
  }
  .row-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-2);
  }
  .chip {
    padding: 0 var(--space-1);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-pill);
    font-size: var(--text-xs);
    color: var(--text-secondary);
    white-space: nowrap;
  }
  .who {
    overflow-wrap: anywhere;
  }
  .comment {
    white-space: pre-line;
    overflow-wrap: anywhere;
  }
  /* a review of another version is still read, but it is not what the mean above is of */
  .other .comment {
    color: var(--text-secondary);
  }
  a {
    color: var(--text-link);
  }
  .mask-note {
    padding-left: var(--space-2);
    border-left: 2px solid var(--border-accent);
    font-size: var(--text-xs);
  }
  .ids {
    overflow-wrap: anywhere;
  }
  .cite {
    overflow-wrap: anywhere;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-3);
    font-size: var(--text-xs);
  }
  .toggle {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    min-height: 28px;
    font-size: var(--text-sm);
    cursor: pointer;
  }
  .toggle input {
    width: 18px;
    height: 18px;
    min-width: 18px;
    margin: 0;
    accent-color: var(--border-control);
    cursor: pointer;
  }
  /* the outline as the map draws it: a dashed line */
  .swatch {
    width: 18px;
    height: 0;
    border-top: 2px dashed var(--text-primary);
  }
</style>

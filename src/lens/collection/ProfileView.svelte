<script lang="ts">
  // One profile of the clicked place (`lib/catalog/profile.ts`), in the layout its hint asks for: the flower
  // (the same component and the same inputs `atlas:flower` always drew), a line, or bars. A layout this build
  // does not know arrives here as bars, with a note naming what was asked. Nothing here knows a collection.
  import Flower from "../../lib/ui/Flower.svelte";
  import ProfileChart from "../../lib/ui/ProfileChart.svelte";
  import {
    FLOWER_SCALE_TOP,
    flowerInputsOf,
    flowerRescaleTop,
    profileDomain,
    profileSummary,
    type ProfileView,
  } from "../../lib/catalog/profile";
  import { unitLabel } from "../../lib/raster/pointRead";
  import { formatCollectionValue } from "./mapInputs";

  interface Props {
    view: ProfileView;
    /** where the click is, as text ("42.375, -68.625" or "Cell 1203"). */
    place: string;
    /** the declared [min, max] of the values, when the Item or its collection states one. */
    range?: readonly [number, number] | null;
    /** the flower's reference ring for the `atlas:flower` alias (the top of the Item's own display range);
     * null = the flower's own fallback. */
    flowerMax?: number | null;
    /** the unit of the values (`sdm:value_unit`); "" for none. */
    unit?: string;
  }

  let { view, place, range = null, flowerMax = null, unit = "" }: Props = $props();

  // an `atlas:profile` flower over a declared range other than 0-100 is drawn as percent of the range's top
  const rescaleTop = $derived(flowerRescaleTop(view.spec, range));
  const flower = $derived(view.spec.layout === "flower" ? flowerInputsOf(view, rescaleTop) : null);
  const ringMax = $derived(
    rescaleTop !== null
      ? FLOWER_SCALE_TOP
      : (flowerMax ?? (view.spec.alias ? null : (range?.[1] ?? null))),
  );
  const subject = $derived([view.subject, place].filter(Boolean).join(" · "));
  const summary = $derived(profileSummary(view, formatCollectionValue));
</script>

{#if flower}
  {#if !view.loading}
    <!-- one petal per sibling Item, the centre the composite's own value (else the mean of the petals) -->
    <div class="flower-wrap" data-testid="collection-flower">
      <Flower
        title={[flower.compositeLabel, view.subject, place].filter(Boolean).join(" · ")}
        components={flower.components}
        center={flower.center}
        maxScore={ringMax}
        size={320}
        scoreHeader={rescaleTop !== null ? `% of ${formatCollectionValue(rescaleTop)}` : "Score"}
      />
      {#if rescaleTop !== null}
        <p class="note" data-testid="profile-rescaled">
          Shown as percent of {formatCollectionValue(rescaleTop)}{unitLabel(unit)
            ? ` ${unitLabel(unit)}`
            : ""}, the top of the declared range.
        </p>
      {/if}
    </div>
  {/if}
{:else}
  <ProfileChart
    layout={view.spec.layout === "line" ? "line" : "bars"}
    title={view.title}
    {subject}
    points={view.points}
    domain={profileDomain(view, range)}
    reference={view.composite && !view.composite.derived ? view.composite : null}
    format={formatCollectionValue}
    unit={unitLabel(unit)}
    {summary}
    loading={view.loading}
  />
  {#if view.spec.unknownLayout}
    <p class="note" data-testid="profile-fallback">
      This collection asks for a "{view.spec.unknownLayout}" view, which this version of the atlas
      does not draw; the values are shown as bars.
    </p>
  {/if}
{/if}

<style>
  .flower-wrap {
    margin: var(--space-2) 0;
  }
  .note {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--text-secondary);
  }
</style>

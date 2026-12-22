<script lang="ts">
  // the environmental layer's part of the one legend (0.21.0; its own card at the top of the map in 0.20.0):
  // `<om-ramp>` with its palette chooser, the line of the period and level, what was sliced, and Retry or Slice anyway.
  import { atLabel, legendLine, stepKind } from "@oceanmetrics/map/layers";
  import type { Sel } from "../lib/state/types";
  import { slicedLine } from "../lib/datalayer/rules";
  import type { DataLayer } from "./store.svelte";

  let { store, sel, set }: { store: DataLayer; sel: Sel; set: (patch: Partial<Sel>) => void } =
    $props();

  const legend = $derived(store.legend);
  const tiles = $derived(!!sel.layer?.startsWith("cmems:"));
  const kind = $derived(tiles ? (store.tilesInfo?.grain ?? "month") : stepKind(store.grid?.step));
  // a view held for its stride (rules.ts `viewHeld`) has no cells: the line says so, not the slot's "no cells"
  const held = $derived(!tiles && store.sliced?.kind === "held");
  const line = $derived(
    !legend
      ? ""
      : (legend.line ??
          legendLine(
            held ? { ...legend, ramp: null, problem: "not drawn at this zoom" } : legend,
            atLabel(sel.lt ?? null, store.progress?.step ?? null, kind),
            !!store.progress?.stage,
          )),
  );
  const scale = $derived(legend?.ramp && !legend.problem ? legend.ramp : null);
  $effect(() => {
    if (scale) import("@oceanmetrics/map/ramp/define").catch(() => {});
  });
  const drawnPal = $derived(
    legend?.palette && legend.palette !== legend.defaultPalette ? legend.palette : "",
  );
  const choosePal = (e: Event) =>
    set({ lpal: (e as CustomEvent<{ palette: string }>).detail.palette || undefined });
</script>

<div class="dl-legend" data-testid="data-layer-legend">
  {#if !legend}
    <p class="dl-line">Loading the layer…</p>
  {:else}
    {#if scale}
      <om-ramp
        class="dl-scale"
        quiet
        choose={legend.defaultPalette ? "" : undefined}
        colors={scale.colors.join(",")}
        min={scale.min}
        max={scale.max}
        units={legend.units ?? ""}
        palette={drawnPal}
        default-palette={legend.defaultPalette ?? ""}
        palettes={legend.palettes?.join(",") ?? ""}
        onpalettechange={choosePal}
      ></om-ramp>
    {/if}
    <p class="dl-line" aria-live="polite">{line}</p>
    {#if store.sliced && !tiles}<p class="dl-line" data-testid="data-layer-sliced">
        {slicedLine(store.sliced)}
      </p>{/if}
    {#if held}
      <button
        type="button"
        class="dl-retry"
        data-testid="data-layer-slice-anyway"
        onclick={() => store.sliceAnyway()}>Slice anyway</button
      >
    {:else if legend.problem}
      <button type="button" class="dl-retry" onclick={() => store.retry()}>Retry</button>
    {/if}
  {/if}
</div>

<style>
  .dl-legend {
    width: var(--legend-width, 320px);
    max-width: 100%;
  }
  .dl-scale {
    display: block;
    width: 100%;
    font-size: var(--text-xs);
  }
  .dl-line {
    margin: var(--space-1) 0 0;
    font-size: var(--text-xs);
    color: var(--text-secondary);
    overflow-wrap: anywhere;
  }
  .dl-retry {
    margin-top: var(--space-1);
    min-height: 28px;
    padding: 0 var(--space-2);
    font: inherit;
    font-size: var(--text-xs);
    color: var(--text-primary);
    background: var(--surface-raised);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    cursor: pointer;
  }
  .dl-retry:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
  }
</style>

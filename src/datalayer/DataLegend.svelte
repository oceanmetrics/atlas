<script lang="ts">
  // the environmental layer's part of the one legend (0.21.0; its own card at the top of the map in 0.20.0):
  // `<om-ramp>` with its own chooser (0.23.0, map 0.10.0: the palettes, Reversed and the colour scale, the same control as on
  // the places pages and the Dashboards Map; a tap opens it on a phone), the line of the colour scale held, the line of the
  // period and level, what was sliced, and Retry or Slice anyway. the colour scale's state is the store's (scale.ts).
  import { atLabel, legendLine, stepKind } from "@oceanmetrics/map/layers";
  import type { Sel } from "../lib/state/types";
  import { slicedLine } from "../lib/datalayer/rules";
  import { scaleOf } from "../lib/datalayer/scale";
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
  // the colour scale (0.23.0): what the chooser shows, a choice into `lscale=` (on tiles only a custom pair stays)
  const sv = $derived(store.scaleView);
  const chooseScale = (e: Event) =>
    set({ lscale: scaleOf(sel.layer, (e as CustomEvent<{ scale: string | null }>).detail.scale) });
  // a link's `lscale=` read with the package's rule: anything else written back as it reads (or dropped)
  $effect(() => {
    const raw = sel.lscale,
      n = scaleOf(sel.layer, raw);
    if (raw !== undefined && raw !== n) set({ lscale: n });
  });
</script>

<div class="dl-legend" data-testid="data-layer-legend">
  {#if !legend}
    <p class="dl-line">Loading the layer…</p>
  {:else}
    {#if scale}
      <om-ramp
        class="dl-scale"
        quiet
        choose={legend.choosable || legend.defaultPalette ? "" : undefined}
        colors={scale.colors.join(",")}
        min={scale.min}
        max={scale.max}
        units={legend.units ?? ""}
        palette={drawnPal}
        default-palette={legend.defaultPalette ?? ""}
        palettes={legend.palettes?.join(",") ?? ""}
        scale-modes={sv ? sv.modes.join(" ") : ""}
        scale={sv?.value ?? ""}
        scale-context={sv ? JSON.stringify(sv.context) : ""}
        onpalettechange={choosePal}
        onscalechange={chooseScale}
        onchooseropen={() => store.openScale()}
      ></om-ramp>
      {#if sv?.line}<p class="dl-line" aria-live="polite" data-testid="data-layer-scale">
          {sv.line}
        </p>{/if}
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

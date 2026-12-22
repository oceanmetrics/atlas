<script lang="ts">
  // what the data layer puts on the map stage (0.20.0): its legend (a card: the title, `<om-ramp>` with its palette
  // chooser, the line of the period and level, what was sliced, a Retry), and its compare.
  // - swipe (`lcmp=swipe`): one map; the Atlas's own Data group left of a divider, the data layer right of it, each cut
  //   to its side by a pair of custom layers that set and clear the WebGL scissor (`@oceanmetrics/map/compare`
  //   `swipeScissor`, placed again after every composed style: custom layers are not in it). the divider is dragged, or
  //   moved by the keyboard as a slider (the package's keys and words); where it rests goes into the link (`swipe=`).
  // - side by side (`lcmp=side`): a second map, made only while it is on and removed when it goes off, its camera kept in
  //   step with the Atlas's (`syncMaps`): the Atlas's layers on the left, the data layer on the right, each with its own
  //   legend. only in a window at least 900 px wide (rules.ts `compareDrawn`: narrower, the swipe). its cost, the second
  //   WebGL context and its first paint, is logged (`[atlas] side by side`).
  import { untrack } from "svelte";
  import {
    clampSwipe,
    keySwipe,
    swipeAt,
    swipeLabel,
    swipeScissor,
    swipeValueText,
    swipePercent,
    syncMaps,
  } from "@oceanmetrics/map/compare";
  import { atLabel, legendLine, stepKind } from "@oceanmetrics/map/layers";
  import { createMap, type MapHandle } from "../lib/map/map";
  import { composeStyle, dataGroupIdsOf, type ComposeStyleInput } from "../lib/map/style";
  import type { Projection, ResolvedTheme, StyleSpecification } from "../lib/map/types";
  import type { Sel } from "../lib/state/types";
  import { compareDrawn, slicedLine, swipeIn, swipeRange } from "../lib/datalayer/rules";
  import type { Pad } from "../lib/datalayer/split";
  import type { DataLayer } from "./store.svelte";

  let {
    store,
    sel,
    set,
    mapHandle,
    mainStyle,
    styleInput,
    sidePadding,
    theme,
    projection,
  }: {
    store: DataLayer;
    sel: Sel;
    set: (patch: Partial<Sel>) => void;
    mapHandle: MapHandle | null;
    /** the style of the Atlas's map, as composed (its Data group is the swipe's left side) */
    mainStyle: () => StyleSpecification;
    /** what the Atlas's map is composed from (the side-by-side map's style is made from it) */
    styleInput: () => ComposeStyleInput;
    /** the side-by-side map's padding: the chrome on its side of the split (`split.ts`) */
    sidePadding: () => Pad | null;
    theme: ResolvedTheme;
    projection: Projection;
  } = $props();

  let width = $state(typeof window === "undefined" ? 1440 : window.innerWidth);
  const mode = $derived(store.fragment || store.slot ? compareDrawn(sel.lcmp, width) : "");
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
  const atlasName = "the Atlas's layers";
  const dataName = $derived(legend?.title ?? "the data layer");

  // ---- swipe ----
  // the divider rests in the open part of the map (not under the panel); with no `swipe=`, in its middle
  let mapWidth = $state(0);
  const range = $derived.by(() => {
    void width;
    void mapWidth;
    const pad = mapHandle?.padding() ?? { left: 0, right: 0 };
    return swipeRange(pad, mapHandle?.map.getContainer().clientWidth ?? width);
  });
  // the link's place, held in the range; a drag or a key sets it until the link changes
  let fraction = $derived(swipeIn(sel.swipe, range));
  $effect(() => {
    const h = mapHandle;
    if (mode !== "swipe" || !h) return;
    const m = h.map;
    const scissor = swipeScissor(
      "swipe",
      untrack(() => fraction),
    );
    const place = () => {
      try {
        scissor.place(m as never, { left: dataGroupIdsOf(mainStyle()), right: store.layerIds });
        m.triggerRepaint();
      } catch {
        // the style is between two loads: the next applied style places it
      }
    };
    place();
    const off = h.onStyleApplied(place);
    const stopFraction = $effect.root(() => {
      $effect(() => scissor.set(fraction, m as never));
    });
    return () => {
      stopFraction();
      off();
      scissor.remove(m as never);
      m.triggerRepaint();
    };
  });
  // the layer ids changed (a new slot): place the scissor again through a style apply, which the hook hears
  let stage = $state<HTMLElement | null>(null);
  let dragging = false;
  const commit = (f: number) => {
    const r = Math.round(clampSwipe(f) * 100) / 100;
    set({ swipe: r === 0.5 ? undefined : r });
  };
  function down(e: PointerEvent) {
    dragging = true;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    e.preventDefault();
  }
  function move(e: PointerEvent) {
    if (!dragging || !stage) return;
    fraction = swipeIn(swipeAt(e.clientX, stage.getBoundingClientRect()), range);
  }
  function up() {
    if (!dragging) return;
    dragging = false;
    commit(fraction);
  }
  function key(e: KeyboardEvent) {
    const k = keySwipe(e.key, e.shiftKey, fraction);
    if (k === null) return;
    e.preventDefault();
    // Home and End go to the open part's edges, not the canvas's
    const next = e.key === "Home" ? range[0] : e.key === "End" ? range[1] : swipeIn(k, range);
    fraction = next;
    commit(next);
  }

  // ---- side by side ----
  /** the side map's style: the Atlas's basemap, outlines and places with the data layer, without the Atlas's Data group */
  function sideStyle(): StyleSpecification {
    const style = composeStyle({ ...styleInput(), highlight: null, dataLayer: store.fragment });
    const drop = new Set(dataGroupIdsOf(style));
    return { ...style, layers: style.layers.filter((l) => !drop.has(l.id)) };
  }
  let sideEl = $state<HTMLElement | null>(null);
  let side = $state.raw<MapHandle | null>(null);
  $effect(() => {
    const el = sideEl,
      main = mapHandle;
    if (mode !== "side" || !el || !main) return;
    const t0 = performance.now();
    const h = untrack(() =>
      createMap(el, {
        theme,
        projection,
        camera: main.camera(),
        padding: sidePadding() ?? undefined,
      }),
    );
    const contexts = document.querySelectorAll("canvas.maplibregl-canvas").length;
    h.map.once("idle", () =>
      console.info(
        `[atlas] side by side: second map made, first paint in ${Math.round(performance.now() - t0)} ms (${contexts} WebGL contexts on the page)`,
      ),
    );
    store.recorder.attach(h.map as never);
    const stop = syncMaps(main.map as never, h.map as never);
    side = h;
    return () => {
      stop();
      store.recorder.detach(h.map as never);
      side = null;
      h.destroy();
    };
  });
  $effect(() => {
    if (side) side.applyStyle(sideStyle());
  });
  $effect(() => {
    const p = sidePadding();
    if (side && p) side.setPadding(p);
  });
</script>

<svelte:window bind:innerWidth={width} />

{#if mode === "side"}
  <div
    class="side-map"
    bind:this={sideEl}
    role="img"
    aria-label="Map of the data layer, beside the Atlas's map"
  ></div>
  <div class="side-label side-label--left" aria-hidden="true">Atlas layers</div>
  <div class="side-label side-label--right" aria-hidden="true">Data layer</div>
{/if}

{#if mode === "swipe" && mapHandle}
  <div class="swipe" bind:this={stage} bind:clientWidth={mapWidth}>
    <div class="swipe-line" style={`left: ${fraction * 100}%`}>
      <button
        type="button"
        class="swipe-knob"
        role="slider"
        aria-label={swipeLabel(atlasName, dataName)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={swipePercent(fraction)}
        aria-valuetext={swipeValueText(fraction, atlasName)}
        aria-orientation="horizontal"
        data-testid="data-layer-swipe"
        onpointerdown={down}
        onpointermove={move}
        onpointerup={up}
        onpointercancel={up}
        onkeydown={key}
      >
        <span aria-hidden="true">‹ ›</span>
      </button>
      <span class="knob-label knob-label--left" aria-hidden="true">Atlas layers</span>
      <span class="knob-label knob-label--right" aria-hidden="true">Data layer</span>
    </div>
  </div>
{/if}

{#if legend}
  <div
    class="dl-legend"
    class:dl-legend--side={mode === "side"}
    role="group"
    aria-label="Data layer legend"
    data-testid="data-layer-legend"
  >
    <p class="dl-title">Data layer</p>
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
  </div>
{/if}

<style>
  .side-map {
    position: absolute;
    top: 0;
    bottom: 0;
    left: var(--split, 50%);
    right: 0;
    border-left: 2px solid var(--divider);
    background: var(--surface-map);
  }
  .swipe {
    position: absolute;
    inset: 0;
    pointer-events: none;
    z-index: 3;
  }
  .swipe-line {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 2px;
    margin-left: -1px;
    background: var(--text-primary);
    box-shadow: 0 0 0 1px var(--surface-map);
  }
  .swipe-knob {
    pointer-events: auto;
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: 36px;
    height: 36px;
    border-radius: 50%;
    border: 2px solid var(--text-primary);
    background: var(--surface-raised);
    color: var(--text-primary);
    font: inherit;
    font-size: var(--text-sm);
    cursor: ew-resize;
    touch-action: none;
  }
  .swipe-knob:focus-visible {
    outline: 3px solid var(--focus-ring);
    outline-offset: 2px;
  }
  /* the two sides named beside the knob, so they move with it and no corner chrome hides them */
  .knob-label {
    position: absolute;
    top: 50%;
    transform: translateY(-50%);
    padding: 2px var(--space-2);
    white-space: nowrap;
    font-size: var(--text-xs);
    color: var(--text-primary);
    background: var(--surface-raised);
    border-radius: var(--radius-control);
  }
  .knob-label--left {
    right: 26px;
  }
  .knob-label--right {
    left: 26px;
  }
  .side-label {
    position: absolute;
    top: var(--space-2);
    z-index: 3;
    padding: 2px var(--space-2);
    font-size: var(--text-xs);
    color: var(--text-primary);
    background: var(--surface-raised);
    border-radius: var(--radius-control);
    pointer-events: none;
  }
  /* each side named beside the split, in its own map */
  .side-label--left {
    right: calc(100% - var(--split, 50%) + var(--space-2));
  }
  .side-label--right {
    left: calc(var(--split, 50%) + var(--space-2));
  }
  /* top right of the map, clear of the panel (docked left by default) and of the Atlas's own legend (bottom right);
     with the panel docked right, beside the rail on the left */
  .dl-legend {
    position: absolute;
    top: var(--space-3);
    right: var(--space-3);
    z-index: 4;
    width: min(280px, calc(100% - 2 * var(--space-3)));
    padding: var(--space-2);
    color: var(--text-primary);
    background: var(--surface-raised);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    box-shadow: 0 2px 8px rgb(0 0 0 / 0.2);
  }
  :global(.stage[data-panel-dock="right"]) .dl-legend {
    right: auto;
    left: calc(var(--rail-offset, 0px) + var(--space-2));
  }
  .dl-legend--side {
    top: auto;
    bottom: calc(var(--credit-clear, 38px) + var(--space-2));
  }
  .dl-title {
    margin: 0 0 var(--space-1);
    font-size: var(--text-sm);
    font-weight: 600;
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
  @media (max-width: 600px) {
    /* a phone's sheet covers the lower half of the map: the knob and its labels sit higher */
    .swipe-knob,
    .knob-label {
      top: 30%;
    }
    .dl-line {
      display: -webkit-box;
      -webkit-line-clamp: 2;
      line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
    .dl-legend {
      left: var(--space-2);
      right: auto;
      top: var(--space-2);
      width: min(240px, calc(100% - 2 * var(--space-2)));
    }
  }
</style>

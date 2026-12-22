<script lang="ts">
  // what the environmental layer (the data layer, 0.20.0) puts on the map stage: its compare, and since 0.21.0 its value
  // in the click popup (valuePopup.ts). its legend is a part of the one legend since 0.21.0 (LegendPanel.svelte).
  // - swipe (`lcmp=swipe`): one map; the Atlas layer (the Data group) left of a divider, the environmental layer right of it, each cut
  //   to its side by a pair of custom layers that set and clear the WebGL scissor (`@oceanmetrics/map/compare`
  //   `swipeScissor`, placed again after every composed style: custom layers are not in it). the divider is dragged, or
  //   moved by the keyboard as a slider (the package's keys and words); where it rests goes into the link (`swipe=`).
  // - side by side (`lcmp=side`): a second map, made only while it is on and removed when it goes off, its camera kept in
  //   step with the Atlas's (`syncMaps`): the Atlas layer on the left, the environmental layer on the right, one legend
  //   naming the map of each. only in a window at least 900 px wide (rules.ts `compareDrawn`: narrower, the swipe). its
  //   cost, the second WebGL context and its first paint, is logged (`[atlas] side by side`). its clicks are the
  //   Atlas map's, at the same place, so the popup holds both values whichever side is clicked.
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
  import { createMap, type MapHandle } from "../lib/map/map";
  import { composeStyle, dataGroupIdsOf, type ComposeStyleInput } from "../lib/map/style";
  import type { Projection, ResolvedTheme, StyleSpecification } from "../lib/map/types";
  import type { Sel } from "../lib/state/types";
  import { compareDrawn, swipeIn, swipeRange } from "../lib/datalayer/rules";
  import type { Pad } from "../lib/datalayer/split";
  import { ATLAS_LAYER, ENV_LAYER } from "../lib/datalayer/together";
  import type { DataLayer } from "./store.svelte";
  import { installValuePopup } from "./valuePopup";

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
  const atlasName = "the Atlas layer";
  const dataName = $derived(store.name ?? store.legend?.title ?? "the environmental layer");

  // ---- the value at a click: a section of the click's popup ----
  $effect(() => {
    const h = mapHandle;
    if (h) return installValuePopup(h.map, store);
  });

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
    // a click on the second map is the Atlas map's at the same place: its lens and the value popup hear it there
    h.map.on("click", (e) =>
      main.map.fire("click", {
        lngLat: e.lngLat,
        point: main.map.project(e.lngLat),
        originalEvent: e.originalEvent,
        preventDefault() {},
      }),
    );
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
    aria-label="Map of the environmental layer, beside the Atlas's map"
  ></div>
  <div class="side-label side-label--left" aria-hidden="true">{ATLAS_LAYER}</div>
  <div class="side-label side-label--right" aria-hidden="true">{ENV_LAYER}</div>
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
      <span class="knob-label knob-label--left" aria-hidden="true">{ATLAS_LAYER}</span>
      <span class="knob-label knob-label--right" aria-hidden="true">{ENV_LAYER}</span>
    </div>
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
  /* the click's popup over the swipe's knob and labels and the side labels (Ben's phone, 0.20.0: the "Data layer" pill
     covered the popup's title). the map element makes no stacking context, so its popups stack with these */
  :global(.stage .maplibregl-popup) {
    z-index: 4;
  }
  /* a popup with no room clear of the legend panel (valuePopup.ts `OVER_COVERS`, wide screens only) goes above it
     (z-index 5): that panel is not modal; the panel region, the sheet, the chip and dialogs (15 and up) stay above */
  :global(.stage .maplibregl-popup.dl-over) {
    z-index: 6;
  }
  /* the environmental layer's section of a popup (valuePopup.ts) */
  :global(.dl-pop) {
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-size: var(--text-xs);
    color: var(--text-secondary);
  }
  :global(.maplibregl-popup-content > * + .dl-pop) {
    margin-top: var(--space-2);
    padding-top: var(--space-2);
    border-top: 1px solid var(--divider);
  }
  :global(.dl-pop[hidden]) {
    display: none;
  }
  :global(.dl-pop-head) {
    font-weight: 600;
    color: var(--text-primary);
  }
  :global(.dl-pop strong) {
    font-size: var(--text-sm);
    color: var(--text-primary);
  }
  :global(.dl-pop-tabs) {
    display: flex;
    gap: var(--space-1);
    margin: 0 0 var(--space-2);
    border-bottom: 1px solid var(--divider);
  }
  :global(.dl-pop-tab) {
    min-width: 0;
    max-width: 60%;
    min-height: var(--size-touch, 44px);
    margin-bottom: -1px;
    padding: 0 var(--space-2);
    overflow: hidden;
    border: 0;
    border-bottom: 3px solid transparent;
    background: none;
    color: var(--text-secondary);
    font: inherit;
    font-size: var(--text-xs);
    text-overflow: ellipsis;
    white-space: nowrap;
    cursor: pointer;
  }
  :global(.dl-pop-tab[aria-selected="true"]) {
    border-bottom-color: var(--border-accent);
    color: var(--text-primary);
    font-weight: 700;
  }
  :global(.dl-pop-tab:focus-visible) {
    outline: 2px solid var(--focus-ring);
    outline-offset: -2px;
  }
  :global(.dl-pop-tabs + .dl-pop-atlas + .dl-pop) {
    margin-top: 0;
    padding-top: 0;
    border-top: 0;
  }
  @media (forced-colors: active) {
    :global(.dl-pop-tab[aria-selected="true"]) {
      border-bottom-color: Highlight;
    }
  }
  @media (max-width: 600px) {
    /* a phone's sheet covers the lower half of the map: the knob and its labels sit higher */
    .swipe-knob,
    .knob-label {
      top: 30%;
    }
  }
</style>

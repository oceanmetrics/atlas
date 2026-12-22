<script lang="ts">
  // the environmental layer's settings ("Data layer" in 0.20.0), unfolded under its row of the Layers panel (0.22.0;
  // until then a section of its own under the panel): a layer from another server drawn with the Atlas layer, as the
  // places site draws one under its map. the layer picker (None, the gazetteer's ERDDAP grids, Copernicus Marine's
  // products, a dataset added from a URL heading it; "Add a layer from a URL" after the list), the period (a month on a
  // monthly layer, else a day), the depth of a 3-D layer (the same picker), compare (off, a swipe, or side by side where
  // the window is wide enough), and where the data comes from: its links, its credit, its licence and that Ocean
  // Metrics does not host it. whether it shows, its opacity and its place are the row's (the stack's `data-env`). every
  // choice is written to the link (link.ts); the store (store.svelte.ts) reads it back. the menu's and the period's
  // rules are `@oceanmetrics/map/layers`' and `/cmems`', as on the places site; the pickers' are picker.ts's.
  import { untrack } from "svelte";
  import {
    controlValue,
    gridKeyParts,
    hostOf,
    LAYER_RULES,
    layerChoices,
    sourceLinks,
    stepKind,
  } from "@oceanmetrics/map/layers";
  import type { CmemsProductRead } from "@oceanmetrics/map/cmems";
  import Segmented from "../lib/ui/Segmented.svelte";
  import LayerPicker from "./LayerPicker.svelte";
  import { pickGroups } from "../lib/datalayer/picker";
  import type { Sel } from "../lib/state/types";
  import { NO_DATA_LAYER } from "../lib/datalayer/link";
  import { compareChoices, hostNote, sideBySideNote, TILES_NOTE } from "../lib/datalayer/rules";
  import { ENV_LAYER } from "../lib/datalayer/together";
  import type { DataLayer } from "./store.svelte";
  import type { UrlLayer } from "../lib/datalayer/urlLayer";
  import UrlLayerForm from "./UrlLayerForm.svelte";

  let { store, sel, set }: { store: DataLayer; sel: Sel; set: (patch: Partial<Sel>) => void } =
    $props();

  let width = $state(typeof window === "undefined" ? 1440 : window.innerWidth);
  // Copernicus Marine's products (false: the chunk did not load; the grids are offered as before)
  let cm = $state<typeof import("@oceanmetrics/map/cmems") | null | false>(null);
  $effect(() => {
    import("@oceanmetrics/map/cmems").then((m) => (cm = m)).catch(() => (cm = false));
  });
  const grids = $derived(cm ? cm.withoutReplaced(store.catalog) : store.catalog);
  // a layer added from a URL: its readers (a lazy chunk), loaded when the link names a source or the form opens
  let adding = $state(false);
  let url = $state<typeof import("../lib/datalayer/urlLayer") | null>(null);
  $effect(() => {
    if ((sel.src || adding) && !url)
      import("../lib/datalayer/urlLayer").then((m) => (url = m)).catch(() => {});
  });
  const server = $derived(
    sel.layer?.startsWith("grid:") && sel.src && /^https?:/.test(sel.src) ? sel.src : null,
  );
  const product = $derived(
    sel.layer?.startsWith("cmems:") && sel.src && !/^https?:/.test(sel.src) ? sel.src : null,
  );
  let added = $state.raw<UrlLayer | null>(null);
  let read = $state.raw<CmemsProductRead | null>(null);
  $effect(() => {
    const s = server,
      p = product,
      m = url,
      c = cm;
    const id = untrack(() => gridKeyParts(sel.layer ?? null)?.id ?? "");
    added = null;
    read = null;
    let dead = false;
    if (s && m)
      m.loadUrl(s, id)
        .then((u) => !dead && (added = u))
        .catch(() => {});
    else if (p && c)
      c.ensureCmemsProduct(p)
        .then((r) => !dead && (read = r))
        .catch(() => {});
    return () => (dead = true);
  });
  const extra = $derived(
    added && url ? url.urlChoices(added, LAYER_RULES) : read && cm ? cm.cmemsProductMenu(read) : [],
  );
  const listed = $derived(
    cm
      ? cm.cmemsMenu(layerChoices(grids, sel.layer ?? null), null, sel.layer ?? null)
      : layerChoices(grids, sel.layer ?? null),
  );
  // the layer added from a URL heads the menu (after none)
  const choices = $derived(
    extra.length
      ? [
          listed[0],
          ...extra,
          ...listed.slice(1).filter((c) => !extra.some((e) => e.value === c.value)),
        ]
      : listed,
  );
  const shownLayer = $derived(
    choices.find((c) => c.value === (sel.layer ?? ""))?.label ?? sel.layer ?? "None",
  );

  const tiles = $derived(!!sel.layer?.startsWith("cmems:"));
  const info = $derived(tiles ? store.tilesInfo : null);
  const grid = $derived(store.grid);
  const kind = $derived(tiles ? (info?.grain ?? "month") : stepKind(grid?.step));
  const last = $derived(
    tiles ? (info?.last ?? null) : (store.progress?.latest ?? grid?.time[1] ?? null),
  );
  const first = $derived(tiles ? (info?.first ?? null) : (grid?.time[0] ?? null));
  const value = $derived(
    controlValue(sel.lt ?? null, store.progress?.step?.day ?? null, last, kind),
  );
  const bound = (d: string | null | undefined) =>
    d ? d.slice(0, kind === "month" ? 7 : 10) : undefined;
  // the depths of a 3-D layer: a Copernicus Marine layer's, or the levels of a grid read from a URL (the surface first)
  const depths = $derived.by(() => {
    if (tiles && cm && info?.depths.length) {
      const c = cm;
      return info.depths.map((d, i) => ({
        value: i ? c.depthKey(d) : "",
        label: c.depthLabel(d, !i),
      }));
    }
    return added && url && server ? url.levelChoices(added.z) : [];
  });
  const depthNow = $derived(
    tiles && cm && info?.depths.length
      ? cm.depthValue(sel.lvl ?? null, info.depths)
      : added && url && server
        ? url.levelValue(added.z, sel.lvl ?? null)
        : "",
  );

  /** a new layer drops the depth asked of the one before and keeps a source only when it is the layer's own */
  function pick(v: string) {
    if (!v) return set({ ...NO_DATA_LAYER });
    const c = choices.find((x) => x.value === v);
    set({ layer: v, src: c?.src ?? undefined, lvl: undefined, lpal: undefined });
  }
  const setDepth = (d: string) => set({ lvl: d === "" ? undefined : Number(d) });
  const compare = $derived(compareChoices(width));
  const narrowNote = $derived(sideBySideNote(width));
  const compareValue = $derived(
    sel.lcmp === "side" && !compare.some((c) => c.value === "side") ? "swipe" : (sel.lcmp ?? ""),
  );
  function drawUrl(v: { layer: string; src: string; lvl: number | null }) {
    adding = false;
    set({ layer: v.layer, src: v.src, lvl: v.lvl ?? undefined, lpal: undefined });
  }

  // where the data is, its credit and licence, and whether Ocean Metrics hosts it
  const links = $derived(
    tiles
      ? cm && info
        ? cm.cmemsSources(info.product)
        : []
      : grid && !server
        ? sourceLinks(grid)
        : [],
  );
  const credit = $derived(
    tiles ? (cm && info ? cm.cmemsCredit(info.product) : null) : (store.slot?.credit ?? null),
  );
  const note = $derived(
    !sel.layer
      ? ""
      : tiles
        ? `${TILES_NOTE}${store.licence ? ` Licence: ${store.licence}` : ""}`
        : server && url
          ? url.urlNote(added?.layer.host ?? hostOf(server), added?.licence)
          : grid
            ? hostNote(grid.host, store.licence)
            : "",
  );
</script>

<svelte:window bind:innerWidth={width} />

<section class="dl" aria-label={`${ENV_LAYER} settings`} data-testid="data-layer">
  {#if !sel.layer}
    <p class="note">
      A layer from another server, drawn with the Atlas layer: an ocean product of Copernicus Marine
      or an ERDDAP grid.
    </p>
  {/if}
  <LayerPicker
    label="Layer"
    value={sel.layer ?? ""}
    shown={shownLayer}
    groups={pickGroups(choices)}
    onpick={pick}
    action={{ label: "Add a layer from a URL…", run: () => (adding = true) }}
    testid="data-layer-select"
  />
  {#if adding && url}<UrlLayerForm {url} onpick={drawUrl} onclose={() => (adding = false)} />{/if}

  {#if sel.layer}
    <div class="row">
      <label class="field">
        <span class="field-label"
          >{kind === "month" ? "Month" : "Day"}{!sel.lt && value ? " (the latest)" : ""}</span
        >
        <input
          class="control"
          type={kind === "month" ? "month" : "date"}
          {value}
          min={bound(first)}
          max={bound(last)}
          data-testid="data-layer-period"
          onchange={(e) => set({ lt: e.currentTarget.value || undefined })}
        />
      </label>
      {#if sel.lt}
        <button type="button" class="btn" onclick={() => set({ lt: undefined })}>Latest</button>
      {/if}
    </div>
    {#if depths.length}
      <LayerPicker
        label="Depth"
        noun="depth"
        value={depthNow}
        shown={depths.find((d) => d.value === depthNow)?.label ?? depths[0].label}
        groups={[{ label: "", choices: depths }]}
        onpick={setDepth}
        testid="data-layer-depth"
      />
    {/if}

    <div class="field">
      <span class="field-label">Compare with the Atlas layer</span>
      <Segmented
        ariaLabel="Compare the environmental layer with the Atlas layer"
        value={compareValue}
        options={compare}
        onchange={(v) =>
          set({ lcmp: v === "swipe" || v === "side" ? v : undefined, swipe: undefined })}
      />
      {#if narrowNote}<p class="note" data-testid="data-layer-side-note">{narrowNote}</p>{/if}
    </div>

    {#if links.length}
      <p class="note">
        <span>Data:</span>
        {#each links as s, i (s.href)}{#if i}<span aria-hidden="true"> · </span>{/if}<a
            href={s.href}
            target="_blank"
            rel="noopener noreferrer">{s.label} ↗</a
          >{/each}
      </p>
    {/if}
    {#if credit}<p class="note">Credit: {credit}</p>{/if}
    {#if note}<p class="note" data-testid="data-layer-note">{note}</p>{/if}
  {/if}
</section>

<style>
  .dl {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .note {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--text-secondary);
    overflow-wrap: anywhere;
  }
  .note a {
    color: inherit;
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .field-label {
    font-size: var(--text-xs);
    color: var(--text-secondary);
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: var(--space-2);
  }
  .control {
    max-width: 100%;
    min-height: 32px;
    padding: 4px var(--space-2);
    font: inherit;
    font-size: var(--text-sm);
    color: var(--text-primary);
    background: var(--surface-raised);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
  }
  .btn {
    align-self: flex-start;
    min-height: 32px;
    padding: 0 var(--space-2);
    font: inherit;
    font-size: var(--text-sm);
    color: var(--text-primary);
    background: var(--surface-raised);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    cursor: pointer;
  }
  .control:focus-visible,
  .btn:focus-visible,
  .note a:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
  }
</style>

<script lang="ts">
  // the Layers tool's "Environmental layer" section ("Data layer" in 0.20.0): a layer from another server drawn with the
  // Atlas layer, as the
  // places site draws one under its map. the menu (None, the gazetteer's ERDDAP grids, Copernicus Marine's products, a
  // dataset added from a URL heading it), the period (a month on a monthly layer, else a day), the depth of a 3-D
  // layer, the opacity (the Layers rows' own control and words), the order (under the Atlas layer or over it),
  // compare (off, a swipe, or side by side where the window is wide enough), and where the data comes from: its links,
  // its credit, its licence and that Ocean Metrics does not host it. every choice is written to the link (link.ts);
  // the store (store.svelte.ts) reads it back. the menu's and the period's rules are `@oceanmetrics/map/layers`' and
  // `/cmems`', as on the places site; no rules here.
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
  import Icon from "../lib/ui/Icon.svelte";
  import Popover from "../lib/ui/Popover.svelte";
  import Segmented from "../lib/ui/Segmented.svelte";
  import type { Sel } from "../lib/state/types";
  import { NO_DATA_LAYER, opacityOf } from "../lib/datalayer/link";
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
  const groups = $derived([...new Set(choices.slice(1).map((c) => c.group ?? ""))]);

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
  const urlLevels = $derived(added && url && server ? url.levelChoices(added.z) : []);

  /** a new layer drops the depth asked of the one before and keeps a source only when it is the layer's own */
  function pick(v: string) {
    if (!v) return set({ ...NO_DATA_LAYER });
    const c = choices.find((x) => x.value === v);
    set({ layer: v, src: c?.src ?? undefined, lvl: undefined, lpal: undefined });
  }
  const setDepth = (d: string) => set({ lvl: d === "" ? undefined : Number(d) });
  const pct = $derived(Math.round(opacityOf(sel) * 100));
  const setOpacity = (n: number) =>
    set({ lop: n === 80 ? undefined : Math.max(0, Math.min(100, Math.round(n))) });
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

<section class="dl" aria-labelledby="dl-head" data-testid="data-layer">
  <h3 id="dl-head">{ENV_LAYER}</h3>
  <p class="note">
    An environmental layer from another server, drawn with the Atlas layer: an ocean product of
    Copernicus Marine or an ERDDAP grid.
  </p>
  <label class="field">
    <span class="field-label">Layer</span>
    <select
      class="control"
      value={sel.layer ?? ""}
      data-testid="data-layer-select"
      onchange={(e) => pick(e.currentTarget.value)}
    >
      <option value="">None</option>
      {#each groups as g (g)}
        <optgroup label={g}>
          {#each choices.filter((c) => (c.group ?? "") === g) as c (c.value)}
            <option value={c.value} title={c.code}>{c.label}</option>
          {/each}
        </optgroup>
      {/each}
    </select>
  </label>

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
      {#if tiles && cm && info?.depths.length}
        {@const c = cm}
        <label class="field">
          <span class="field-label">Depth</span>
          <select
            class="control"
            value={c.depthValue(sel.lvl ?? null, info.depths)}
            data-testid="data-layer-depth"
            onchange={(e) => setDepth(e.currentTarget.value)}
          >
            {#each info.depths as d, i (d)}
              <option value={i ? c.depthKey(d) : ""}>{c.depthLabel(d, !i)}</option>
            {/each}
          </select>
        </label>
      {/if}
      {#if urlLevels.length && url && added}
        <label class="field">
          <span class="field-label">Depth</span>
          <select
            class="control"
            value={url.levelValue(added.z, sel.lvl ?? null)}
            onchange={(e) => setDepth(e.currentTarget.value)}
          >
            {#each urlLevels as l (l.value)}<option value={l.value}>{l.label}</option>{/each}
          </select>
        </label>
      {/if}
      <!-- the opacity: the Layers rows' own control and words (LayersPanel.svelte) -->
      <Popover label="Environmental layer opacity" triggerClass="opacity-btn" align="right">
        {#snippet trigger()}
          <Icon name="opacity" size={13} />
          <span class="opacity-pct" data-testid="data-layer-opacity-pct">{pct}%</span>
        {/snippet}
        <div class="opacity-popover-body">
          <label class="opacity-range-label">
            <span>Environmental layer opacity</span>
            <input
              type="range"
              min="0"
              max="100"
              step="5"
              value={pct}
              aria-valuetext={`${pct}%`}
              data-testid="data-layer-opacity"
              oninput={(e) => setOpacity(Number(e.currentTarget.value))}
            />
          </label>
          <p class="opacity-value">{pct}%</p>
        </div>
      </Popover>
    </div>

    <div class="field">
      <span class="field-label">Draw it under or over the Atlas layer</span>
      <Segmented
        ariaLabel="Draw the environmental layer under or over the Atlas layer"
        value={sel.lpos === "over" ? "over" : "under"}
        options={[
          {
            value: "under",
            label: "Under",
            title: "A background: the Atlas layer draws over it",
          },
          {
            value: "over",
            label: "Over",
            title: "Over the Atlas layer; place boundaries and labels stay on top",
          },
        ]}
        onchange={(v) => set({ lpos: v === "over" ? "over" : undefined })}
      />
    </div>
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
  {/if}

  {#if adding}
    {#if url}<UrlLayerForm {url} onpick={drawUrl} onclose={() => (adding = false)} />{/if}
  {:else}
    <button
      type="button"
      class="btn"
      data-testid="data-layer-add-url"
      onclick={() => (adding = true)}>Add a layer from a URL</button
    >
  {/if}

  {#if sel.layer}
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
    margin-top: var(--space-3);
    padding-top: var(--space-3);
    border-top: 1px solid var(--divider);
  }
  h3 {
    font-size: var(--text-sm);
    margin: 0;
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
  /* the opacity control: the Layers rows' own (LayersPanel.svelte; its trigger's `.opacity-btn` rule is global) */
  .opacity-pct {
    flex: none;
    min-width: 2.4em;
    text-align: right;
  }
  .opacity-popover-body {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    width: 160px;
  }
  .opacity-range-label {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    font-size: var(--text-xs);
  }
  .opacity-range-label input[type="range"] {
    width: 100%;
    accent-color: var(--fill-accent);
  }
  .opacity-value {
    margin: 0;
    text-align: right;
    font-size: var(--text-xs);
    color: var(--text-secondary);
    font-variant-numeric: tabular-nums;
  }
  .control:focus-visible,
  .btn:focus-visible,
  .note a:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
  }
</style>

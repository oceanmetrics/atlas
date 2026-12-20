<script lang="ts">
  // The place picker: one dialog with a dedicated map of a gazetteer collection's places beside a table of
  // them, kept in step both ways (a click on a row or on a place of the map chooses it; the place under the
  // pointer is lit in both). It is opened from the Layers tab on one collection (which of its places are
  // drawn) and from the Places tab with a collection chooser (which places are in the list): the hosts differ
  // only in the props they hand over, and every rule is in this folder's plain modules (`rows.ts`,
  // `selection.ts`, `mapStyle.ts`), which this file only wires. Nothing here reads the URL or the gazetteer:
  // the host loads the rows and takes the result on Apply.
  //
  // The map is this app's own (`createMap`, one composed style, feature states for chosen and hover), so a
  // collection of thousands of places costs a state per chosen place and never a restyle; the table shows one
  // page of rows at a time.
  import { onMount, tick, untrack } from "svelte";
  import Icon from "../ui/Icon.svelte";
  import Modal from "../ui/Modal.svelte";
  import Select from "../ui/Select.svelte";
  import { uid } from "../ui/uid";
  import { createMap, type MapHandle } from "../map/map";
  import { loadBasemapStyle, type CartoStyleLike } from "../map/layers/basemap";
  import { composeStyle } from "../map/style";
  import type { ResolvedTheme } from "../state/types";
  import {
    PICKER_SOURCE_ID,
    pickerHitLayerId,
    hitQueries,
    placeOfFeatures,
    stateChanges,
    withPicker,
  } from "./mapStyle";
  import {
    areaWords,
    bulkWords,
    filterPickRows,
    pageHolding,
    pageOf,
    pageWords,
    rowBounds,
    unionBounds,
    type PickRow,
  } from "./rows";
  import { canChoose, chosenWords, roomFor, setMany, toggleId } from "./selection";
  import type { PickerCap, PickerCollection, PickerGroup, PickerResult } from "./types";

  interface Props {
    open: boolean;
    title: string;
    /** the collections on offer, under the chooser's headings (one group of one collection: no chooser). */
    groups: readonly PickerGroup[];
    /** the collection shown first. */
    slug: string;
    theme: ResolvedTheme;
    /** the colours of a chosen place and of the place under the pointer (the host's map colours). */
    colors: { chosen: string; hover: string };
    /** the places of a collection, by name; rejects when they cannot be read. */
    loadRows: (slug: string) => Promise<PickRow[]>;
    /** the places of a collection that are chosen when it is first shown; `rows` is `null` when they could
     * not be read. */
    initial: (slug: string, rows: readonly PickRow[] | null) => Iterable<string>;
    /** a cap on the number of places, for a host whose list is limited. */
    cap?: PickerCap | null;
    /** a sentence that stops Apply (a choice the host cannot carry), or `null`. */
    check?: (results: readonly PickerResult[]) => string | null;
    applyLabel?: string;
    /** the choice in every collection the picker showed, and the collection it was showing. */
    onapply: (results: PickerResult[], shown: string) => void;
    onclose: () => void;
  }

  let {
    open,
    title,
    groups,
    slug: firstSlug,
    theme,
    colors,
    loadRows,
    initial,
    cap = null,
    check,
    applyLabel = "Apply",
    onapply,
    onclose,
  }: Props = $props();

  // ---- the collections and what has been opened of them ----

  interface Visit {
    phase: "loading" | "ready" | "failed";
    /** the collection's places; while they could not be read, the places clicked on the map. */
    rows: PickRow[];
    listed: boolean;
    selected: Set<string>;
  }

  const collections = $derived(groups.flatMap((g) => g.collections));
  const chooser = $derived(collections.length > 1);
  let slug = $state(untrack(() => firstSlug));
  let visits = $state.raw<Record<string, Visit>>({});
  let shown = $state(true);
  let gone = false;

  const collection = $derived<PickerCollection | null>(
    collections.find((c) => c.slug === slug) ?? null,
  );
  const visit = $derived<Visit | null>(visits[slug] ?? null);
  const rows = $derived(visit?.rows ?? []);
  const selected = $derived<ReadonlySet<string>>(visit?.selected ?? new Set<string>());

  function put(s: string, v: Visit) {
    visits = { ...visits, [s]: v };
  }

  function visitCollection(s: string) {
    const prior = visits[s];
    if (prior && prior.phase !== "failed") return;
    put(s, {
      phase: "loading",
      rows: prior?.rows ?? [],
      listed: false,
      selected: prior?.selected ?? new Set(initial(s, null)),
    });
    loadRows(s).then(
      (loaded) => {
        if (gone) return;
        const ids = new Set(loaded.map((r) => r.id));
        // what was clicked on the map while the list could not be read stays chosen
        const clicked = [...(visits[s]?.selected ?? [])].filter((id) => ids.has(id));
        put(s, {
          phase: "ready",
          rows: loaded,
          listed: true,
          selected: new Set([...initial(s, loaded), ...(prior ? clicked : [])]),
        });
      },
      () => {
        if (gone) return;
        const v = visits[s];
        put(s, {
          phase: "failed",
          rows: v?.rows ?? [],
          listed: false,
          selected: v?.selected ?? new Set(),
        });
      },
    );
  }

  $effect(() => {
    const s = slug;
    untrack(() => visitCollection(s));
  });

  function chooseCollection(next: string) {
    if (next === slug) return;
    slug = next;
    q = "";
    onlyChosen = false;
    page = 0;
    setHover(null);
  }

  // ---- the cap of a host with a limited list ----

  const room = $derived.by(() => {
    if (!cap) return Infinity;
    const entries = Object.entries(visits);
    return roomFor(
      cap.max,
      cap.other,
      cap.held,
      entries.map(([, v]) => ({
        ids: new Set(v.listed ? v.rows.map((r) => r.id) : []),
        selected: v.selected,
      })),
      entries.findIndex(([s]) => s === slug),
    );
  });
  const full = $derived(selected.size >= room);

  // ---- the table: filter, chosen only, pages ----

  let q = $state("");
  let onlyChosen = $state(false);
  let page = $state(0);
  const filtered = $derived(filterPickRows(rows, q, onlyChosen ? selected : null));
  const pg = $derived(pageOf(filtered, page));
  const bulk = $derived(bulkWords(filtered.length, rows.length));

  function setSelected(next: Set<string>) {
    const v = visits[slug];
    if (v) put(slug, { ...v, selected: next });
  }

  function toggle(id: string) {
    if (!visit || !canChoose(selected, id, room)) return;
    setSelected(toggleId(selected, id));
  }

  function chooseShown(on: boolean) {
    setSelected(
      setMany(
        selected,
        filtered.map((r) => r.id),
        on,
        room,
      ),
    );
  }

  // ---- hover, shared by the table and the map ----

  let hoverId = $state<string | null>(null);
  let tip = $state<{ x: number; y: number; name: string; id: string; left: boolean } | null>(null);
  let tableEl: HTMLDivElement | undefined = $state();

  function setHover(id: string | null) {
    hoverId = id;
    if (id === null) tip = null;
  }

  /** the row of `id` scrolled into the table's view, on the page that holds it. */
  async function revealRow(id: string, turnPage: boolean) {
    if (turnPage) {
      const p = pageHolding(filtered, id);
      if (p < 0) return;
      page = p;
      await tick();
    }
    const row = tableEl?.querySelector<HTMLElement>(`tr[data-id="${CSS.escape(id)}"]`);
    row?.scrollIntoView({ block: "nearest" });
  }

  // ---- the map ----

  let mapEl: HTMLDivElement | undefined = $state();
  let handle = $state.raw<MapHandle | null>(null);
  let basemapStyle = $state.raw<CartoStyleLike | undefined>(undefined);
  /** the feature states the map holds: which collection's source, its chosen places, its hovered place. */
  let appliedSlug: string | null = null;
  let applied: ReadonlySet<string> = new Set();
  let appliedSelection: ReadonlySet<string> | null = null;
  let appliedHover: string | null = null;
  let fitted: string | null = null;

  const hitLayer = $derived(collection ? pickerHitLayerId(collection.map.kind) : null);

  function syncStates() {
    const map = handle?.map;
    const c = collection;
    if (!map || !c) return;
    const source = map.getSource(PICKER_SOURCE_ID) as { url?: string } | undefined;
    // the style is applied a tick later: until the map's source is this collection's, there is nothing to set
    if (!source || source.url !== `pmtiles://${c.map.pmtiles}`) return;
    const at = (id: string) => ({ source: PICKER_SOURCE_ID, sourceLayer: c.map.sourceLayer, id });
    if (appliedSlug !== c.slug) {
      // another collection's source: it starts with no state
      appliedSlug = c.slug;
      applied = new Set();
      appliedSelection = null;
      appliedHover = null;
    }
    if (appliedSelection !== selected) {
      const { on, off } = stateChanges(applied, selected);
      for (const id of off) map.setFeatureState(at(id), { on: false });
      for (const id of on) map.setFeatureState(at(id), { on: true });
      applied = new Set(selected);
      appliedSelection = selected;
    }
    if (appliedHover !== hoverId) {
      if (appliedHover !== null) map.setFeatureState(at(appliedHover), { hover: false });
      if (hoverId !== null) map.setFeatureState(at(hoverId), { hover: true });
      appliedHover = hoverId;
    }
  }

  function placeAt(point: { x: number; y: number }): { id: string; name: string } | null {
    const map = handle?.map;
    if (!map || !hitLayer || !map.getLayer(hitLayer)) return null;
    // the place under the pointer, else the one within a few pixels of it (`hitQueries`: always an array)
    for (const query of hitQueries(point, collection?.map.kind ?? "polygon")) {
      const place = placeOfFeatures(map.queryRenderedFeatures(query, { layers: [hitLayer] }));
      if (place) return place;
    }
    return null;
  }

  onMount(() => {
    if (!mapEl) return;
    const h = createMap(mapEl, {
      theme,
      projection: "mercator",
      camera: { lon: 0, lat: 20, zoom: 0.6 },
    });
    const map = h.map;
    map.dragRotate.disable();
    map.touchZoomRotate.disableRotation();
    map.on("styledata", syncStates);
    map.on("mousemove", (e) => {
      const place = placeAt(e.point);
      map.getCanvas().style.cursor = place ? "pointer" : "";
      if (!place) {
        if (hoverId !== null) setHover(null);
        return;
      }
      const known = rows.find((r) => r.id === place.id);
      tip = {
        x: e.point.x,
        y: e.point.y,
        name: known?.name || place.name || place.id,
        id: place.id,
        left: e.point.x > map.getContainer().clientWidth / 2,
      };
      if (hoverId !== place.id) {
        hoverId = place.id;
        void revealRow(place.id, false);
      }
    });
    map.on("mouseout", () => setHover(null));
    map.on("click", (e) => {
      const place = placeAt(e.point);
      const v = visits[slug];
      if (!place || !v || v.phase === "loading") return;
      if (v.listed) {
        // a place of the tiles that the list does not hold (the host cannot take it) is not chosen
        if (!v.rows.some((r) => r.id === place.id)) return;
      } else if (!v.rows.some((r) => r.id === place.id)) {
        // the list could not be read: the map still chooses, and the clicked places are the list
        if (!canChoose(v.selected, place.id, room)) return;
        put(slug, {
          ...v,
          rows: [...v.rows, { id: place.id, name: place.name, areaKm2: null, bbox: null }],
          selected: toggleId(v.selected, place.id),
        });
        return;
      }
      toggle(place.id);
      void revealRow(place.id, true);
    });
    handle = h;
    // the test and automation seam, as the shell's `__atlasMap`: nothing a viewer could not read off the page
    (window as unknown as { __atlasPickerMap?: unknown }).__atlasPickerMap = { handle: h };
    void loadBasemapStyle(theme).then(
      (s) => {
        if (!gone) basemapStyle = s;
      },
      () => {},
    );
    return () => {
      gone = true;
      handle = null;
      delete (window as unknown as { __atlasPickerMap?: unknown }).__atlasPickerMap;
      h.destroy();
    };
  });

  // the ONE style of the picker's map: the basemap and the collection's places, painted by feature state
  $effect(() => {
    const h = handle;
    const c = collection;
    if (!h) return;
    const base = composeStyle({ theme, projection: "mercator", basemapStyle });
    h.applyStyle(
      withPicker(base, c?.map ?? null, {
        line: c?.paint.line ?? colors.chosen,
        fill: c?.paint.fill ?? colors.chosen,
        chosen: colors.chosen,
        hover: colors.hover,
      }),
    );
  });

  $effect(() => {
    void selected;
    void hoverId;
    void collection;
    if (handle) syncStates();
  });

  // the collection's places framed, once each time a collection is shown
  $effect(() => {
    const h = handle;
    const v = visit;
    if (!h || !v || v.phase !== "ready" || fitted === slug) return;
    fitted = slug;
    const bounds = unionBounds(v.rows);
    if (bounds) h.flyToBounds(bounds, { padding: 28 });
  });

  function showAll() {
    const bounds = unionBounds(rows);
    if (bounds) handle?.flyToBounds(bounds, { padding: 28 });
  }

  function showRow(row: PickRow) {
    const bounds = rowBounds(row);
    if (bounds) handle?.flyToBounds(bounds, { padding: 48 });
  }

  // ---- apply ----

  const results = $derived<PickerResult[]>(
    Object.entries(visits)
      .filter(([, v]) => v.phase !== "loading")
      .map(([s, v]) => ({
        slug: s,
        label: collections.find((c) => c.slug === s)?.label ?? s,
        rows: v.rows,
        listed: v.listed,
        selected: v.selected,
      })),
  );
  const problem = $derived(check ? check(results) : null);
  const busy = $derived(visit?.phase === "loading");

  function apply() {
    if (problem || busy) return;
    onapply(
      results.map((r) => ({ ...r, selected: new Set(r.selected) })),
      slug,
    );
    shown = false;
  }

  const filterId = uid("picker-filter");
  const rowId = uid("picker-row");
  const fmt = (n: number) => n.toLocaleString("en-US");
  const selectGroups = $derived(
    groups.map((g) => ({
      label: g.label,
      options: g.collections.map((c) => ({
        value: c.slug,
        label: c.n === null ? c.label : `${c.label} (${fmt(c.n)})`,
      })),
    })),
  );
</script>

<Modal open={open && shown} {title} size="xl" {onclose}>
  <div class="picker" data-testid="place-picker" data-slug={slug}>
    <div class="top">
      {#if chooser}
        <div class="chooser" data-testid="place-picker-collection">
          <Select
            label="Collection"
            groups={selectGroups}
            value={slug}
            onchange={chooseCollection}
          />
        </div>
      {:else if collection}
        <p class="collection" data-testid="place-picker-collection">
          {collection.label}
          {#if collection.n !== null}<span class="n"
              >· {fmt(collection.n)} {collection.n === 1 ? "place" : "places"}</span
            >{/if}
        </p>
      {/if}
      <p class="hint">Choose places in the table or by clicking them on the map.</p>
    </div>

    <div class="split">
      <div class="map-wrap">
        <div
          class="map"
          bind:this={mapEl}
          role="application"
          aria-label="Map of the collection's places: click a place to choose it. The table lists the same places."
          data-testid="place-picker-map"
        ></div>
        <div class="map-tools">
          <button type="button" aria-label="Zoom in" onclick={() => handle?.map.zoomIn()}>+</button>
          <button type="button" aria-label="Zoom out" onclick={() => handle?.map.zoomOut()}
            >−</button
          >
          <button type="button" aria-label="Show all places of the collection" onclick={showAll}>
            <Icon name="zoomToLayer" size={16} />
          </button>
        </div>
        {#if tip}
          <div
            class="tip"
            class:left={tip.left}
            style:left="{tip.x}px"
            style:top="{tip.y}px"
            data-testid="place-picker-tip"
            aria-hidden="true"
          >
            <strong>{tip.name}</strong>
            <span>{tip.id}{selected.has(tip.id) ? " · chosen" : ""}</span>
          </div>
        {/if}
      </div>

      <div class="list">
        <div class="filter">
          <label class="visually-hidden" for={filterId}>Filter the places by name or id</label>
          <input
            id={filterId}
            type="search"
            placeholder="Filter by name or id"
            autocomplete="off"
            spellcheck="false"
            bind:value={q}
            oninput={() => (page = 0)}
            data-testid="place-picker-filter"
          />
          <label class="only">
            <input
              type="checkbox"
              bind:checked={onlyChosen}
              onchange={() => (page = 0)}
              data-testid="place-picker-only"
            />
            Chosen only
          </label>
        </div>
        <div class="bulk">
          <button
            type="button"
            disabled={!filtered.length}
            onclick={() => chooseShown(true)}
            data-testid="place-picker-all">{bulk.all}</button
          >
          <button
            type="button"
            disabled={!filtered.length}
            onclick={() => chooseShown(false)}
            data-testid="place-picker-none">{bulk.none}</button
          >
          <span class="count" data-testid="place-picker-page-words">{pageWords(pg)}</span>
        </div>

        <div class="table-scroll" bind:this={tableEl} data-testid="place-picker-list">
          {#if visit?.phase === "loading"}
            <p class="note" role="status">Reading the places of this collection…</p>
          {:else if visit?.phase === "failed"}
            <p class="note" role="alert" data-testid="place-picker-failed">
              The list of places could not be read, so only the map chooses for now.
              <button type="button" class="retry" onclick={() => visitCollection(slug)}
                >Retry</button
              >
            </p>
          {/if}
          {#if pg.rows.length}
            <table data-testid="place-picker-table">
              <caption class="visually-hidden"
                >The places of {collection?.label ?? "the collection"}: tick a place to choose it</caption
              >
              <thead>
                <tr>
                  <th scope="col"><span class="visually-hidden">Chosen</span></th>
                  <th scope="col">Name</th>
                  <th scope="col" class="id-head">Id</th>
                  <th scope="col" class="area">Area</th>
                  <th scope="col"><span class="visually-hidden">Show on the map</span></th>
                </tr>
              </thead>
              <tbody>
                {#each pg.rows as row, i (row.id)}
                  {@const on = selected.has(row.id)}
                  <tr
                    data-id={row.id}
                    class:hovered={hoverId === row.id}
                    class:chosen={on}
                    onmouseenter={() => (hoverId = row.id)}
                    onmouseleave={() => setHover(null)}
                  >
                    <td class="tick">
                      <input
                        type="checkbox"
                        id="{rowId}-{i}"
                        checked={on}
                        disabled={!on && full}
                        onchange={() => toggle(row.id)}
                        onfocus={() => (hoverId = row.id)}
                        onblur={() => setHover(null)}
                      />
                    </td>
                    <th scope="row">
                      <label for="{rowId}-{i}">{row.name || row.id}</label>
                      <span class="id-under">{row.id}</span>
                    </th>
                    <td class="id" title={row.id}>{row.id}</td>
                    <td class="area">{areaWords(row.areaKm2)}</td>
                    <td class="go">
                      {#if row.bbox}
                        <button
                          type="button"
                          aria-label="Show {row.name || row.id} on the map"
                          title="Show on the map"
                          onclick={() => showRow(row)}
                        >
                          <Icon name="zoomToLayer" size={14} />
                        </button>
                      {/if}
                    </td>
                  </tr>
                {/each}
              </tbody>
            </table>
          {:else if visit?.phase === "ready"}
            <p class="note" data-testid="place-picker-empty">
              {rows.length ? "No place matches the filter." : "This collection lists no place."}
            </p>
          {/if}
        </div>

        {#if pg.pages > 1}
          <div class="pager">
            <button type="button" disabled={pg.page === 0} onclick={() => (page = pg.page - 1)}
              >Previous</button
            >
            <span>Page {fmt(pg.page + 1)} of {fmt(pg.pages)}</span>
            <button
              type="button"
              disabled={pg.page >= pg.pages - 1}
              onclick={() => (page = pg.page + 1)}
              data-testid="place-picker-next">Next</button
            >
          </div>
        {/if}
      </div>
    </div>

    <div class="foot">
      <p class="status" role="status" aria-live="polite" data-testid="place-picker-count">
        {chosenWords(selected.size, visit?.listed ? rows.length : null)}{#if cap && full}
          <span class="warn"> · {cap.words}</span>{/if}
      </p>
      {#if problem}
        <p class="problem" role="alert" data-testid="place-picker-problem">{problem}</p>
      {/if}
      <div class="actions">
        <button type="button" class="ghost" onclick={() => (shown = false)}>Cancel</button>
        <button
          type="button"
          class="primary"
          disabled={!!problem || busy}
          onclick={apply}
          data-testid="place-picker-apply">{applyLabel}</button
        >
      </div>
    </div>
  </div>
</Modal>

<style>
  .picker {
    display: grid;
    grid-template-rows: auto minmax(0, 1fr) auto;
    gap: var(--space-3);
    height: min(40rem, calc(100vh - 11rem));
    min-height: 24rem;
    font-size: var(--text-sm);
  }

  .top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-4);
  }
  .chooser {
    flex: 1 1 16rem;
    min-width: 0;
    max-width: 28rem;
  }
  .collection {
    margin: 0;
    font-weight: 600;
    font-size: var(--text-md);
  }
  .collection .n {
    font-weight: 400;
    color: var(--text-secondary);
  }
  .hint {
    margin: 0;
    color: var(--text-secondary);
    font-size: var(--text-xs);
  }

  .split {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.1fr);
    gap: var(--space-3);
    min-height: 0;
  }

  .map-wrap {
    position: relative;
    min-height: 0;
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    overflow: hidden;
    background: var(--surface-map);
  }
  .map {
    width: 100%;
    height: 100%;
  }
  .map-tools {
    position: absolute;
    top: var(--space-2);
    right: var(--space-2);
    display: flex;
    flex-direction: column;
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--surface-raised);
    box-shadow: var(--elev-1);
    overflow: hidden;
  }
  .map-tools button {
    display: inline-grid;
    place-items: center;
    width: 32px;
    height: 32px;
    border: 0;
    background: none;
    color: var(--text-primary);
    font: inherit;
    font-size: var(--text-lg);
    line-height: 1;
    cursor: pointer;
  }
  .map-tools button + button {
    border-top: 1px solid var(--divider);
  }
  .map-tools button:hover {
    background: var(--fill-control);
  }
  .tip {
    position: absolute;
    z-index: 1;
    max-width: 16rem;
    display: flex;
    flex-direction: column;
    padding: var(--space-1) var(--space-2);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--surface-raised);
    box-shadow: var(--elev-2);
    font-size: var(--text-xs);
    pointer-events: none;
    transform: translate(12px, 12px);
  }
  .tip.left {
    transform: translate(calc(-100% - 12px), 12px);
  }
  .tip span {
    color: var(--text-secondary);
    font-family: var(--font-mono);
  }

  .list {
    display: grid;
    grid-template-rows: auto auto minmax(0, 1fr) auto;
    gap: var(--space-2);
    min-height: 0;
    min-width: 0;
  }
  .filter {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }
  .filter input[type="search"] {
    flex: 1;
    min-width: 0;
    height: 32px;
    padding: 0 var(--space-2);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--surface-sunken);
    color: var(--text-primary);
    font: inherit;
  }
  .only {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    flex: none;
    white-space: nowrap;
    cursor: pointer;
  }
  .bulk {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
  .bulk .count {
    margin-left: auto;
    color: var(--text-secondary);
    font-size: var(--text-xs);
  }
  .bulk button,
  .pager button,
  .retry,
  .ghost,
  .primary {
    height: 28px;
    padding: 0 var(--space-3);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: none;
    color: var(--text-primary);
    font: inherit;
    font-size: var(--text-sm);
    cursor: pointer;
  }
  .bulk button:hover:not(:disabled),
  .pager button:hover:not(:disabled),
  .ghost:hover,
  .retry:hover {
    background: var(--fill-control);
  }
  button:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .ghost,
  .primary {
    height: 34px;
    padding: 0 var(--space-4);
  }
  .primary {
    border-color: var(--fill-accent);
    background: var(--fill-accent);
    color: var(--text-on-accent);
    font-weight: 600;
  }

  .table-scroll {
    min-height: 0;
    overflow: auto;
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
  }
  .note {
    margin: 0;
    padding: var(--space-3);
    color: var(--text-secondary);
  }
  table {
    width: 100%;
    border-collapse: collapse;
  }
  thead th {
    position: sticky;
    top: 0;
    z-index: 1;
    padding: var(--space-1) var(--space-2);
    background: var(--surface-raised);
    border-bottom: 1px solid var(--border-control);
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-weight: 600;
    text-align: left;
  }
  tbody tr {
    border-bottom: 1px solid var(--divider);
  }
  tbody th,
  tbody td {
    padding: var(--space-1) var(--space-2);
    vertical-align: middle;
    text-align: left;
    font-weight: 400;
  }
  tbody th label {
    display: block;
    cursor: pointer;
  }
  tr.chosen th label {
    font-weight: 600;
  }
  tr.hovered {
    background: var(--fill-control);
    box-shadow: inset 3px 0 0 var(--border-accent);
  }
  .tick {
    width: 1.75rem;
  }
  .id {
    max-width: 11rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-secondary);
    font-family: var(--font-mono);
    font-size: var(--text-xs);
  }
  /* the id under the name, where the table is too narrow for its own column */
  .id-under {
    display: none;
    color: var(--text-secondary);
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    overflow-wrap: anywhere;
  }
  .area {
    color: var(--text-secondary);
    font-size: var(--text-xs);
    text-align: right;
    white-space: nowrap;
  }
  thead th.area {
    text-align: right;
  }
  .go {
    width: 2rem;
    text-align: right;
  }
  .go button {
    display: inline-grid;
    place-items: center;
    width: 26px;
    height: 26px;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: var(--icon-muted);
    cursor: pointer;
  }
  .go button:hover {
    background: var(--fill-control);
    color: var(--text-primary);
  }

  .pager {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    color: var(--text-secondary);
    font-size: var(--text-xs);
  }

  .foot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-4);
    padding-top: var(--space-3);
    border-top: 1px solid var(--divider);
  }
  .status {
    flex: 1 1 12rem;
    margin: 0;
    font-weight: 600;
  }
  .warn {
    font-weight: 400;
    color: var(--text-secondary);
  }
  .problem {
    flex: 1 1 100%;
    order: 3;
    margin: 0;
    color: var(--text-danger);
    font-size: var(--text-xs);
  }
  .actions {
    display: flex;
    gap: var(--space-2);
    margin-left: auto;
  }

  input:focus-visible,
  button:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
  }

  @media (max-width: 720px) {
    .picker {
      height: calc(100vh - 9rem);
      min-height: 0;
      gap: var(--space-2);
    }
    .split {
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: minmax(8rem, 30%) minmax(0, 1fr);
      gap: var(--space-2);
    }
    .area,
    .id,
    .id-head,
    .hint {
      display: none;
    }
    .id-under {
      display: block;
    }
    .map-tools button {
      width: 28px;
      height: 28px;
    }
    .foot {
      padding-top: var(--space-2);
    }
  }
</style>

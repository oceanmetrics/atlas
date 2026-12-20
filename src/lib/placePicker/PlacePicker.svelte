<script lang="ts">
  // The place picker: one dialog with a dedicated map of a gazetteer collection's places beside a table of
  // them, kept in step both ways (a click on a row or on a place of the map chooses it; the place under the
  // pointer is lit in both). With more than one collection on offer it can open on a CHOOSER (a search box and
  // the collections under their headings, each a button); choosing one shows its map and table, and "All
  // collections" goes back. It ends in one of the host's ACTIONS (the Layers tab: Draw, then Summarize these;
  // Summarize: the other way round), worded by the host for the choice as it stands. Every rule is in this
  // folder's plain modules (`rows.ts`, `selection.ts`, `mapStyle.ts`, `chooser.ts`), which this file only
  // wires. Nothing here reads the URL or the gazetteer: the host loads the rows and takes the result.
  //
  // The map is this app's own (`createMap`, one composed style, feature states for chosen and hover), so a
  // collection of thousands of places costs a state per chosen place and never a restyle; the table shows one
  // page of rows at a time.
  import { onMount, tick, untrack } from "svelte";
  import Icon from "../ui/Icon.svelte";
  import Modal from "../ui/Modal.svelte";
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
  import { chooserOrder, entryWords, filterChooser, matchWords, stepSlug } from "./chooser";
  import type {
    PickerAction,
    PickerCap,
    PickerCollection,
    PickerGroup,
    PickerResult,
  } from "./types";

  interface Props {
    open: boolean;
    title: string;
    /** the collections on offer, under the chooser's headings (one group of one collection: no chooser). */
    groups: readonly PickerGroup[];
    /** the collection shown first; on the chooser, the entry it opens on (focused, marked). */
    slug: string;
    /** where the dialog starts: the chooser (default when more than one collection is on offer) or the places
     * of `slug`. */
    start?: "chooser" | "places";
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
    /** the footer's buttons for the choice as it stands: every collection's choice and the one shown. */
    actions: (results: readonly PickerResult[], shown: PickerResult | null) => PickerAction[];
    /** the choice in every collection the picker showed, the collection it was showing, and the action taken. */
    onapply: (results: PickerResult[], shown: string, action: string) => void;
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
    start,
    actions,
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
  /** the chooser, or the places of `slug`. */
  let view = $state<"chooser" | "places">(
    untrack(() =>
      (start ?? (groups.flatMap((g) => g.collections).length > 1 ? "chooser" : "places")) ===
      "chooser"
        ? "chooser"
        : "places",
    ),
  );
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
    if (view !== "places") return;
    untrack(() => visitCollection(s));
  });

  function chooseCollection(next: string) {
    view = "places";
    if (next === slug) return;
    slug = next;
    q = "";
    onlyChosen = false;
    page = 0;
    setHover(null);
  }

  // ---- the chooser ----

  let search = $state("");
  let focusSlug = $state<string | null>(untrack(() => firstSlug));
  let chooserEl: HTMLDivElement | undefined = $state();
  let backEl: HTMLButtonElement | undefined = $state();
  const shownGroups = $derived(filterChooser(groups, search));
  const order = $derived(chooserOrder(shownGroups));
  /** the one entry Tab lands on (a roving tab stop): the focused one, else the first shown. */
  const tabSlug = $derived(focusSlug && order.includes(focusSlug) ? focusSlug : (order[0] ?? null));

  function entryButton(s: string | null): HTMLButtonElement | null {
    return s
      ? (chooserEl?.querySelector<HTMLButtonElement>(`button[data-slug="${CSS.escape(s)}"]`) ??
          null)
      : null;
  }

  function focusEntry(s: string | null) {
    if (!s) return;
    focusSlug = s;
    void tick().then(() => {
      const b = entryButton(s);
      b?.focus();
      b?.scrollIntoView({ block: "nearest" });
    });
  }

  function onEntryKey(e: KeyboardEvent) {
    const next = stepSlug(order, tabSlug, e.key);
    if (next === null) return;
    e.preventDefault();
    focusEntry(next);
  }

  function onSearchKey(e: KeyboardEvent) {
    if (e.key !== "ArrowDown") return;
    e.preventDefault();
    focusEntry(tabSlug);
  }

  function backToChooser() {
    view = "chooser";
    setHover(null);
    focusEntry(slug);
  }

  // focus goes into the view shown: the chooser's entry it opens on, or the way back to the chooser
  let focusedOnce = false;
  $effect(() => {
    const v = view;
    if (!open || !shown) return;
    untrack(() => {
      if (!focusedOnce) {
        focusedOnce = true;
        if (v === "chooser") focusEntry(tabSlug);
        return;
      }
      if (v === "places") void tick().then(() => backEl?.focus());
    });
  });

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

  // the map lives while the places are shown: made when its element is, gone with it (back on the chooser)
  $effect(() => {
    const el = mapEl;
    if (!el) return;
    return untrack(() => mountMap(el));
  });

  function mountMap(el: HTMLDivElement): () => void {
    const h = createMap(el, {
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
    if (!basemapStyle) {
      void loadBasemapStyle(theme).then(
        (s) => {
          if (!gone) basemapStyle = s;
        },
        () => {},
      );
    }
    let live = true;
    return () => {
      if (!live) return;
      live = false;
      handle = null;
      // a new map starts with no feature state and frames its collection again
      appliedSlug = null;
      applied = new Set();
      appliedSelection = null;
      appliedHover = null;
      fitted = null;
      delete (window as unknown as { __atlasPickerMap?: unknown }).__atlasPickerMap;
      h.destroy();
    };
  }

  onMount(() => () => {
    gone = true;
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
  const busy = $derived(visit?.phase === "loading");
  const shownResult = $derived(
    view === "places" ? (results.find((r) => r.slug === slug) ?? null) : null,
  );
  const buttons = $derived(view === "places" ? actions(results, shownResult) : []);
  // the primary action's reason when it cannot be taken; a secondary one says its reason on its button's title
  const problem = $derived(buttons.find((b) => b.primary)?.problem ?? null);
  const notes = $derived(buttons.map((b) => (b.problem ? null : b.note)).filter(Boolean));

  function apply(action: PickerAction) {
    if (action.problem || busy) return;
    onapply(
      results.map((r) => ({ ...r, selected: new Set(r.selected) })),
      slug,
      action.id,
    );
    shown = false;
  }

  const filterId = uid("picker-filter");
  const rowId = uid("picker-row");
  const searchId = uid("picker-search");
  const fmt = (n: number) => n.toLocaleString("en-US");
</script>

<Modal open={open && shown} {title} size="xl" {onclose}>
  <div
    class="picker"
    class:on-chooser={view === "chooser"}
    data-testid="place-picker"
    data-slug={slug}
    data-view={view}
  >
    {#if view === "chooser"}
      <div class="choose" data-testid="place-picker-chooser">
        <div class="search">
          <label for={searchId}>Choose a collection</label>
          <input
            id={searchId}
            type="search"
            placeholder="Search by name, agency or kind of place"
            autocomplete="off"
            spellcheck="false"
            bind:value={search}
            onkeydown={onSearchKey}
            data-testid="place-picker-search"
          />
          <p class="matches" role="status" aria-live="polite" data-testid="place-picker-matches">
            {matchWords(order.length, collections.length)}
          </p>
        </div>
        <div class="entries" bind:this={chooserEl}>
          <div class="cols">
            {#each shownGroups as group (group.label)}
              <section class="entry-group" aria-label={group.label || "Collections"}>
                {#if group.label}<h3>{group.label}</h3>{/if}
                <ul>
                  {#each group.collections as c (c.slug)}
                    {@const words = entryWords(c)}
                    <li>
                      <button
                        type="button"
                        class="entry"
                        class:current={c.slug === focusSlug}
                        tabindex={c.slug === tabSlug ? 0 : -1}
                        data-slug={c.slug}
                        data-testid="place-picker-entry"
                        onclick={() => chooseCollection(c.slug)}
                        onkeydown={onEntryKey}
                        onfocus={() => (focusSlug = c.slug)}
                      >
                        <span
                          class="swatch"
                          style:background={c.paint.line || c.paint.fill}
                          aria-hidden="true"
                        ></span>
                        <span class="entry-text">
                          <span class="entry-title">{c.label}</span>
                          {#if words}<span class="entry-words">{words}</span>{/if}
                        </span>
                        {#if c.drawn}<span class="drawn">drawn</span>{/if}
                      </button>
                    </li>
                  {/each}
                </ul>
              </section>
            {/each}
          </div>
        </div>
      </div>
    {:else}
      <div class="top">
        {#if chooser}
          <button
            type="button"
            class="back"
            bind:this={backEl}
            onclick={backToChooser}
            data-testid="place-picker-back"
          >
            <span aria-hidden="true">←</span> All collections
          </button>
        {/if}
        {#if collection}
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
            <button type="button" aria-label="Zoom in" onclick={() => handle?.map.zoomIn()}
              >+</button
            >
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
    {/if}

    <div class="foot">
      {#if view === "places"}
        <p class="status" role="status" aria-live="polite" data-testid="place-picker-count">
          {chosenWords(selected.size, visit?.listed ? rows.length : null)}{#if cap && full}
            <span class="warn"> · {cap.words}</span>{/if}{#each notes as note (note)}<span
              class="warn"
              data-testid="place-picker-note"
            >
              · {note}</span
            >{/each}
        </p>
        {#if problem}
          <p class="problem" role="status" data-testid="place-picker-problem">{problem}</p>
        {/if}
      {:else}
        <p class="status quiet">Choose a collection to see its places.</p>
      {/if}
      <div class="actions">
        <button type="button" class="ghost" onclick={() => (shown = false)}>Cancel</button>
        {#each buttons as b (b.id)}
          <button
            type="button"
            class={b.primary ? "primary" : "ghost"}
            disabled={!!b.problem || busy}
            title={b.problem ?? undefined}
            onclick={() => apply(b)}
            data-action={b.id}
            data-testid="place-picker-{b.id}">{b.label}</button
          >
        {/each}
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

  .picker.on-chooser {
    grid-template-rows: minmax(0, 1fr) auto;
  }

  /* the chooser: a search box over the collections, each a button */
  .choose {
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
    gap: var(--space-2);
    min-height: 0;
  }
  .search {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--space-1) var(--space-3);
  }
  .search label {
    grid-column: 1 / -1;
    font-weight: 600;
    font-size: var(--text-md);
  }
  .search input {
    min-width: 0;
    height: 34px;
    padding: 0 var(--space-2);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--surface-sunken);
    color: var(--text-primary);
    font: inherit;
  }
  .matches {
    margin: 0;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    white-space: nowrap;
  }
  .entries {
    min-height: 0;
    overflow: auto;
    padding: var(--space-1);
  }
  /* columns of groups, each group whole in one column (no gaps under a short group) */
  .cols {
    columns: 19rem;
    column-gap: var(--space-4);
  }
  .entry-group {
    break-inside: avoid;
    padding-bottom: var(--space-3);
  }
  .entry-group h3 {
    margin: 0 0 var(--space-1);
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--text-secondary);
  }
  .entry-group ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .entry {
    width: 100%;
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-height: 40px;
    padding: var(--space-1) var(--space-2);
    border: 1px solid transparent;
    border-radius: var(--radius-control);
    background: none;
    color: var(--text-primary);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .entry:hover {
    background: var(--fill-control);
  }
  .entry.current {
    border-color: var(--border-accent);
  }
  .entry .swatch {
    flex: none;
    width: 12px;
    height: 12px;
    border-radius: 3px;
    border: 1px solid var(--border-control);
  }
  .entry-text {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .entry-title {
    overflow-wrap: anywhere;
  }
  .entry-words {
    color: var(--text-secondary);
    font-size: var(--text-xs);
  }
  .drawn {
    flex: none;
    padding: 0 var(--space-2);
    border: 1px solid var(--border-accent);
    border-radius: var(--radius-pill);
    color: var(--text-primary);
    font-size: var(--text-xs);
  }
  .back {
    height: 28px;
    padding: 0 var(--space-2);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: none;
    color: var(--text-primary);
    font: inherit;
    font-size: var(--text-sm);
    cursor: pointer;
  }
  .back:hover {
    background: var(--fill-control);
  }

  .top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-4);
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
  .status.quiet {
    font-weight: 400;
    color: var(--text-secondary);
  }
  .problem {
    flex: 1 1 100%;
    order: 3;
    margin: 0;
    color: var(--text-secondary);
    font-size: var(--text-xs);
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: var(--space-2);
    margin-left: auto;
  }

  .back:focus-visible,
  .entry:focus-visible,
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
    .actions {
      flex: 1 1 100%;
    }
    .actions button {
      flex: 1 1 auto;
      min-width: 0;
      padding: 0 var(--space-2);
      white-space: nowrap;
    }
    .matches {
      grid-column: 1 / -1;
    }
  }
</style>

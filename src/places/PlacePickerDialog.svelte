<script lang="ts">
  // The place picker dialog: the shared `<om-place-picker>` (`@oceanmetrics/places-ui`, registered by the lazy kit,
  // `pickerKit.ts`) in this app's Modal, with this app's own map in the element's `map` slot and the host's actions
  // in its `actions` slot. The element is the chooser (the collections under their authority, the ones the map draws
  // marked, the host's fallback when the manifest cannot be read), the one search over places and collections, a
  // collection's places as a table, the cap and the start entry; this file only wires it to the map and to the host.
  // Its selection is place ids, and with `chooseAll="collection"` (the Layers panel) a whole collection as one entry
  // (`coll:<slug>`); this file hands the host the choice per collection the picker showed (`PickerResult`: the
  // collection's places as listed and the ones chosen, every one of a whole collection: `pickerSubset.ts` `chosenOf`),
  // which is what the host's two outcomes (Draw, Summarize these: `pickerHost.ts`) read. Nothing here reads the URL or
  // the gazetteer: the host hands in the gazetteer client, the rows loader, the first choice and its actions, and takes
  // the result.
  //
  // The map is this app's own (`createMap`, one composed style: `pickerMap.ts` folds the package's source and layers
  // into it). The package's `bindPickerMap` keeps the map and the element in step (feature states for chosen and
  // hover, a click chooses, the pointer lights the row) with `addLayers: false` and `fit: false`, so it never adds a
  // layer to the live map or moves it: the style is this file's, and so is the camera (`flyToBounds`).
  import type {
    CollectionChoice,
    LayerLike,
    OmPlacePicker,
    PickRow,
    PickedPlace,
    PickerCollection,
    PlacePickerChangeDetail,
    PlacePickerHoverDetail,
    PlacePickerShowDetail,
    PlacePickerViewDetail,
    PlacesClient,
  } from "@oceanmetrics/places-ui";
  import { unionBounds, wholeEntry } from "@oceanmetrics/places-ui";
  import {
    bindPickerMap,
    type PickerMapBinding,
    type PickerStyle,
  } from "@oceanmetrics/places-ui/map";
  import { onMount, untrack } from "svelte";
  import Icon from "../lib/ui/Icon.svelte";
  import Modal from "../lib/ui/Modal.svelte";
  import { createMap, type MapHandle } from "../lib/map/map";
  import { loadBasemapStyle, type CartoStyleLike } from "../lib/map/layers/basemap";
  import { composeStyle } from "../lib/map/style";
  import type { ResolvedTheme } from "../lib/state/types";
  import { withPicker } from "./pickerMap";
  import { chosenOf } from "./pickerSubset";
  import type { PickerAction, PickerResult } from "./pickerHost";

  type Kind = "polygon" | "line" | "point";

  interface Props {
    open: boolean;
    title: string;
    /** the gazetteer client the element reads (the app's, `resolve.ts` `pickerClient()`). */
    client: PlacesClient;
    /** the collections on offer, by slug; the element reads their titles, counts and authorities from the manifest. */
    slugs: readonly string[];
    /** the kinds of place on offer (Summarize: areas only). */
    kinds: readonly Kind[];
    /** the collection shown first (`start` "places"), or the chooser's entry the focus starts on. */
    slug: string;
    /** where the dialog starts: the chooser (default) or the places of `slug`. */
    start?: "chooser" | "places";
    theme: ResolvedTheme;
    /** the colours of a chosen place and of the place under the pointer (the host's map colours). */
    colors: { chosen: string; hover: string };
    /** the collections the main map draws now: the element marks them "drawn". */
    drawn?: readonly string[];
    /** the collection offered when the manifest cannot be read (Summarize: the built-in one). */
    fallback?: LayerLike | null;
    /** the places of a collection, by name; rejects when they cannot be read. */
    loadRows: (slug: string) => Promise<PickRow[]>;
    /** the places chosen when the dialog opens (Summarize: the list's gazetteer places). */
    value?: readonly { id: string; name: string }[];
    /** the places of a collection that are chosen when it is first shown; `rows` is `null` when they could not be
     * read. */
    initial: (slug: string, rows: readonly PickRow[] | null) => Iterable<string>;
    /** the most places the selection may hold (Summarize: what the list has room for). */
    max: number;
    /** what Choose all (no filter) chooses: the places one by one (default; Summarize, whose list holds places), or
     * the whole collection as one entry (`collection`; the Layers panel, where Draw takes a collection whole). */
    chooseAll?: "places" | "collection";
    /** the footer's buttons for the choice as it stands: every collection's choice and the one shown. */
    actions: (results: readonly PickerResult[], shown: PickerResult | null) => PickerAction[];
    /** the choice in every collection the picker showed, the collection it was showing, and the action taken. */
    onapply: (results: PickerResult[], shown: string, action: string) => void;
    onclose: () => void;
  }

  let {
    open,
    title,
    client,
    slugs,
    kinds,
    slug: firstSlug,
    start = "chooser",
    theme,
    colors,
    drawn = [],
    fallback = null,
    loadRows,
    value = [],
    initial,
    max,
    chooseAll = "places",
    actions,
    onapply,
    onclose,
  }: Props = $props();

  // what the element starts with, once: a new client, fallback or value later would reset it
  const startClient = untrack(() => client);
  const startFallback = untrack(() => fallback);
  const startValue = untrack(() => value.map((p) => ({ ...p })));
  const startIds = startValue.map((p) => p.id);
  const startAt = untrack(() => (start === "places" ? firstSlug : null));

  let el: OmPlacePicker | undefined = $state();
  let shown = $state(true);
  let gone = false;

  // ---- the selection, as the element reports it ----

  let sel = $state.raw<string[]>(startIds);
  let chosen = $state.raw<PickedPlace[]>(
    startValue.map((p) => ({ id: p.id, name: p.name, collection: null })),
  );
  /** the element's `selectionByCollection`: the chosen places under the collection each was chosen in */
  let byColl = $state.raw<Record<string, CollectionChoice>>(
    startIds.length ? { "": { all: false, ids: startIds } } : {},
  );
  let view = $state<PlacePickerViewDetail["view"] | null>(null);
  let shownSlug = $state<string | null>(null);
  let offered = $state.raw<PickerCollection[]>([]);

  // ---- the collections the picker showed: their places as this app lists them ----

  interface Visit {
    phase: "loading" | "ready" | "failed";
    rows: PickRow[];
  }
  let visits = $state.raw<Record<string, Visit>>({});

  function put(s: string, v: Visit) {
    visits = { ...visits, [s]: v };
  }

  function visitCollection(s: string) {
    const prior = visits[s];
    if (prior && prior.phase !== "failed") return;
    put(s, { phase: "loading", rows: [] });
    loadRows(s).then(
      (rows) => {
        if (gone) return;
        put(s, { phase: "ready", rows });
        if (!prior) addInitial(s, rows);
      },
      () => {
        if (gone) return;
        put(s, { phase: "failed", rows: [] });
        if (!prior) addInitial(s, null);
      },
    );
  }

  /** the host's first choice in a collection, added to the selection the first time it is shown. */
  function addInitial(s: string, rows: readonly PickRow[] | null) {
    const picker = el;
    if (!picker) return;
    const have = new Set(sel);
    const add = [...initial(s, rows)].filter((id) => !have.has(id));
    if (!add.length) return;
    const names = new Map((rows ?? []).map((r) => [r.id, r.name]));
    picker.value = [...sel, ...add.map((id) => ({ id, name: names.get(id) || id, collection: s }))];
    sel = picker.value;
    chosen = picker.places;
    byColl = picker.selectionByCollection;
  }

  const labelOf = (s: string) => offered.find((c) => c.slug === s)?.label ?? s;

  /**
   * The choice per collection, as the host reads it: each collection the picker listed, its places and the chosen
   * ones (every one when it is chosen whole); then the places chosen outside those lists (a search hit, a collection
   * whose list could not be read), by the collection each was chosen in (the element's `selectionByCollection`), as
   * places not listed; then the places the dialog opened with that are no longer chosen and no list above holds (a
   * chip's ×), as a listed choice of none of them, so they leave.
   */
  const results = $derived.by<PickerResult[]>(() => {
    const on = new Set(sel);
    const out: PickerResult[] = [];
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- read in this derivation only
    const covered = new Set<string>();
    for (const [s, v] of Object.entries(visits)) {
      if (v.phase !== "ready") continue;
      for (const r of v.rows) covered.add(r.id);
      out.push({
        slug: s,
        label: labelOf(s),
        rows: v.rows,
        listed: true,
        selected: chosenOf(
          v.rows.map((r) => r.id),
          on,
          byColl[s]?.all === true,
        ),
      });
    }
    const names = new Map(chosen.map((p) => [p.id, p.name]));
    for (const [s, c] of Object.entries(byColl)) {
      const rows = c.ids
        .filter((id) => !covered.has(id))
        .map((id) => ({ id, name: names.get(id) ?? id, areaKm2: null, bbox: null }));
      if (!rows.length) continue;
      out.push({
        slug: s,
        label: labelOf(s),
        rows,
        listed: false,
        selected: new Set(rows.map((r) => r.id)),
      });
    }
    const dropped = startValue.filter((p) => !on.has(p.id) && !covered.has(p.id));
    if (dropped.length) {
      out.push({
        slug: "",
        label: "",
        rows: dropped.map((p) => ({ id: p.id, name: p.name, areaKm2: null, bbox: null })),
        listed: true,
        selected: new Set(),
      });
    }
    return out;
  });

  const shownResult = $derived(
    view === "places" && shownSlug ? (results.find((r) => r.slug === shownSlug) ?? null) : null,
  );
  const busy = $derived(view === "places" && !!shownSlug && visits[shownSlug]?.phase === "loading");
  const buttons = $derived(actions(results, shownResult));
  // the primary action's reason when it cannot be taken (on a collection's places); a secondary one says its reason
  // on its button's title
  const problem = $derived(
    view === "places" ? (buttons.find((b) => b.primary)?.problem ?? null) : null,
  );
  const notes = $derived(buttons.map((b) => (b.problem ? null : b.note)).filter(Boolean));

  function apply(action: PickerAction) {
    if (action.problem || busy) return;
    onapply(
      results.map((r) => ({ ...r, selected: new Set(r.selected) })),
      shownSlug ?? "",
      action.id,
    );
    shown = false;
  }

  // ---- the place under the pointer: the binding lights it and its row; its name beside the pointer is this app's ----

  let hoverId: string | null = null;
  let tip = $state<{ x: number; y: number; name: string; id: string; left: boolean } | null>(null);

  const nameOf = (id: string) =>
    (shownSlug ? visits[shownSlug]?.rows.find((r) => r.id === id)?.name : null) || id;
  /** is a place of the shown collection chosen: by its id, or with the whole collection */
  const isChosen = (id: string) =>
    sel.includes(id) || (!!shownSlug && sel.includes(wholeEntry(shownSlug)));

  // ---- the element's events ----

  let fitted: string | null = null;

  function onChange(e: Event) {
    const d = (e as CustomEvent<PlacePickerChangeDetail>).detail;
    sel = d.ids;
    chosen = d.places;
    byColl = d.byCollection;
  }

  function onView(e: Event) {
    const d = (e as CustomEvent<PlacePickerViewDetail>).detail;
    view = d.view;
    if (el) offered = el.offered;
    // a new view starts with no place under the pointer (the element drops its hover without an event)
    hoverId = null;
    tip = null;
    if (d.view === "places" && d.collection) {
      const s = d.collection.slug;
      shownSlug = s;
      visitCollection(s);
      mountMapOnce();
      if (d.bounds && fitted !== s && handle) {
        fitted = s;
        handle.flyToBounds(d.bounds, { padding: 28 });
      }
    }
    // the map in the element's slot was hidden on the chooser: it takes its size again
    requestAnimationFrame(() => handle?.map.resize());
  }

  function onHover(e: Event) {
    const d = (e as CustomEvent<PlacePickerHoverDetail>).detail;
    hoverId = d.id;
    if (tip && tip.id !== d.id) tip = null;
  }

  function onShow(e: Event) {
    const d = (e as CustomEvent<PlacePickerShowDetail>).detail;
    handle?.flyToBounds(d.bounds, { padding: d.id ? 48 : 28 });
  }

  $effect(() => {
    const picker = el;
    if (!picker) return;
    picker.addEventListener("om-place-picker-change", onChange);
    picker.addEventListener("om-place-picker-view", onView);
    picker.addEventListener("om-place-picker-hover", onHover);
    picker.addEventListener("om-place-picker-show", onShow);
    // the manifest may have been read (and the chooser drawn) before these listeners were on
    if (picker.offered.length && !picker.collection) {
      offered = picker.offered;
      view = "chooser";
    }
    // the chooser opens with the focus on its start entry (`focus-slug`): the element waits for the manifest and for
    // the Modal's <dialog> to open
    if (untrack(() => start) === "chooser") picker.focus();
    return () => {
      picker.removeEventListener("om-place-picker-change", onChange);
      picker.removeEventListener("om-place-picker-view", onView);
      picker.removeEventListener("om-place-picker-hover", onHover);
      picker.removeEventListener("om-place-picker-show", onShow);
    };
  });

  // ---- the map ----

  let mapEl: HTMLDivElement | undefined = $state();
  let handle = $state.raw<MapHandle | null>(null);
  let binding: PickerMapBinding | null = null;
  let basemapStyle = $state.raw<CartoStyleLike | undefined>(undefined);
  /** the shown collection's source and layers, as the binding hands them for this app's one style */
  let pickerStyle = $state.raw<PickerStyle | null>(null);

  /** the map is made the first time a collection's places are shown (its slot is laid out from then on). */
  function mountMapOnce() {
    if (handle || !mapEl || !el) return;
    const h = createMap(mapEl, {
      theme,
      projection: "mercator",
      camera: { lon: 0, lat: 20, zoom: 0.6 },
    });
    const map = h.map;
    map.dragRotate.disable();
    map.touchZoomRotate.disableRotation();
    // the binding adds no layer and never moves the map: its source and layers go into the style below
    binding = bindPickerMap(el, map, {
      addLayers: false,
      fit: false,
      scheme: schemeOf(theme),
      colors,
      onstyle: (s) => {
        if (!gone) pickerStyle = s;
      },
    });
    // after the binding's own: the hover event of the place under the pointer has been answered by now
    map.on("mousemove", (e) => {
      tip = hoverId
        ? {
            x: e.point.x,
            y: e.point.y,
            name: nameOf(hoverId),
            id: hoverId,
            left: e.point.x > map.getContainer().clientWidth / 2,
          }
        : null;
    });
    map.on("mouseout", () => {
      tip = null;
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
  }

  onMount(() => () => {
    gone = true;
    delete (window as unknown as { __atlasPickerMap?: unknown }).__atlasPickerMap;
    binding?.destroy();
    binding = null;
    handle?.destroy();
    handle = null;
  });

  // the ONE style of the picker's map: the basemap and the shown collection's places, painted by feature state
  $effect(() => {
    const h = handle;
    if (!h) return;
    const base = composeStyle({ theme, projection: "mercator", basemapStyle });
    h.applyStyle(withPicker(base, pickerStyle));
  });

  /** the whole collection framed again (the map's own button; the element has "Show all on the map" too). */
  function showAll() {
    const rows = shownSlug ? visits[shownSlug]?.rows : null;
    const bounds = rows ? unionBounds(rows) : null;
    if (bounds) handle?.flyToBounds(bounds, { padding: 28 });
  }

  const schemeOf = (t: ResolvedTheme) => (t === "paper" ? "light" : "dark");
</script>

<Modal open={open && shown} {title} size="xl" {onclose}>
  <div class="picker" data-testid="place-picker" data-slug={shownSlug} data-view={view}>
    <om-place-picker
      bind:this={el}
      client={startClient}
      value={startValue}
      collections={slugs.join(",")}
      kinds={kinds.join(" ")}
      collection={startAt}
      fallback={startFallback}
      drawn={drawn.join(",")}
      focus-slug={firstSlug}
      group-by="authority"
      choose-all={chooseAll}
      max={String(max)}
      theme={schemeOf(theme)}
    >
      <div slot="map" class="map-wrap">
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
            <span>{tip.id}{isChosen(tip.id) ? " · chosen" : ""}</span>
          </div>
        {/if}
      </div>
      <div slot="actions" class="actions">
        {#each notes as note (note)}
          <p class="note" data-testid="place-picker-note">{note}</p>
        {/each}
        {#if problem}
          <p class="note" role="status" data-testid="place-picker-problem">{problem}</p>
        {/if}
        <div class="buttons">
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
    </om-place-picker>
  </div>
</Modal>

<style>
  .picker {
    font-size: var(--text-sm);
  }
  om-place-picker {
    --om-place-picker-height: min(40rem, calc(100vh - 11rem));
    --om-place-picker-font: inherit;
  }

  .map-wrap {
    position: relative;
    width: 100%;
    height: 100%;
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

  .actions {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: var(--space-1);
    margin-left: auto;
  }
  .note {
    margin: 0;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    text-align: right;
  }
  .buttons {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: var(--space-2);
  }
  .ghost,
  .primary {
    height: 34px;
    padding: 0 var(--space-4);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: none;
    color: var(--text-primary);
    font: inherit;
    font-size: var(--text-sm);
    cursor: pointer;
  }
  .ghost:hover {
    background: var(--fill-control);
  }
  .primary {
    border-color: var(--fill-accent);
    background: var(--fill-accent);
    color: var(--text-on-accent);
    font-weight: 600;
  }
  button:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .ghost:focus-visible,
  .primary:focus-visible,
  .map-tools button:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
  }

  @media (max-width: 720px) {
    om-place-picker {
      --om-place-picker-height: calc(100vh - 9rem);
    }
    .map-tools button {
      width: 28px;
      height: 28px;
    }
    .actions {
      flex: 1 1 100%;
      align-items: stretch;
    }
    .buttons button {
      flex: 1 1 auto;
      min-width: 0;
      padding: 0 var(--space-2);
      white-space: nowrap;
    }
  }
</style>

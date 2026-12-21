<script lang="ts">
  // The place picker dialog: the shared `<om-place-picker>` (`@oceanmetrics/places-ui`, registered by the lazy kit,
  // `pickerKit.ts`) in this app's Modal, with this app's own map in the element's `map` slot and the host's actions
  // in its `actions` slot. The element is the chooser (the collections under their authority), the one search over
  // places and collections, a collection's places as a table and the cap; this file only wires it to the map and to
  // the host. Its selection is place ids; this file hands the host the choice per collection the picker showed
  // (`PickerResult`: the collection's places as listed and the ones chosen), which is what the host's two outcomes
  // (Draw, Summarize these: `pickerHost.ts`) read. Nothing here reads the URL or the gazetteer: the host hands in the
  // gazetteer client, the rows loader, the first choice and its actions, and takes the result.
  //
  // The map is this app's own (`createMap`, one composed style built from the package's source and layers,
  // `pickerMap.ts`; feature states for chosen and hover), so a collection of thousands of places costs a state per
  // chosen place and never a restyle.
  import type {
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
  import { unionBounds } from "@oceanmetrics/places-ui";
  import {
    PICKER_SOURCE_ID,
    hitQueries,
    pickerHitLayerId,
    placeOfFeatures,
    stateChanges,
  } from "@oceanmetrics/places-ui/map";
  import { onMount, untrack } from "svelte";
  import Icon from "../lib/ui/Icon.svelte";
  import Modal from "../lib/ui/Modal.svelte";
  import { createMap, type MapHandle } from "../lib/map/map";
  import { loadBasemapStyle, type CartoStyleLike } from "../lib/map/layers/basemap";
  import { composeStyle } from "../lib/map/style";
  import type { ResolvedTheme } from "../lib/state/types";
  import { withPicker, type PickerMapSpec } from "./pickerMap";
  import type { PickerAction, PickerResult } from "./pickerHost";

  type Kind = "polygon" | "line" | "point";

  interface Props {
    open: boolean;
    title: string;
    /** the gazetteer client the element reads (the app's, `resolve.ts`, through `pickerHost.pickerClientFor`). */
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
    /** a collection's tiles and its own colours at rest, `null` when it has none of ours to draw. */
    mapOf: (slug: string) => { map: PickerMapSpec; paint: { line: string; fill: string } } | null;
    /** the places of a collection, by name; rejects when they cannot be read. */
    loadRows: (slug: string) => Promise<PickRow[]>;
    /** the places chosen when the dialog opens (Summarize: the list's gazetteer places). */
    value?: readonly { id: string; name: string }[];
    /** the places of a collection that are chosen when it is first shown; `rows` is `null` when they could not be
     * read. */
    initial: (slug: string, rows: readonly PickRow[] | null) => Iterable<string>;
    /** the most places the selection may hold (Summarize: what the list has room for). */
    max: number;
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
    mapOf,
    loadRows,
    value = [],
    initial,
    max,
    actions,
    onapply,
    onclose,
  }: Props = $props();

  // what the element starts with, once: a new client or value later would reset it
  const startClient = untrack(() => client);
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
  }

  const labelOf = (s: string) => offered.find((c) => c.slug === s)?.label ?? s;

  /**
   * The choice per collection, as the host reads it: each collection the picker listed, its places and the chosen
   * ones; then the places chosen outside those lists (a search hit, a collection whose list could not be read), by
   * the collection each was chosen in, as places not listed; then the places the dialog opened with that are no
   * longer chosen and no list above holds (a chip's ×), as a listed choice of none of them, so they leave.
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
        selected: new Set(v.rows.filter((r) => on.has(r.id)).map((r) => r.id)),
      });
    }
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- read in this derivation only
    const by = new Map<string, PickRow[]>();
    for (const p of chosen) {
      if (!on.has(p.id) || covered.has(p.id)) continue;
      const k = p.collection ?? "";
      by.set(k, [...(by.get(k) ?? []), { id: p.id, name: p.name, areaKm2: null, bbox: null }]);
    }
    for (const [s, rows] of by) {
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

  // ---- the element's events ----

  let focusedOnce = false;
  let fitted: string | null = null;

  function onChange(e: Event) {
    const d = (e as CustomEvent<PlacePickerChangeDetail>).detail;
    sel = d.ids;
    chosen = d.places;
  }

  function onView(e: Event) {
    const d = (e as CustomEvent<PlacePickerViewDetail>).detail;
    view = d.view;
    if (el) offered = el.offered;
    if (d.view === "places" && d.collection) {
      const s = d.collection.slug;
      shownSlug = s;
      visitCollection(s);
      mountMapOnce();
      if (d.bounds && fitted !== s && handle) {
        fitted = s;
        handle.flyToBounds(d.bounds, { padding: 28 });
      }
    } else {
      setHover(null);
    }
    if (d.view === "chooser") focusStart();
    else if (d.view === "places") focusedOnce = true;
    // the map in the element's slot was hidden on the chooser: it takes its size again
    requestAnimationFrame(() => handle?.map.resize());
  }

  /** the chooser opens with the focus on its entry for `slug` (the collection used last), once. The element has no
   * way to name the entry it starts on, so the entry is focused in its (open) shadow root: its own focus handler
   * then makes it the chooser's tab stop. */
  function focusStart(tries = 20) {
    if (focusedOnce || gone) return;
    const entry = el?.shadowRoot?.querySelector<HTMLElement>(
      `[data-r=chooser] .entry[data-slug="${CSS.escape(untrack(() => firstSlug))}"]`,
    );
    if (!entry) return;
    // the Modal opens its <dialog> (and focuses it) after this component's first effects: until it is open, nothing
    // in it can take the focus, so this tries again on the next frames
    entry.focus();
    if (el?.shadowRoot?.activeElement === entry) {
      focusedOnce = true;
      entry.scrollIntoView?.({ block: "nearest" });
    } else if (tries > 0) requestAnimationFrame(() => focusStart(tries - 1));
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
      if (untrack(() => start) === "chooser") focusStart();
    }
    return () => {
      picker.removeEventListener("om-place-picker-change", onChange);
      picker.removeEventListener("om-place-picker-view", onView);
      picker.removeEventListener("om-place-picker-hover", onHover);
      picker.removeEventListener("om-place-picker-show", onShow);
    };
  });

  // ---- Tab inside the dialog, through the element's shadow tree ----
  // The Modal keeps Tab inside a dialog by its light-DOM controls, so it cannot see the element's own (the search,
  // the table, the chips after the host's buttons): this dialog wraps Tab itself, over every control in the order
  // the browser visits them (the flat tree: shadow roots and slots followed), and keeps the Modal's out of it.

  let wrapEl: HTMLDivElement | undefined = $state();
  const TABBABLE = "button, [href], input, select, textarea, [tabindex]";

  function tabbables(root: Element): HTMLElement[] {
    const out: HTMLElement[] = [];
    const visit = (node: Element) => {
      if (node instanceof HTMLSlotElement) {
        for (const a of node.assignedElements({ flatten: true })) visit(a);
        return;
      }
      if (
        node instanceof HTMLElement &&
        node.matches(TABBABLE) &&
        node.tabIndex >= 0 &&
        !(node as HTMLButtonElement).disabled &&
        (typeof node.checkVisibility !== "function" || node.checkVisibility())
      )
        out.push(node);
      for (const k of node.shadowRoot ? node.shadowRoot.children : node.children) visit(k);
    };
    visit(root);
    return out;
  }

  function deepActive(): Element | null {
    let a = document.activeElement;
    while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement;
    return a;
  }

  function onTab(e: KeyboardEvent) {
    if (e.key !== "Tab") return;
    const dialog = wrapEl?.closest("dialog");
    if (!dialog) return;
    const all = tabbables(dialog);
    if (!all.length) return;
    const active = deepActive();
    // the browser moves the focus; only the two ends wrap
    e.stopPropagation();
    if (!e.shiftKey && active === all[all.length - 1]) {
      e.preventDefault();
      all[0].focus();
    } else if (e.shiftKey && active === all[0]) {
      e.preventDefault();
      all[all.length - 1].focus();
    }
  }

  $effect(() => {
    const dialog = wrapEl?.closest("dialog");
    if (!dialog) return;
    // capture: before the Modal's own listener on the same dialog
    dialog.addEventListener("keydown", onTab, true);
    return () => dialog.removeEventListener("keydown", onTab, true);
  });

  // ---- hover, shared by the table and the map ----

  let hoverId = $state<string | null>(null);
  let tip = $state<{ x: number; y: number; name: string; id: string; left: boolean } | null>(null);

  function setHover(id: string | null) {
    hoverId = id;
    if (id === null) tip = null;
  }

  // ---- the map ----

  let mapEl: HTMLDivElement | undefined = $state();
  let handle = $state.raw<MapHandle | null>(null);
  let basemapStyle = $state.raw<CartoStyleLike | undefined>(undefined);
  /** the feature states the map holds: which collection's source, its chosen places, its hovered place. */
  let appliedSlug: string | null = null;
  let applied: ReadonlySet<string> = new Set();
  let appliedSelection: readonly string[] | null = null;
  let appliedHover: string | null = null;

  const shownMap = $derived(shownSlug ? mapOf(shownSlug) : null);
  const hitLayer = $derived(shownMap ? pickerHitLayerId(shownMap.map.kind) : null);

  function syncStates() {
    const map = handle?.map;
    const spec = shownMap?.map;
    if (!map || !spec || !shownSlug) return;
    const source = map.getSource(PICKER_SOURCE_ID) as { url?: string } | undefined;
    // the style is applied a tick later: until the map's source is this collection's, there is nothing to set
    if (!source || source.url !== `pmtiles://${spec.pmtiles}`) return;
    const at = (id: string) => ({ source: PICKER_SOURCE_ID, sourceLayer: spec.sourceLayer, id });
    if (appliedSlug !== shownSlug) {
      // another collection's source: it starts with no state
      appliedSlug = shownSlug;
      applied = new Set();
      appliedSelection = null;
      appliedHover = null;
    }
    if (appliedSelection !== sel) {
      const next = new Set(sel);
      const { on, off } = stateChanges(applied, next);
      for (const id of off) map.setFeatureState(at(id), { on: false });
      for (const id of on) map.setFeatureState(at(id), { on: true });
      applied = next;
      appliedSelection = sel;
    }
    if (appliedHover !== hoverId) {
      if (appliedHover !== null) map.setFeatureState(at(appliedHover), { hover: false });
      if (hoverId !== null) map.setFeatureState(at(hoverId), { hover: true });
      appliedHover = hoverId;
    }
  }

  function placeAt(point: { x: number; y: number }): { id: string; name: string } | null {
    const map = handle?.map;
    if (!map || !hitLayer || !shownMap || !map.getLayer(hitLayer)) return null;
    // the place under the pointer, else the one within a few pixels of it (`hitQueries`: always an array)
    for (const query of hitQueries(point, shownMap.map.kind)) {
      const place = placeOfFeatures(map.queryRenderedFeatures(query, { layers: [hitLayer] }));
      if (place) return place;
    }
    return null;
  }

  /** the map is made the first time a collection's places are shown (its slot is laid out from then on). */
  function mountMapOnce() {
    if (handle || !mapEl) return;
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
        if (hoverId !== null) el?.hover(null);
        tip = null;
        return;
      }
      const known = shownSlug ? visits[shownSlug]?.rows.find((r) => r.id === place.id) : null;
      tip = {
        x: e.point.x,
        y: e.point.y,
        name: known?.name || place.name || place.id,
        id: place.id,
        left: e.point.x > map.getContainer().clientWidth / 2,
      };
      // the element lights its row (and scrolls it into view) and answers with its hover event
      if (hoverId !== place.id) el?.hover(place.id);
    });
    map.on("mouseout", () => {
      tip = null;
      el?.hover(null);
    });
    map.on("click", (e) => {
      const place = placeAt(e.point);
      if (!place || !el || busy) return;
      // `listed`: a place of the tiles that the collection's list does not hold is not chosen
      el.toggle(place.id, { name: place.name, collection: shownSlug, listed: true });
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
    handle?.destroy();
    handle = null;
  });

  // the ONE style of the picker's map: the basemap and the shown collection's places, painted by feature state
  $effect(() => {
    const h = handle;
    const m = shownMap;
    if (!h) return;
    const base = composeStyle({ theme, projection: "mercator", basemapStyle });
    h.applyStyle(
      withPicker(base, m?.map ?? null, {
        line: m?.paint.line ?? colors.chosen,
        fill: m?.paint.fill ?? colors.chosen,
        chosen: colors.chosen,
        hover: colors.hover,
      }),
    );
  });

  $effect(() => {
    void sel;
    void hoverId;
    void shownMap;
    if (handle) syncStates();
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
  <div
    class="picker"
    bind:this={wrapEl}
    data-testid="place-picker"
    data-slug={shownSlug}
    data-view={view}
  >
    <om-place-picker
      bind:this={el}
      client={startClient}
      value={startValue}
      collections={slugs.join(",")}
      kinds={kinds.join(" ")}
      collection={startAt}
      group-by="authority"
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
            <span>{tip.id}{sel.includes(tip.id) ? " · chosen" : ""}</span>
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

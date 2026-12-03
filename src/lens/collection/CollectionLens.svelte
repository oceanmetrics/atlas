<script lang="ts">
  // The Collections lens' panel: a collection picker (grouped OceanMetrics / MarineSensitivity v7 / v8),
  // one select per dimension of the chosen collection (derived from `cube:dimensions`, so biotrack
  // shows group / season / metric and a density collection shows its own), a credits strip, and the
  // shared layer stack. It renders UI only: the data loading and the map inputs live in
  // `state.svelte.ts` (a lens-level store the shell instantiates whenever the lens is selected, so a
  // collapsed panel never stops the map from painting -- docs/map.md's 0.10.21 rule).
  import LibLayersPanel, {
    type LayersProjectionControl,
    type LayersRowState,
  } from "../../lib/ui/LayersPanel.svelte";
  import Segmented from "../../lib/ui/Segmented.svelte";
  import Select, { type SelectOptionGroup } from "../../lib/ui/Select.svelte";
  import { GROUP_LABEL, GROUP_ORDER } from "../../lib/catalog/load";
  import type { LayerStackEntry, Sel } from "../../lib/state/types";
  import { isPlacesSelectionEmpty } from "../../lib/state/types";
  import { placesFromHash } from "../../places/model";
  import type { SelStore } from "../../lib/state/sel.svelte";
  import type { MapHandle } from "../../lib/map/map";
  import type { LayerGroupId } from "../../lib/map/layerStack";
  import { formatLatLon } from "../../lib/format";
  import { hookSpec } from "../../lib/catalog/hooks";
  import { hasDiagnostics, hasModelContext } from "../../lib/sdm/diagnostics";
  import ProfileView from "./ProfileView.svelte";
  import CellSpeciesPanel from "./CellSpeciesPanel.svelte";
  import RasterCellSpeciesPanel from "./RasterCellSpeciesPanel.svelte";
  import CreditsStrip from "./CreditsStrip.svelte";
  import CollectionOverlayList from "./CollectionOverlayList.svelte";
  import { versionInfoOf } from "../../lib/catalog/versionLinks";
  import { formatCellValue } from "./mapInputs";
  import MstDetails from "./MstDetails.svelte";
  import TaxonField from "./TaxonField.svelte";
  import PlaceLayerList from "../../places/PlaceLayerList.svelte";
  import type { PlaceOverlays } from "../../places/overlays.svelte";
  import type { CollectionLens } from "./state.svelte";
  import type { Component } from "svelte";

  interface Props {
    lens: CollectionLens;
    layerStack: readonly LayerStackEntry[];
    onLayerStackChange: (next: readonly LayerStackEntry[]) => void;
    sel: Sel;
    selStore: SelStore;
    mapHandle: MapHandle | undefined;
    expandedRow?: LayerGroupId | null;
    onExpandedRowChange?: (id: LayerGroupId | null) => void;
    part?: "layers" | "details";
    /** WP4: the gazetteer collections toggled under the "Place layers" row. */
    overlays?: PlaceOverlays;
  }

  let {
    lens,
    layerStack,
    onLayerStackChange,
    sel,
    selStore,
    mapHandle,
    expandedRow,
    onExpandedRowChange,
    part = "layers",
    overlays,
  }: Props = $props();

  // the collection picker: unavailable collections are listed but disabled, so the viewer sees the
  // MarineSensitivity catalog is there even when a part of it cannot be reached right now.
  const collectionGroups = $derived<SelectOptionGroup[]>(
    GROUP_ORDER.map((g) => ({
      label: GROUP_LABEL[g],
      options: lens.entries
        .filter((e) => e.group === g)
        .map((e) => ({
          value: e.id,
          label:
            e.status !== "ok"
              ? `${e.title} (unavailable)`
              : e.group === "unlisted"
                ? `${e.title} (unlisted)`
                : e.title,
          disabled: e.status !== "ok",
        })),
    })).filter((g) => g.options.length > 0),
  );

  function onProjChange(checked: boolean) {
    const proj = checked ? "globe" : "mercator";
    selStore.set({ proj });
    mapHandle?.setProjection(proj);
  }
  const projection = $derived<LayersProjectionControl>({
    checked: sel.proj === "globe",
    onChange: onProjChange,
  });

  const rowState = $derived<Partial<Record<LayerGroupId, LayersRowState>>>({
    "data-places": {
      empty: isPlacesSelectionEmpty(sel.sel, placesFromHash(sel.pl).length),
      hint: "— nothing selected",
    },
  });

  const cell = $derived(lens.cell);
  // a taxon-like selector lists what exists for the current selection; this reverts to every value
  // (each with the reason it is unavailable). Not persisted.
  let showAllTaxa = $state(false);
  // MarineSensitivity: the taxon collections pick a taxon by search; the rest show the collection's
  // own `sdm:source_authority` under the identifiers
  const isTaxonCollection = $derived(lens.mst.ref?.kind === "taxon");
  // a registry-backed taxon collection (AquaMaps native 0.5 degree): the same search, its own index
  const isRegistry = $derived(lens.registry.ref !== null);
  const registryLabel = $derived(
    lens.registry.row
      ? lens.registry.row.commonName
        ? `${lens.registry.row.scientificName} (${lens.registry.row.commonName})`
        : lens.registry.row.scientificName
      : null,
  );
  // `atlas:cell_species`: the species table of a clicked pixel (a raster collection with a tiled cell -> species table)
  const cellSpecies = $derived(hookSpec(lens.entry?.collection, "atlas:cell_species"));
  const cellSpeciesGroups = $derived(
    lens.dims.find((d) => d.key === cellSpecies?.groupDimension)?.values ?? [],
  );
  // the flower's reference ring: the top of the item's own value range (a 0-100 score reads "max 100"); an
  // `atlas:profile` flower without one takes the declared range instead (`ProfileView.svelte`)
  const flowerMax = $derived.by(() => {
    const r = lens.item?.properties?.["atlas:value_range"];
    return Array.isArray(r) && typeof r[1] === "number" ? r[1] : null;
  });
  const valueUnit = $derived.by(() => {
    const u =
      lens.item?.properties?.["sdm:value_unit"] ?? lens.entry?.collection?.["sdm:value_unit"];
    return typeof u === "string" ? u : "";
  });
  // the paired uncertainty surfaces of the Item (`sdm:` roles): the prediction, then one segment each
  const PREDICTION = "";
  const surfaceOptions = $derived([
    { value: PREDICTION, label: "Prediction", title: "The predicted value" },
    ...lens.uncertainty.options.map((o) => ({ value: o.key, label: o.label, title: o.title })),
  ]);
  // the model's diagnostics and predictors (stac-sdm 1.1): a lazy chunk, loaded only for an Item or collection
  // that carries any (`hasDiagnostics`: a data shape, never a hint or an id)
  const showDiagnostics = $derived(hasDiagnostics(lens.item, lens.entry?.collection ?? null));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a lazily loaded component of known props
  let DiagnosticsComp = $state<Component<any> | null>(null);
  $effect(() => {
    if (showDiagnostics && !DiagnosticsComp && part === "details")
      void import("./diagnostics/DiagnosticsPanel.svelte").then(
        (m) => (DiagnosticsComp = m.default),
      );
  });
  // the expert reviews and the limiting areas of the model (`sdm:reviews`, `sdm:areas`): a lazy chunk of its own,
  // loaded only for an Item or collection that carries either
  const showContext = $derived(hasModelContext(lens.item, lens.entry?.collection ?? null));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a lazily loaded component of known props
  let ContextComp = $state<Component<any> | null>(null);
  $effect(() => {
    if (showContext && !ContextComp && part === "details")
      void import("./diagnostics/ModelContext.svelte").then((m) => (ContextComp = m.default));
  });
  // an `h3` collection: the H3 layer's controls and Cell pane, lazy chunks of their own (loaded for such a
  // collection only, so another collection's panel carries none of their bytes)
  const h3 = $derived(lens.h3);
  const h3Spec = $derived(hookSpec(lens.entry?.collection, "h3"));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a lazily loaded component of known props
  let H3ControlsComp = $state<Component<any> | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a lazily loaded component of known props
  let H3CellPaneComp = $state<Component<any> | null>(null);
  $effect(() => {
    if (!h3Spec) return;
    if (!H3ControlsComp && part === "layers")
      void import("./h3/H3Controls.svelte").then((m) => (H3ControlsComp = m.default));
    if (!H3CellPaneComp && part === "details")
      void import("./h3/H3CellPane.svelte").then((m) => (H3CellPaneComp = m.default));
  });
  // the STAC version extension: "Version 2", the versions before and after it
  const versionInfo = $derived(versionInfoOf(lens.entry?.collection));
  const sourceAuthority = $derived.by(() => {
    const a = lens.entry?.collection?.["sdm:source_authority"];
    return typeof a === "string" && a.trim() ? a.trim() : null;
  });
</script>

{#snippet detailsContent()}
  <div class="collection-details" data-testid="collection-details">
    {#if lens.returnTo}
      <!-- after an Atlas link: back to the layer and the view we followed it from (the point comes along) -->
      <button
        type="button"
        class="back"
        data-testid="collection-back"
        onclick={() => lens.goBack()}
      >
        ← Back to {lens.returnTo.label}
      </button>
    {/if}
    {#if lens.entry}
      <p class="collection-title">{lens.entry.title}</p>
    {/if}
    {#if lens.itemTitle && !h3Spec}
      <h3>{lens.itemTitle}</h3>
    {/if}
    {#if h3Spec}
      {#if h3 && H3CellPaneComp}
        <H3CellPaneComp layer={h3} spec={h3Spec} />
      {:else}
        <p role="status">Loading the hexagon layer…</p>
      {/if}
    {:else if cell && lens.entry && cell.collection === lens.entry.id}
      <p data-testid="collection-cell">
        Cell <b>{cell.fid}</b>:
        {cell.value === null ? "no value" : formatCellValue(cell.value)}
      </p>
      {#if lens.siblings.length > 1}
        <ul class="siblings" data-testid="collection-siblings">
          {#each lens.siblings as sib (sib.label)}
            <li class:current={sib.current}>
              <span>{sib.label}</span>
              <b>{sib.value === null ? "no value" : formatCellValue(sib.value)}</b>
            </li>
          {/each}
        </ul>
      {/if}
      <!-- the collection's `atlas:profile` hints: this cell's value across a dimension (its column of each
           sibling Item's values table) -->
      {#each lens.profiles as pv, i (i)}
        <ProfileView
          view={pv}
          place={`Cell ${cell.fid}`}
          range={lens.profileRange}
          {flowerMax}
          unit={valueUnit}
        />
      {/each}
      {#if lens.cellSpecies || lens.speciesPhase !== "idle"}
        {@const cs = lens.cellSpecies}
        <CellSpeciesPanel
          phase={lens.speciesPhase}
          error={lens.speciesError}
          fid={cell.fid}
          season={cs?.season ?? lens.selected.season ?? ""}
          seasonLabel={lens.dims
            .find((d) => d.key === "season")
            ?.values.find((v) => v.value === (cs?.season ?? lens.selected.season))?.label ??
            cs?.season ??
            ""}
          groupLabel={lens.dims
            .find((d) => d.key === "group")
            ?.values.find((v) => v.value === (cs?.group ?? lens.selected.group))?.label ?? "All"}
          list={cs?.list ?? []}
          modeled={cs?.modeled ?? 0}
          share={cs?.share ?? { veryLikely: 0, likely: 0, rest: 100 }}
          stem={lens.entry.id}
        />
      {/if}
      <button type="button" class="clear" onclick={() => lens.clearCell()}>Clear selection</button>
    {:else if lens.point}
      {@const pt = lens.point}
      <p data-testid="collection-point">
        {#if pt.loading}
          Reading the value…
        {:else}
          Value at {pt.lngLat[1].toFixed(3)}, {pt.lngLat[0].toFixed(3)}: <b>{pt.text}</b>
        {/if}
      </p>
      <!-- the collection's profiles of this pixel (`atlas:profile`; `atlas:flower` is the one with the flower
           layout): one value per sibling item across a dimension. The siblings on this file come from the
           click's single point read (lib/catalog/profile.ts) -->
      {#each lens.profiles as pv, i (i)}
        <ProfileView
          view={pv}
          place={formatLatLon(pt.lngLat[1], pt.lngLat[0])}
          range={lens.profileRange}
          {flowerMax}
          unit={valueUnit}
        />
      {/each}
      {#if cellSpecies}
        <!-- the collection's `atlas:cell_species`: the species with habitat in this pixel (one tile read) -->
        <RasterCellSpeciesPanel
          desc={cellSpecies}
          stem={lens.entry?.id ?? "collection"}
          lngLat={pt.lngLat}
          selected={lens.selected}
          composite={hookSpec(lens.entry?.collection, "atlas:flower")?.composite ?? null}
          groups={cellSpeciesGroups}
          map={sel.map ?? mapHandle?.camera()}
          onNavigate={(patch) =>
            lens.followLink({ ...patch, map: patch.map ?? mapHandle?.camera() })}
          autoZoom={lens.autoZoom}
          onAutoZoomChange={(on) => lens.setAutoZoom(on)}
        />
      {/if}
      <button type="button" class="clear" onclick={() => lens.clearCell()}>Clear selection</button>
    {:else}
      <p>
        {lens.mapInputs.raster
          ? "Click the map to see the value at that point."
          : "Click a cell on the map to see its value."}
      </p>
    {/if}
    {#if lens.itemDescription}
      <p class="description">{lens.itemDescription}</p>
    {/if}
    {#if showContext && ContextComp}
      <ContextComp
        item={lens.item}
        collection={lens.entry?.collection ?? null}
        areasShown={lens.areasShown}
        onToggleArea={(key: string, on: boolean) => lens.toggleArea(key, on)}
      />
    {/if}
    {#if showDiagnostics}
      {#if DiagnosticsComp}
        <DiagnosticsComp
          item={lens.item}
          collection={lens.entry?.collection ?? null}
          lngLat={lens.point?.lngLat ?? null}
        />
      {:else}
        <p role="status" class="note">Loading the model diagnostics…</p>
      {/if}
    {/if}
    {#if lens.mst.ref || isRegistry}
      <MstDetails
        facts={lens.taxonFacts}
        source={sourceAuthority}
        onOpenSpecies={isTaxonCollection && lens.mst.taxonKey
          ? () => lens.openInSpecies()
          : undefined}
      />
    {/if}
  </div>
{/snippet}

{#snippet placeLayers()}
  {#if overlays}<PlaceLayerList {overlays} />{/if}
{/snippet}

{#snippet collectionLayers()}
  <CollectionOverlayList {lens} />
{/snippet}

{#if part === "details"}
  {@render detailsContent()}
{:else}
  <LibLayersPanel
    stack={layerStack}
    onChange={onLayerStackChange}
    labelsAboveData={lens.drawsH3}
    {projection}
    {rowState}
    {expandedRow}
    {onExpandedRowChange}
    placeLayers={overlays ? placeLayers : undefined}
    collectionLayers={lens.overlays.length > 0 ? collectionLayers : undefined}
    zoom={{
      disabled: !lens.canZoomToLayer,
      onZoom: () => lens.zoomToLayer(),
      auto: lens.autoZoom,
      onAutoChange: (on) => lens.setAutoZoom(on),
    }}
  >
    {#snippet speciesField()}
      <div class="collection-field" data-testid="collection-field">
        {#if lens.phase === "loading"}
          <p role="status">Loading the catalog…</p>
        {:else if lens.phase === "error"}
          <p class="error" role="alert">
            The catalog could not be loaded ({lens.error?.message ?? "unknown error"}).
            <button type="button" class="retry" onclick={() => lens.reload()}>Retry</button>
          </p>
        {:else if lens.entries.every((e) => e.status !== "ok")}
          <p class="error" role="alert">None of the catalog's collections could be loaded.</p>
        {:else}
          <label class="field">
            <span class="field-label">Collection</span>
            <Select
              label="Collection"
              value={lens.entry?.id ?? ""}
              groups={collectionGroups}
              onchange={(id) => lens.selectCollection(id)}
            />
          </label>

          {#if isTaxonCollection}
            <TaxonField source={lens.mst} />
          {:else if isRegistry}
            <TaxonField source={lens.registry} currentLabel={registryLabel} showUsFilter={false} />
            {#if lens.registry.canSwitchRep}
              <div class="field" data-testid="registry-rep">
                <span class="field-label">Surface</span>
                <Segmented
                  ariaLabel="Surface: native or downscaled"
                  value={lens.registry.rep}
                  options={[
                    {
                      value: "native",
                      label: "Native 0.5°",
                      title: "AquaMaps' own 0.5 degree grid",
                    },
                    {
                      value: "005",
                      label: "Downscaled 0.05° (global)",
                      title:
                        "The same model downscaled to 0.05 degrees, worldwide, by MarineSensitivity (release v8)",
                    },
                  ]}
                  onchange={(v) => lens.registry.setRep(v === "005" ? "005" : "native")}
                />
              </div>
            {/if}
          {/if}

          {#if lens.itemsPhase === "loading"}
            <p role="status">Loading the collection…</p>
          {:else if lens.itemsPhase === "error"}
            <p class="error" role="alert">
              This collection's layers could not be loaded ({lens.itemsError?.message ??
                "unknown"}).
            </p>
          {:else}
            <!-- an h3 collection's controls own its dimensions (the layer list, the indicator, the period) -->
            {#each h3Spec ? [] : lens.dims as dim (dim.key)}
              {@const sel = lens.selectorOptions(dim.key, showAllTaxa)}
              <label class="field">
                <span class="field-label" title={dim.description}>{dim.label}</span>
                <Select
                  label={dim.label}
                  value={lens.selected[dim.key] ?? ""}
                  options={sel.options}
                  onchange={(v) => lens.selectDim(dim.key, v)}
                />
              </label>
              {#if dim.taxon && (sel.hidden > 0 || showAllTaxa)}
                <label class="show-all" data-testid="show-all-taxa">
                  <input type="checkbox" bind:checked={showAllTaxa} />
                  <span>Show all species</span>
                </label>
              {/if}
            {/each}
            {#if lens.uncertainty.options.length > 0 && !h3Spec}
              <!-- the Item's paired uncertainty (assets with role `uncertainty`, stac-sdm 1.1): the prediction
                   or one of them on the map (`unc=`) -->
              <div class="field" data-testid="collection-uncertainty">
                <span class="field-label">Surface</span>
                <Segmented
                  ariaLabel="Surface: the prediction or its uncertainty"
                  value={lens.uncertainty.selected ?? PREDICTION}
                  options={surfaceOptions}
                  onchange={(v) => lens.setUncertainty(v === PREDICTION ? null : v)}
                />
              </div>
            {/if}
            {#if h3Spec}
              {#if h3 && H3ControlsComp}
                <H3ControlsComp layer={h3} spec={h3Spec} />
              {:else}
                <p class="note" role="status">Loading the hexagon layer…</p>
              {/if}
            {:else if lens.notice}
              <p class="note" role="status" data-testid="collection-notice">{lens.notice}</p>
            {:else if lens.itemsPhase === "ready" && !lens.drawable && lens.rangeLoading}
              <p class="note" role="status">Reading the value range…</p>
            {:else if lens.rangeFailed}
              <p class="error" role="alert" data-testid="collection-range-failed">
                The value range could not be read from the tile server, so this layer is not drawn.
              </p>
            {:else if lens.itemsPhase === "ready" && !lens.drawable}
              <p class="note" role="status" data-testid="collection-undrawable">
                This collection's layers cannot be drawn by the Collections lens yet: it publishes
                no hex grid with values and no cloud-optimized GeoTIFF the lens understands.
              </p>
            {:else if lens.valuesLoading}
              <p role="status" class="note">Loading values…</p>
            {:else if lens.valuesError}
              <p class="error" role="alert">
                The values could not be read ({lens.valuesError.message}).
              </p>
            {/if}
          {/if}

          <CreditsStrip credits={lens.credits} version={versionInfo} />
        {/if}
      </div>
    {/snippet}
    {#snippet dataControls()}
      <div class="data-controls" data-testid="collection-data-controls">
        {#if lens.itemTitle}
          <p class="title">{lens.itemTitle}</p>
        {/if}
        {#if lens.itemDescription}
          <p class="note">{lens.itemDescription}</p>
        {/if}
      </div>
    {/snippet}
  </LibLayersPanel>
{/if}

<style>
  .collection-field {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }
  .field-label {
    font-size: var(--text-xs);
    color: var(--text-secondary);
  }
  .show-all {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin: calc(-1 * var(--space-1)) 0 var(--space-2);
    font-size: var(--text-sm);
    color: var(--text-secondary);
    cursor: pointer;
  }
  .show-all input {
    accent-color: var(--border-control);
  }
  .note,
  .description {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--text-secondary);
  }
  .title {
    margin: 0;
    font-size: var(--text-sm);
    font-weight: 700;
  }
  .error {
    margin: 0;
    font-size: var(--text-sm);
  }
  .retry,
  .back,
  .clear {
    margin-left: var(--space-2);
    padding: 0 var(--space-2);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-pill);
    background: var(--fill-control);
    color: var(--text-primary);
    font: inherit;
    font-size: var(--text-xs);
    cursor: pointer;
  }
  .back {
    margin-left: 0;
    align-self: flex-start;
  }
  .data-controls {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }
  .collection-details {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .collection-details h3 {
    margin: 0;
    font-size: var(--text-md);
  }
  .collection-details p {
    margin: 0;
  }
  .collection-title {
    font-size: var(--text-xs);
    color: var(--text-secondary);
  }
  .siblings {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    font-size: var(--text-sm);
  }
  .siblings li {
    display: flex;
    justify-content: space-between;
    color: var(--text-secondary);
  }
  .siblings li.current {
    color: var(--text-primary);
  }
</style>

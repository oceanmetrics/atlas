# CLAUDE.md

Guidance for Claude Code when working in `oceanmetrics/atlas`: **OceanMetrics Atlas**, a static Svelte 5 + Vite +
TypeScript app (no SvelteKit, no client router) that maps species distribution model (SDM) products described by a
STAC catalog, with places from the Ocean Metrics gazetteer. Forked 2026-10-14 from `MarineSensitivity/atlas`
0.10.88 (remote `upstream`); the plan is `~/Github/bbest/notes/om/plans_todo/2026-10-14_oceanmetrics-atlas_plan.md`.
Brand: "OceanMetrics Atlas", supported by MMA and MBON (Neil's BioTrack collections credit NOAA IOOS MBON, SECOORA, NASA and NOAA, and acknowledge the ACT, FACT, iTAG and OTN telemetry networks).

## Where things are

- App: https://oceanmetrics.io/atlas/ (GitHub Pages, `pages.yml`). Catalog + data:
  https://storage.oceanmetrics.io/atlas/ (R2 behind the storage Worker). The AWS S3 bucket is retired: no executed
  code names it (`tests/no-s3.test.ts`, `pipeline/tests/test_no_s3.py`, each with a reasoned allow-list); the app
  (`src/lib/catalog/storage.ts`) and the pipeline (`pipeline/atlas_pipeline/storage.py`) each have ONE storage rule,
  and a URL read out of a published table is moved onto the storage host at read (`onStorage()`, `on_storage()`).
- `pipeline/`: Python (uv) build of the atlas catalog: raw inputs -> GeoParquet + PMTiles + STAC (`stac-sdm`
  extension) staged under `catalog/staging/<collection>/` (git-ignored), published by `pipeline/publish.sh`.
  One pytest per rule, synthetic fixtures. Mirrors `oceanmetrics/places`.
- `src/`: the app. `src/lib/catalog/` loads `catalog.json` -> collections -> items (own and external MST
  collections at https://file.marinesensitivity.org/stac/). `src/lens/collection/` is the generic lens.
- External: MST titiler `https://titiler.marinesensitivity.org` (stock `/cog`), gazetteer
  `https://storage.oceanmetrics.io/gazetteer/` (`index/layers.json`, `<collection>/places.parquet|pmtiles`).
- Platform packages from npm (`oceanmetrics/platform`): `@oceanmetrics/map` (^0.7.0; since 0.20.0 also the data layer's
  `/layers`, `/cmems` and `/compare`, below; ^0.5.2 before: the MapLibre setup, the COG
  provider, the h3 release slot with its tile costs (`stats()`) and `speciesForCell`, and since 0.19.0 the legend's colour
  scale: `src/lib/ui/Legend.svelte` draws `<om-ramp>` from `@oceanmetrics/map/ramp/define`, a lazy import, the scale of the
  places pages and the Dashboards Map too; the histogram goes in its `above` slot, the click in its `marker`, and the Atlas's
  own rules (`legendScale.ts`: no "score"/"value" on the tick) stay here; since 0.23.0 a click or a tap on the bar opens the
  element's own chooser with the palettes (`apal=`, `src/lib/map/atlasPalette.ts`: any palette where the browser draws the
  layer, titiler's four without Reversed; a style's own colours named in the legend's lazy chunk by `nearestPalette.ts`), map
  ^0.10.2), `@oceanmetrics/places` (^0.8.5, the gazetteer client and
  the one place search of every app: one typo forgiven, `searchWithTotal`; called only from
  `src/lib/gazetteer/resolve.ts`, a dynamic import, elsewhere `import type` only, except its `alias` subpath (no imports), read by
  the URL parse through `src/lib/gazetteer/alias.ts`) and `@oceanmetrics/catalog` (^0.6.0: the
  `storage` subpath, the one rule for the storage host, `src/lib/catalog/storage.ts`; the `schemas/*.schema.json` the pipeline's profiles read). No vendored client.
  `@oceanmetrics/engine` (^0.4.0: the data layer's ERDDAP slice, a lazy chunk) and `@oceanmetrics/nav` (^0.7.0: the bar, and
  `/fresh` `reloadOnStaleChunks()`, a static import first in every HTML entry: `main.ts`, `catalog-main.ts`, `report-main.ts`).
- **The data layer** (0.20.0; the oceanmetrics instance, the `dataLayer` capability, `__DATA_LAYER__`): Layers ->
  Environmental layer, a layer from another server drawn with the Atlas's own (README "The data layer"). The visible
  names since 0.21.0 are "Atlas layer" (the lens's own `data-raster` row, "Data" before) and "Environmental layer" (this
  one, "Data layer" before): `ATLAS_LAYER` and `ENV_LAYER` in `src/lib/datalayer/together.ts` (lazy: it imports
  `@oceanmetrics/map/layers`). The static labels that say them (`layerStack.ts`'s row, the download item) type them,
  and `tests/datalayer/together.test.ts` pins them equal. Code names (`dataLayer`, `src/datalayer/`) and link keys stay.
  - Since 0.22.0 it is a row of the stack, `data-env` (`layerStack.ts` `ENV_GROUP`, gated by `__DATA_LAYER__` as
    `data-zones` is by the release): default just under `data-raster` at 0.8 (`ENV_OPACITY`, `defaultOpacity`), not in
    `DATA_RELATIVE_ORDER` (it moves anywhere under the pinned Selection), inserted just under `data-raster` into a
    `layers=` that lacks it. `LayersPanel.svelte` draws its row from the shell's Svelte context (`ENV_ROW`,
    `src/lib/ui/envRow.ts`; `EnvRowContext`: the chosen layer's short name, `open`, and the settings snippet `envBody`),
    so no lens passes it on; the row's checkbox, opacity and ↑ ↓ are the stack's like any row. The codec reads a 0.20 or
    0.21 link's `lpos`/`lop` into the row (`legacyEnvStack`) and never writes them. The legend's and the popup's order
    come from the stack (`envOver`, the store's `over`).
  - The Svelte parts are `src/datalayer/`: the store `store.svelte.ts`, the settings (`DataLayerSection.svelte`, unfolded
    under the row), the layer picker (`LayerPicker.svelte`, 0.22.0: a Popover with `fill` holding a combobox filter over a
    grouped listbox; its rules `src/lib/datalayer/picker.ts` are `@oceanmetrics/places-ui`'s `filterChooser`,
    `chooserOrder` and `stepIn`, the depth uses it too), the stage (swipe, side by side), the URL form, and since 0.21.0 the one legend (`LegendPanel.svelte`: a section per layer, by drawing order, folding; on a
    phone small tabs; `DataLegend.svelte` the environmental section), the value in the click popup (`valuePopup.ts`) and
    their shared state (`ui.svelte.ts`: the tab chosen last, the folds). They are loaded by `loadDataLayer` of
    `virtual:instance-modules`, never imported by the shell. The shell passes the lens's legend to `LegendPanel` as a
    snippet (`lensLegend`, in `legendBody`).
  - The value in the popup joins the click popup the lens opens (any `createPopup` popup with a close button) as one
    section, or opens its own (`dl-own`) where the lens opens none and the layer has a value (`valuePlace`). Copernicus
    Marine reads `CmemsSlot.valueAt`, ERDDAP `GridSlot.cellAt`; the words are `tileCellLines` / `cellWords`
    (`gridValueLines`, `tileValueLines`). Side by side forwards the second map's clicks to the Atlas's map, so the popup
    with both values opens there. Popups sit at z-index 4 in the stage: above the swipe (3), under the legend (5) and the
    sheet. The popup is placed again after it grows (`openPopups` of `src/lib/map/popup.ts`), and the map pans it clear
    of what floats over the map (`clearShift`: on a wide screen the legend panel `.dl-panel`, on a phone the sheet and
    the Legend chip, up or down only). With no room it goes above the legend panel on a wide screen (`dl-over`, z-index
    6, still under the panel region, sheets and dialogs) and scrolls inside on a phone.
  - The plain parts are `src/lib/datalayer/`, which imports no svelte:
    - `link.ts`: the link keys `layer src lvl lt lpal lscale lcmp swipe` (0.20's `lop lpos` are the stack's now). They are
      static, read by the codec; `lscale` is carried as a token there (`scaleToken`) and read with the package's rule by
      `scale.ts` `scaleOf`, so `parseScale` stays off the first load.
    - `scale.ts` (0.23.0): the colour scale `<om-ramp>`'s chooser is handed (`scaleState`: the modes, the link value, the
      context with the place's and the dataset's ranges read through `@oceanmetrics/map/scale/read`, the line under the bar),
      the domain a grid is held to (the store's `held`, the slot's `domain`), Copernicus Marine's server range or custom pair
      (`setRange`). Lazy (the store's chunk). The rules and words are `@oceanmetrics/map/scale`'s; nothing is copied here.
    - `rules.ts`: the places a grid is sliced for, the view's box and stride, the sliced line, the host note, the compare
      by width, the swipe's range.
    - `split.ts`: the side-by-side split and paddings, static.
    - `recorder.ts`: what a slot mounts on.
    - `gridSource.ts`: the engine's slice, a lazy chunk with DuckDB.
    - `urlLayer.ts`: the URL reader, a lazy chunk.
    - `together.ts`: the two names, the legend's order and headings (`envOver`), the tab labels, where a value goes, and
      the popup's lines for a grid cell and a tile.
    - `picker.ts`: the layer picker's groups, filter and keys (lazy).
  - The slot (`cmemsSlot`, or `gridSlot` over the slice) is mounted on the recorder, never on the map. Its sources and
    layers go into the one composed style through `composeStyle`'s `dataLayer` fragment as the role `env` of the
    `data-env` group, so the stack orders, hides and fades them like any group (0.22.0; 0.20's `dataLayerPlace.ts` and
    its lifting of the basemap's boundaries and labels are gone). The slot's own opacity paint is set to 1 first
    (`opaque`), so the row's opacity is the one drawn, not 0.8 times it.
  - A slice's GeoJSON reaches MapLibre's worker as an `omslice://<n>` url (the recorder's protocol; the last 4 kept), so
    the style queue never copies the cells.
  - The swipe's two scissor layers (`@oceanmetrics/map/compare` `swipeScissor`) are the one `addLayer` after load besides
    terra-draw's. They are custom layers, absent from `serialize()`, so the stage re-places them after every applied
    style (`MapHandle.onStyleApplied`).
  - Side by side is a second `createMap` synced by `syncMaps`, made only while it is on, at 900 px wide or more. The
    stage's `--split` halves the open part (`splitStage`), and the shell's padding and the stage measure the stage, not
    the map element.
  - An ERDDAP view slice asks each slab at the stride (`strideUrl`: the engine writes `%5B(lo):1:(hi)%5D`), and keys on
    axes strided from index 0. Its regression test is in `tests/datalayer/rules.test.ts`. Past `MAX_VIEW_STRIDE` (35,
    measured on MUR monthly; re-measure before moving it) the view is held (`viewHeld`, `Sliced` kind `held`: nothing is
    asked of the server) until "Slice anyway" (`store.sliceAnyway()`, that view's region key only).

## Commands

```sh
npm ci; npm run dev            # http://localhost:5173
npm run check; npm test        # svelte-check; vitest (project `logic` = node; `runes` = `*.svelte.test.ts`, the real lens state)
npm run build; npm run size-budget
cd pipeline && uv run --group dev pytest -q
uv run pipeline/build.py build --collection biotrack_indicators
uv run pipeline/build.py build --collection swfsc_cce_becker2020b   # restricted; input = workflows ingest_swfsc_cce.qmd (DONE)
pipeline/publish.sh --only swfsc_cce_becker2020b [--really]       # that collection alone, dry run unless --really
uv run pipeline/build.py aquamaps-registry <registry/v2/registry.parquet>   # stage aquamaps_native/collection.json at that registry version
pipeline/publish.sh --only aquamaps_native [--really]              # that collection.json alone (additive: no registry rewrite, no --delete)
uv run pipeline/build.py build --collection catalog; pipeline/publish.sh --only catalog [--really]   # the root catalog.json alone (additive, no-cache)
```

## CI notes

- The Playwright jobs of `pages.yml` (e2e-engine, e2e-opfs, e2e-obis, analytics-privacy) install their browsers through the composite action
  `.github/actions/playwright`: `actions/cache` on `~/.cache/ms-playwright`, keyed on the OS, the browser list and the
  `@playwright/test` version in `package-lock.json`; a miss runs `playwright install --with-deps`, a hit only `install-deps` (the system
  libraries are not cached). Each job stops after 20 minutes. A new e2e job uses the action and sets `timeout-minutes`.

## Rules carried over from the MST atlas (still enforced by tests and scripts)

- Relative base (`base: "./"`); never an absolute `/assets/` URL. URL is the view: every view state lives in the
  query string or hash, written with `replaceState`, except a change of collection or of the places list (`src/lib/state/historyMode.ts`), which pushes an entry so Back returns to it; `popstate`/`hashchange` re-read the URL into the store. Places use the `g1` codec in the hash; gazetteer places by
  reference use the `p.` token (`docs/gazetteer-places.md`).
- Data origins are formed in exactly one place (`src/lib/catalog/base.ts`), absolute, on the storage host chosen once in `src/lib/catalog/storage.ts` (`onStorage()` moves any storage-host url read from a release table onto it; other hosts pass through).
- Numbers never come from the tile server: values come from Parquet (DuckDB-WASM or hyparquet); a raster Item with
  a `cog_3857` asset is drawn in the browser (`@oceanmetrics/map` `cogSlot` behind the `RasterSource` seam,
  `src/lib/raster/cog.ts`, chosen per Item by `pickCogAssets`), its legend from STAC `statistics`/`histogram`, its
  point read from the 4326 original (`raster/cogPoint.ts`, `pointValue`). Titiler is the fallback for an Item with no
  3857 asset yet (display, `/cog/point`, `/cog/statistics`, behind the same interfaces) and retires in build week 6.
- One MapLibre style, `setStyle(diff: true)`; never `addLayer` piecemeal after load (a `cogSlot` is mounted on a
  recorder and its source and layer go into the composed style; one mounted slot per band of a file, the package's
  `cogHref`, `?b=<atlas:bidx>`).
- Pins: `@duckdb/duckdb-wasm` 1.32.0, `maplibre-gl` ^6.13.0 (the `@oceanmetrics/map` peer range), upload parsers
  pinned; see `package.json` `pinReasons`. `map.ts` calls `@oceanmetrics/map`'s `setupMapLibre` once (worker,
  `pmtiles://`, lazy `cog://`); worker chunks are named `.mjs` (`vite.config.ts`).
- Size budget 452 KB gzip static path (450 until 0.20.0: the data layer and nav's stale-chunk reload, `scripts/size-budget-core.mjs`
  has the bytes) + 150 KB workers; MarineSensitivity 477. Lazy modules stay dynamic imports.
- Every gate ships with a seeded fault that proves it can fail. A bug fix adds a named regression test.
- **The place picker** is `<om-place-picker>` of `@oceanmetrics/places-ui` (npm, ^0.3.1 since 0.16.0; the element since 0.14.0; source in
  `oceanmetrics/platform` `packages/places-ui`; `docs/gazetteer-places.md` "The place picker"): one dialog for the Layers
  panel's Place boundaries ("Add boundaries" opens its chooser, a boundary's count its places; 0.10.0) and Summarize's "Pick
  from gazetteer", in every lens and both instances. "Pick from gazetteer" is `src/places/GazetteerPick.svelte` alone (0.18.0),
  mounted by both Places views (`Places.svelte`, and the Report instance's `ReportPlaces.svelte`, whose old select of
  collections and map-click pick mode, `gazPick.ts` and the `gazetteer` map layer, are deleted; `wiring.test.ts`, seeded
  fault `report-picker-old-select`). The element is the chooser (`group-by="authority"`), the one search over places and collections, the
  table and the cap; this app keeps no copy of it (`tests/placePicker/wiring.test.ts`) and never forks it back: a need the
  package does not meet is a thin adapter here and a platform release there. `src/places/PlacePickerDialog.svelte` puts it
  in the Modal with this app's own map in its `map` slot (`createMap`; since 0.15.0 the package's
  `bindPickerMap` with `addLayers: false, fit: false` only, so it never calls `addLayer` or `fitBounds`: its `onstyle`
  hands the picker's source and layers to `pickerMap.ts` `withPicker`, which folds them into the one composed style, and
  the dialog moves the map itself; `tests/placePicker/wiring.test.ts` holds the gate, seeded fault
  `picker-binding-adds-layers`) and the host's buttons in its `actions` slot, and hands the host the choice per collection
  (`PickerResult`). It ends in Draw (`ov=` with `ovp=` only these / `ovx=` all but these, `overlayUrl.ts`; the subset rules
  are this app's, `src/places/pickerSubset.ts`) or Summarize these (`#pl=`, at most 50 since 0.13.0, `src/places/limits.ts`;
  the element's `max` is the list's room, `placesMax`), worded by `pickerHost.ts` `pickerActions`; the host's own outcome is
  primary. The element reads the gazetteer through this app's client (`resolve.ts` `pickerClient`, which re-bases each row's
  PMTiles url onto the app's data base and passes `searchWithTotal` on, so the search says "8 of 250 places"); since 0.15.0 the package's own `drawn` (the collections drawn, a dashed mark),
  `fallback` (the built-in collection, offered with Try again when the manifest cannot be read) and `focus-slug` (the
  start entry) replace this app's wrappers (places-ui 0.2.0). **A whole collection** (0.16.0): the Layers panel's picker
  has `chooseAll="collection"` (places-ui `choose-all`), so Choose all is one `coll:<slug>` entry and a boundary drawn
  whole opens as it (`pickerHost.ts` `layerInitial`); the dialog counts every listed place of it as chosen
  (`pickerSubset.ts` `chosenOf`), so Draw is `ov=<slug>` with no subset and Summarize these adds what fits. `MAX_PICK`
  stays (a place of it unticked is "all but these", place by place); Summarize's picker keeps `places` (one by one,
  under its 50). The element lays out its map (0.3.1: the pane's height beside the table, a band of 8-12rem on a
  phone); the dialog sets only its height (`--om-place-picker-height`), never the map's.
  The Place boundaries section says in one line what they are (named places from the places gazetteer), then lists only the
  collections that are on (no list of switches), or "None drawn yet.", then "Add boundaries"; each row's swatch opens its style
  (0.11.0: one colour, a ramp, single places, outline, fill; `ovs=`, `overlayStyleUrl.ts`; rules in
  `src/places/overlayStyle*.ts` and `overlayLook.ts`, all lazy, never in the first load). The Layers panel's group is
  "Place boundaries" (display only; 0.18.0, "Boundaries" before): a row that expands like Outlines but on its own (open at
  first, "— N drawn" when closed; chrome, never the URL), mounted through `LayersPanel`'s `placeLayers` snippet by every
  lens (Collections, Scores, Species). The rail's **Summarize** tool (0.9.0; `src/places/SummarizePanel.svelte`) holds the
  Places list and the summary Table as two tabs, the view kept in the `ui=` token (v5, last field) and an old `?tool=table`
  or `t` token opening its Table view (`TABLE_FOLDED`, `src/lib/state/legacy.ts`). Since 0.18.0 both rails have it and no
  instance builds a Table tool (`table` is out of the module table): OceanMetrics' rail is Layers · Details · Summarize,
  MarineSensitivity's Layers · Details · Summarize · Report. An instance with the Report tool hands Summarize its own Places
  view (`ReportPlaces.svelte`: Program Areas, pick mode, each place's results; its footer opens Report), and the Scores lens
  its own Table view (`TablePanel.svelte`: species, the ranked Program Areas, composition), which takes the full stage
  (`toolTakesFullStage`); the Report tool (`ReportPane.svelte`) is the report alone (subject, Open report, recent reports)
  and sends to Summarize to choose places. The Scores lens' tour is its own (`src/lens/scores/tour.ts`, through the lens'
  lazy module). The picker opens on `places.summarize` of `instance.json` when the manifest draws it (`firstPickSlug`;
  `mr_eez` for OceanMetrics, `boem_program_11_draft` (BOEM's Program Areas) for MarineSensitivity). Hosts reach the
  element, the dialog and `src/places/pickerHost.ts` only through `loadPickerKit()` (`src/places/pickerKit.ts`), a
  dynamic import (`tests/placePicker/wiring.test.ts`); never import any of them statically.

## Catalog contract (what pipeline writes and the app reads)

- STAC 1.1 Collections with `stac-sdm` v1.0.0 fields, `sci:citation`/`sci:doi`, `contacts` (PIs, roles),
  `providers` (producer, licensor, processor, host), `license`, `atlas:funders` (list), `describedby` -> README.md
  (methods). `cube:dimensions` lists the selectable dimensions; each Item carries `atlas:dims` (one value per
  dimension) and `atlas:metric` where `sdm:response_type` is `mixed` (multi-species products).
- Hex grids: a collection-level `hex` asset (PMTiles, layer `hex`, id field `FID`, geometry only) and per-item
  `values` Parquet assets (`FID` + value columns, `table:columns`); H3 twins as `h3` Parquet assets with
  `sdm:h3_resolution`. Rasters: COG assets, drawn in the browser from their `cog_3857` asset when they have one,
  else through titiler.
- `atlas:flower {"dimension", "composite"}` on a Collection is the flower hook (`src/lib/catalog/flower.ts`): a raster
  click shows a flower whose petals are the sibling Items across `dimension` for the current other selections, each
  read by its asset's `atlas:bidx` from ONE all-band point read (the 4326 original in the browser, else `/cog/point`), and whose centre is the `composite` Item's
  band (the producer defines it as the mean of the reportable petals). Petals are coloured by the dimension value
  (`FLOWER_COLORS`, else `--cat-other`) and labelled from `cube:dimensions[dimension]["atlas:labels"]`; nodata (a
  masked pixel, the band's `raster:bands` nodata, or a value outside `atlas:value_range`) is an empty slot. Never name
  a collection id in `src/`; the hook is the field.
- `atlas:absent: true` (Item property) marks an Item that has no data by construction (AquaMaps models no seabirds or
  seagrasses): the flower draws its slot empty and the table says `atlas:absent_note`, default "(not in AquaMaps)" --
  absent, never zero. An Item with no `title` is titled by its dimension labels joined with " · ".
- `atlas:cell_species` on a Collection (`src/lib/catalog/cellSpecies.ts`) is the raster cell -> species hook: `layout:
"tiles"`, `tile_deg`, `href_template` (`{tile}`), `grid {ncol,nrow,x0,y0,res}`, `key_column`, `species_column`,
  `lookup_asset` (a Parquet keyed by `lookup_key`, with `scientific_name`, `common_name`, `redlist_code`, `weight`,
  the `group_column` and `share.total_column`), `value_column`/`value_label`/`value_range`, and `links` (a URL
  `column`, or an `href_template` with `same_app: true` for this app's own `?c=..&sp={sp_key}`, which the app turns
  into `rep=005` plus the current `map=`). The lens follows it with `lens.followLink` (not a bare `selStore.set`): the
  clicked point is carried to the new collection and re-read there, `lens.returnTo` remembers the layer and camera for a
  "Back to ..." button (`goBack`), and the camera follows the global auto-zoom preference (the panel's checkbox and the
  Layers panel's "Auto-zoom to layer" are the same `lens.autoZoom`). Rules: `src/lens/collection/returnTo.ts`. Tiles are Parquet sorted by key with small row groups (hyparquet prunes by
  statistics); a missing tile is an empty cell. Hex collections keep the single `cell_species` table of `species.ts`.
- `atlas:overlays` on a Collection (`src/lib/catalog/overlays.ts`) is the collection-overlays hook, a list of
  overlays: `id`, `title`, `asset`, `source_layer`, `geometry` (`point|line|polygon`), `color`, `default`,
  `label_field`, `fields`, `field_labels`, `filter_field`; `asset` a key of `collection.assets` (a PMTiles, href
  relative to the collection.json). Array order
  is the panel order and the draw order, the FIRST entry on top; all draw in one role, `collection-overlay`, at the
  top of `data-raster` (over the Item, under the place layers and the selection). `cov=a,b` says which are on
  (absent = the `default: true` ones, `cov=` = none, unknown ids ignored); a click lists every feature of every
  visible overlay under it, top first, all properties (`fields` first, a listed one the tile lacks as "—"), at most 25,
  with the Item's value line, in ONE card (`lib/map/clickInfo.ts`: a LENS probe; the place layers yield to it).
  `atlas:overlay_filter {field, token}` on an Item: with `covf=1`, an overlay whose `filter_field` is `field` keeps
  the features whose `|`-delimited property holds `|token|` (`layers/collectionOverlays.ts#overlayTokenFilter`).
  The rules, the style parts and the card are the lazy `lens/collection/overlayRuntime.ts`. A point query passes an
  ARRAY: MapLibre reads a plain `{x, y}` as the whole viewport.
- `atlas:overlay_filters` on a Collection (`src/lib/catalog/featureFilters.ts`, `atlas:overlays`' companion): filters
  of the overlays' features, each `{id, title, type, field, overlays}` plus, for `type: "select"`, `options`
  (`value`, `label`, `count?`, `layers?` = taxon-dimension values for "Show model", `dim_value?`) and `follow_dim?`
  (the default follows the Item's `atlas:dims[follow_dim]` to the option with that `dim_value`; none matches = no
  filter), for `type: "range"`, `min`/`max` (inclusive `from`-`to`, default the whole span). A filter applies only to
  the overlays it lists; an overlay's filters (every active one, and the `covf` token) are ANDed
  (`featureFilterState.ts`, `layers/collectionOverlays.ts#composedFilter`). URL: `cff=<id>:<value>;...` (an option's
  value, `all`, or `<from>-<to>`), absent pair = default, reset with `cov`/`covf` on a collection switch.
- The STAC version extension on a Collection: `version`, `deprecated`, and links `predecessor-version` /
  `successor-version` / `latest-version` (`href`, `title`) are the credits strip's "Version" row
  (`src/lib/catalog/versionLinks.ts`); a link to this app (`og.siteUrl` or the page itself) opens in the same tab.
- `rel: "items"` on a Collection links its one-file item index: a GeoJSON FeatureCollection of exactly its Item
  JSONs (the item files' own objects, relative hrefs unchanged). `loadItems` fetches it once and gives each `item`
  link the feature with its id (the link's `id`, else the file's basename) with `atlas:url` = THAT LINK'S URL, so
  `../values.parquet` resolves as from the item file; an item it lacks, or an unreadable index, is fetched on its
  own, with a warning in `failed`.
- Restricted collections live under an unlisted prefix (`atlas-restricted/<ULID>/<name>/` on the storage host) and
  are not linked from `catalog.json`. A reviewer opens one by its share link, `?collection=<url of its
collection.json>`: the ULID folder is the whole secret (the storage Worker serves a file there by its exact path
  without a key and lists nothing), so a ULID is never written in a commit, a fixture, a doc or a log that is
  shared. A link or an href that names the retired S3 bucket is read from the storage host
  (`validateCollectionUrl`, `docOnStorage` in `catalog/load.ts`); the view stays restricted (`catalog/access.ts`).

## Profiles (checked at build time)

`pipeline/atlas_pipeline/profiles.py` validates what the pipeline stages against the platform profiles
(`oceanmetrics/platform` `packages/catalog/schemas`): `atlas-collection` (+ `sdm-dossier` with `sdm:response_type`) per
Collection; `atlas-item`, `sdm-dossier` and, for a `data` COG, `cog` per Item. `cli.check_staging` calls it, so a profile
error fails the build; the old `check_stac_required` checks stay. Schemas: `$OM_SCHEMAS_DIR`, else
`node_modules/@oceanmetrics/catalog/schemas` (after `npm ci`), else the sibling `../platform/packages/catalog/schemas`. A COG Item needs `properties["proj:code"]` and, per data band,
`data_type`, `nodata` (`null` when none) and `statistics`, read from the file at write time. From build week 2 every
published COG Item has two data assets, the 4326 original and `cog_3857` (its EPSG:3857 copy `<stem>_3857.tif`, roles
`["data", "visual"]`), each with its own `proj:code` and checked against `cog` on its own; band `statistics` and
`histogram` come from the full-resolution 4326 original (`cog.band_summary`, never the copy or an overview); overviews
are nearest or mode, never averaging (`pipeline/atlas_pipeline/cog.py`, `pipeline/README.md`; `build.py cog-assets` for
Items written elsewhere).
`jsonschema` is a main dependency; `@oceanmetrics/catalog` is a dependency (the app imports its `storage` subpath), so `npm ci` provides the schemas. The external `tests/fixtures/catalog/mst/` mirrors are not under the profiles. Pipeline
tests are not in CI (run `cd pipeline && uv run --group dev pytest -q`).

## Instances and hooks

- Another instance: copy `instances/oceanmetrics/` to `instances/<id>/` and edit `instance.json` (it must validate
  against `instances/instance.schema.json`; `npm test`), `tokens.css`, `mark.svg` and `assets/`; build with
  `VITE_INSTANCE=<id>` (the brand scripts read the same variable). Never name a brand in `src/`: read `lib/brand/instance.ts`.
- A new renderer hook: its module exports its `atlas:*` name and a `parse(collection) -> spec | null`, and
  `src/lib/catalog/hooks.ts` registers it (the one place that names hook -> module); a plain data field goes in `DATA_FIELDS`.
- What an instance builds is `scripts/instance-modules.mjs` (the instance module table): each lens, tool, page and
  capability (`release`, `seal`) names its modules (`eager` exports or `lazy` loaders), the source paths it `owns`, a
  `markers` string and its `tests`. `virtual:instance-modules` gives the shell each module or `null`; Shell.svelte never
  imports a table-owned module directly (`tests/instance-modules.test.ts`) and guards each instance-only branch with a
  build flag (`__LENS_SCORES__`, `__LENS_COLLECTION__`, `__TOOL_REPORT__`, `__PLACE_SEARCH__`, `__RELEASE__`, `__SEAL__`). A new lens or
  tool: a table entry, a bridge module (`src/lens/<lens>/shell.ts`), its tests listed, and the d.ts in
  `src/vite-env.d.ts`. `check-instance-dist.mjs` (CI, every build) proves the dist carries only its instance's modules.
- Tests run once per instance (`vitest.config.ts`: `logic:<id>`); a module's tests run under an instance that builds it.
  A test of an instance's own strings reads them from the instance (or a per-instance table), never a literal brand.
  `*.mst.test.ts` are the shared modules' tests as MarineSensitivity/atlas wrote them (zones, `out`, the scores keys).
- The Ocean Metrics bar (`@oceanmetrics/nav`, dev decision D7): `instance.json` `nav` is required, `false` or `{ current, items?,
mark?, label?, changes_href? }`; `NAV` (`lib/brand/instance.ts`) is `null` for `false`. `Shell.svelte` renders `<om-nav>` above
  the top bar behind `__NAV__` and registers it with a dynamic `import('@oceanmetrics/nav/define')` (a 4.9 kB lazy chunk), so an
  instance with `nav: false` carries neither element nor chunk (`check-instance-dist.mjs`, the `nav` capability's markers are
  `<om-nav` and `om-nav-search`, never the bare tag: shell.css's `om-nav:not(:defined)` is in every build). The shell grid's
  extra row is `.app:has(> om-nav)`; the bar follows the shell's theme (`theme` attribute). With the place search (`__PLACE_SEARCH__`: Summarize on the rail and `places.search` not false, so not MarineSensitivity)
  the bar has `nosearch` and the top bar's own search finds places (one search, 0.13.0: `src/places/TopPlaceSearch.svelte`, lazy;
  "Search places" on Collections, "Search species and places" on Species); without it the bar's place search goes to the places site.
- **Places and links** (0.13.0): the built-in gazetteer collection is `noaa_sanctuaries` (ids `ONMS:<CODE>`); a link's legacy
  `places` slug and `NMS:<CODE>` ids are read as those by the URL parse (`src/lib/gazetteer/alias.ts`, over
  `@oceanmetrics/places/alias`: `#pl=`, `ov`, `ovp`/`ovx`, `ovs`, `filter=coll:`), and the manifest's `places` row is unlisted
  beside it. `?place=<id>` (repeatable; an instance with the place search) adds and selects a gazetteer place and frames it; it is
  never written back (`src/lib/gazetteer/placeLink.ts`). A selected gazetteer place links to its page in the Places app
  (`placePageUrl`, `<places.site>p/<id>/`). Search hits fold the copies of one place (`foldHits`, the client's `groupHits`).
  A gazetteer place cut at the antimeridian is framed as one place within 1e-3 degrees (`geo/antimeridian.ts` `joinCutParts`
  in `resolveGazPlace`; the client's own test is exact to 1e-6, which missed `BOEM:PA:ALB`) and outlined without the edges its
  parts share on 180 (`outlineWithoutCut`; `selection-line` skips a feature marked `outline: false`), 0.17.0.
- The two instances: `oceanmetrics` (Collections, Species; Layers · Details · Summarize; index, catalog; the data layer; 452/150 KB) and
  `marinesensitivity` (Scores, Species; Layers · Details · Summarize · Report; index, report; the marine-atlas release registry with the access
  gate; the MMA seal; no data layer; 477/150 KB (470 plus 2 for the registry lens's copy assets, then 474, 475, 476 for shared shell code, 477 in
  0.20.0 for nav's stale-chunk reload; CI measures about 0.4 % over a laptop), raised from 0.10.93's 460 because this codebase carries maplibre-gl 6.15 (the
  `@oceanmetrics/map` peer range, about 10 KB gzip over 0.10.93's 6.10) and the shared Place layers). Both build from
  `.github/workflows/build-instance.yml`; MarineSensitivity/atlas calls it at a pinned tag (`docs/mst-thin-repo.md`).

### The release registry (an instance with `release`; moved from MarineSensitivity/atlas, still enforced)

- **Relative base**: the same `dist/` runs under `https://marinesensitivity.org/atlas/` and
  `https://preview.marinesensitivity.org/{ver}/atlas/` (Cloudflare Access scopes by path); never an absolute `/assets/` URL.
- **Version resolution: path beats `?ver=` beats `latest.txt`.** A malformed value is absent, never an error; the label is
  `^v[0-9]+[a-z]?$` (`src/lib/release/version.ts`). What renders is what the access gate allows.
- **Preview mode has exactly one door**: a same-origin `session.json` with `{"preview": true}` (`release/session.ts`), the
  app's only same-origin fetch; a 404, a network error, malformed JSON are public. Never fail open. The public path never
  awaits it.
- **Fail closed**: `versions.json` rows carry `access`; a restricted release is fetched only on a preview session; no row,
  no `access`, an unknown value are not renderable; an unreadable `versions.json` allows only `latest.txt`'s version; a
  denied version falls through to `latest.txt` with `{ver, reason}` on `window.__early.denied` (`release/access.ts`).
- **Registry origins are formed in one place**: `catalog/base.ts#RELEASE_REGISTRY_BASE` (the instance's
  `release.registry`), used by `release/dataBase.ts` and written into the inline script by the build.
- **The inline early-fetch script is a second copy, and a test proves it**: `src/lib/release/earlyFetch.inline.js` (one
  file, written into index.html and report.html at `<!--instance:early-fetch-->`) duplicates
  `release/{version,session,access,dataBase}.ts` because it runs before any bundle parses. `tests/release/access-cases.ts`
  is the one case table: `access.test.ts` drives the modules, `inline-early-fetch.test.ts` runs the script the build
  writes (both pages) in a `node:vm` sandbox. Add a case to the shared table, never to one side.
- The restricted release prefixes and their fixtures stay out of git (the moved tests keep only public v7 fixtures).

## Conventions

2-space indent, snake_case in Python and SQL, camelCase in TypeScript, lowercase comments, `----` section
headings in long files. CHANGELOG.md gets a line for every user-facing change under the version in package.json.

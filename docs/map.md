# `src/lib/map` — the shared map, and what a lens may call

> **Status in OceanMetrics Atlas (WP11, 2026-10-14).** The shared map module (one MapLibre instance, one composed style, `setStyle(diff:true)`) is current. The scores lens, its `mapExtra`/`createScoresLens()` store, Program Areas and the score-raster constants (`SCORE_RASTER_OPACITY`, `OVERLAY_RASTER_OPACITY`) are retired: the Collections lens feeds `composeStyle` a hex grid, a titiler raster or a presence range, and WP4 adds `placeOverlays` (`layers/overlays.ts`).

One MapLibre instance, one composed style, one `setStyle(diff:true)`. The scores lens (atlas-4), the
species lens (atlas-5) and places (atlas-6) all render through this module and none of them touches
MapLibre directly.

## The contract, in one paragraph

A lens **computes `composeStyle()` inputs** — plain data — and hands the result to the map handle. It
never calls `addLayer`, `addSource`, `moveLayer`, `setPaintProperty` or `setStyle`; it never
constructs a `Map`; and it never calls `fitBounds`. If a lens needs something on the map that
`composeStyle` cannot express, the fix is a new input here (with its builder and its unit test), not
a second code path in the lens.

**Where those inputs live: a lens-level store, never panel-only UI (0.10.21).** `Panel.svelte`
renders its children only while `!geometry.collapsed` (desktop; the geometry is remembered per
viewport in `localStorage`, `src/lib/ui/panelGeometry.ts`) — `Sheet.svelte`'s phone body always
renders. Before 0.10.21 the scores lens computed its `composeStyle` contribution (`mapExtra`) inside
an `$effect` in `ScoresLens.svelte`, the panel body itself, written back to Shell.svelte through a
`bind:mapExtra` prop. Collapse the desktop panel on load (a real, reported case) and that component
never mounts at all, so `mapExtra` stays empty forever: the score raster and its floating legend
never paint, even though the map is fully visible. The fix, and the rule for every lens after it:
map inputs are a plain store (`createScoresLens()` in `src/lens/scores/state.svelte.ts`, mirroring
`src/lens/species/state.svelte.ts`) that the shell instantiates whenever the lens is selected
(`sel.lens === "scores"`), independent of which tool/panel is open or collapsed; the panel component
only reads it (a `lens` prop, not a bindable one) and renders UI. `e2e/scores.collapsed-panel.spec.ts`
is the regression gate — a desktop panel collapsed at load still paints the raster and the legend.

## What a lens may call

| call                                             | from                    | what it does                                                    |
| ------------------------------------------------ | ----------------------- | --------------------------------------------------------------- |
| `composeStyle(input)`                            | `map/style.ts`          | the whole style as one object                                   |
| `handle.applyStyle(style)`                       | `map/map.ts`            | the one `setStyle(style, {diff:true})`                          |
| `handle.setProjection("globe"\|"mercator")`      | `map/map.ts`            | the imperative twin of `composeStyle({projection})`             |
| `handle.flyTo(studyArea)`                        | `map/map.ts`            | centre + zoom; never a bbox                                     |
| `handle.camera()` / `handle.resize()`            | `map/map.ts`            | current (rounded) camera; re-measure the container              |
| `handle.flyToBounds(bounds, {padding})`          | `map/map.ts`            | frame an extent in the open area (see "Camera padding" below)   |
| `handle.setPadding(padding, {animate})`          | `map/map.ts`            | the standing padding; the shell's, a lens never calls it        |
| `mapClick(map, lngLat, point, {grid, units})`    | `map/interaction.ts`    | `{lngLat, cellId, zone}`                                        |
| `zoneAtPoint(map, point, units)`                 | `map/interaction.ts`    | hover: the zone under the cursor                                |
| `studyAreaFromBoot(boot, key)`                   | `map/interaction.ts`    | `boot.study_areas[key]`, clamped to `FULL`                      |
| `zoneUnitsFromBoot(boot)` / `zoneLabelsFromBoot` | `map/layers/zones.ts`   | `boot.units[]` → specs; `boot.zones[unit][*].label_pt` → points |
| `titilerTileTemplate(params)`                    | `map/layers/titiler.ts` | the `{z}/{x}/{y}` tile template, rescale verbatim               |
| `zoneLineStyle` / `zoneLabelStyle`               | `map/layers/zones.ts`   | the `zone_style` table, as data                                 |
| `SCORE_RASTER_OPACITY`, `OVERLAY_RASTER_OPACITY` | `map/layers/raster.ts`  | the parity constants (0.6 / 0.55)                               |

`createMap()` itself is called **once**, by the shell. A lens receives the handle.

## `composeStyle` inputs

```ts
composeStyle({
  theme, // "navy" | "paper" -> dark-matter | positron basemap + background
  projection, // "globe" (default) | "mercator"
  basemap, // omit for the theme's own; `null` for none (print)
  zones, // ZoneUnitSpec[]: outline always, `fill` and `labels` optional
  raster, // RasterLayerSpec | null: the score COG / species COG surface
  range, // RangeLayerSpec | null: a species PMTiles presence fill (atlas-5)
  overlays, // RasterLayerSpec[]: e.g. "cells outside Program Areas"
  selection, // SelectionSpec | null: the #ff00aa highlight
  highlight, // HighlightSpec | null: the clicked raster position (ring + cell square), the very top (0.3.2)
  basemapStyle, // override ONLY in a test: skips the network fetch, merges this instead
  layerStack, // R3: the user's layer stack (order + each group's visible/opacity) — see below
});
```

`composeStyle()` is deliberately **synchronous** — see "The basemap is CARTO vector" below for why
it never awaits the basemap fetch inline, and never forces a recompose the moment that fetch
resolves either.

**Adding a source** (bathymetry, OBIS occurrences, a drawn place): add a field to
`ComposeStyleInput`, a pure builder under `map/layers/`, a `LayerRole` in `LAYER_ORDER` at the depth
it belongs, and a unit test for the builder. `orderLayers()` throws on a role the table does not
name, so there is no way to add a layer without deciding where it sits.

**Layer order is declared, bottom to top:** `background · basemap-land · basemap-bathymetry ·
basemap-boundaries · basemap-roads · basemap-labels · raster · range · overlay · choropleth ·
collection-overlay · zone-fill · zone-line · zone-label · selection-fill · selection-line · highlight-line · highlight-ring` (`choropleth` added by M5,
review round 1 — see point 7 below; `collection-overlay` in 0.7.0: a collection's own `atlas:overlays`, one
role at the top of the `data-raster` group, emitted bottom first by `map/layers/collectionOverlays.ts` so the
collection's first entry draws on top). Because the order is a table rather than
a chain of `before` ids, a missing layer removes exactly itself — the v1 failure where one absent
`before_id` cascaded into "a map with nothing but labels" cannot happen here. `range` (atlas-5,
`map/layers/ranges.ts`) is a species PMTiles presence fill, filtered to one `mdl_key` — distinct
from a zone unit's own PMTiles outline even though both register the same `pmtiles://` protocol.

### The layer stack (R3, round-2 plan §5 U4 / `docs/usability.md` §7 R3)

The single "basemap" role above used to be one bucket holding every merged CARTO layer, unmovable —
so CARTO's own place/road labels always painted UNDER the score raster, invisibly. `map/layerStack.ts`
(pure, no MapLibre/Svelte) turns that fixed bucket into five sub-roles (`classifyBasemapLayer`) plus
three data groups (`raster`+`range`+`overlay` folded into `data-raster` — "the lens's data"; the
three zone roles into `data-zones`; the selection pair into `data-places`), each a `LayerGroupId` a
viewer can reorder and dim from the Layers panel (`src/lib/ui/LayersPanel.svelte`, shared by both
lenses — the panel IS the stack, its "Atlas layer" row, "Data" before 0.21.0, expanding into the lens's own
controls). Eight lines:

1. **The model is an ordered `LayerStackEntry[]`** (`{id, visible, opacity}`), bottom-to-top —
   `DEFAULT_LAYER_STACK` is exactly today's rendering (every basemap sub-role still under the
   raster); moving `basemap-labels` above `data-raster` (Ben's example: names over a semi-
   transparent raster) is the new capability, not a change to the default view.
2. **`composeStyle({layerStack})` consumes it two ways**: `rankForStack()` expands the group order
   into the flat `LayerRole` order `orderLayers()` sorts against (background always first,
   unconditionally), and `applyLayerGroupStyling()` overrides a layer's `layout.visibility`/opacity
   paint key(s) from its group's entry — applied uniformly to every layer, basemap or data, in ONE
   pass before the one `orderLayers()`/`setStyle(diff:true)` call. Omitting `layerStack` (every
   pre-R3 caller) is a no-op on both counts — byte-identical output.

   **Basemap rows move only across data rows, never against each other** (review round 1, M1):
   `rankForStack()` assigns ONE shared rank to every CONTIGUOUS run of `basemap-*` groups, whatever
   order the stack lists them in — CARTO's own dark-matter/positron style.json interleaves its
   LAYER TYPES (a boundary line between two land/water fills, a country boundary between roads and
   labels) rather than grouping them by our five sub-roles, so a rank per SUB-ROLE would hoist every
   "land" layer before every "boundaries" layer and scramble that real interleaving. The stable sort
   then falls through to each layer's ORIGINAL CARTO index within a shared-rank run, so reordering
   `basemap-land` past `basemap-boundaries` in the panel changes the STACK MODEL but paints nothing
   differently — only a move that crosses OUT of the contiguous basemap run (past a `data-*` group,
   e.g. Ben's "names above the raster") changes what the run of basemap layers paints relative to.
   `tests/map/style.test.ts`'s "M1: a real CARTO-shaped interleaving is UNCHANGED..." pins this
   against a literal fixture; `docs/parity.html`/`layers.spec.ts` never assert an intra-basemap
   reorder produces a different pixel, because it does not.

3. **`layers=` is the URL key** (`parseLayerStack`/`formatLayerStack`, called from
   `state/codec.ts`): `<id>[:h][:oNN],...`, order = draw order bottom-to-top; `:h` = hidden,
   `:oNN` = opacity NN% (01–99; 100/opacity 1 is the default and is never written); a KNOWN group
   missing from the token is inserted right after the nearest EARLIER `DEFAULT_LAYER_STACK` id that
   IS present (M2 fix, review round 1 — never appended at the array's end/top, which used to bury a
   partial token's own data: `?layers=data-raster:o50` named only the raster, so every other group
   landed ABOVE it and made the raster invisible); an unknown id is dropped; omitted entirely = the
   default stack. `composeStyle` itself gets the same safety net one layer down
   (`normalizeLayerStack`, m10): any group a `layerStack` input omits ENTIRELY (not only
   `parseLayerStack`'s well-formed-but-partial case — a hand-built array bypassing the URL layer
   too) is inserted at its own default position (review round 2 fix — this line used to claim that
   and the code did not yet match it: `normalizeLayerStack` bare-APPENDED every missing group at
   the array's end instead, via the SAME `insertMissingAtDefaultPosition` algorithm as M2 above,
   not a separate one). Both functions also now enforce `data-raster < data-zones < data-places`
   on the groups ALREADY present (`enforceDataOrder`, round 2's other fix) — a URL or hand-built
   stack naming every group but in a violating order used to sail through unrepaired, painting
   Selection under the raster.
4. **`isDefaultLayerStack()`** is the one "is this a deviation?" check both `formatLayerStack` (omit
   the key) and the panel's "Reset layers" button (disabled at the default) share.
5. **Scope note**: "places" (a drawn/picked outline) and the click-driven "selection" ring both draw
   through the SAME `selection-fill`/`selection-line` pair (one GeoJSON source), so they are ONE
   stack row (`data-places`), not two — splitting them needs a second source/layer pair, out of R3's
   scope. `selection-line` skips a feature marked `outline: false` (0.17.0): a place cut at the
   antimeridian is drawn as its polygons (fill only) plus a MultiLineString of its rings without the
   edges its parts share on 180 (`places/model.ts#allGeomPlacesOutline`, `geo/antimeridian.ts`
   `outlineWithoutCut`), so no line runs through `BOEM:PA:ALA` or `ONMS:PMNM` along the cut.
6. **A group's opacity SCALES a layer's existing paint value, never replaces it** (B1, review round
   1, blocker): `applyLayerGroupStyling()` multiplies through `scaleOpacity(existing, k)` — a plain
   number, a legacy `{stops}` function, a zoom `interpolate`/`step` expression, or (falling through)
   wraps an arbitrary expression as `["*", existing, k]`; `k = 1` is a guaranteed no-op (same object
   reference back, so a fully-visible group never rewrites a layer's paint at all). Replacing used to
   paint the B3 invisible query-fill placeholder (`fill-opacity: 0`) VISIBLE the moment its group was
   dimmed, collapse a per-cell `["get","opacity"]` selection expression to one flat number, and make
   the raster non-monotonic (0.6 at 100% slider, 0.95 at 95%).
7. **`data-raster < data-zones < data-places` is a FIXED relative order, and `data-places` is
   PINNED** (M7, review round 1): `moveLayerStackEntry()` rejects (returns the array unchanged) any
   move that would invert that order or place anything at/above `data-places`'s own position, and a
   move attempt starting FROM `data-places` is a no-op outright — Selection stays the topmost row a
   viewer can never bury under Program Areas or the raster by accident. A choropleth FILL with real
   computed stops classifies as role `"choropleth"` (between `overlay` and `zone-fill` in
   `LAYER_ORDER`), mapped to group `data-raster` — "the lens's data" — leaving `data-zones` (labelled
   "Zone outlines") holding only the outline/label roles and B3's invisible query-fill placeholder
   (M5, review round 1: before this, dimming "Program Areas" silently ALSO dimmed a real zone
   choropleth's fill, which is `data-raster`'s content, not `data-zones`'s).
8. **Two round-2 re-check fixes, both about the gap between the MODEL being correct and the app
   actually enforcing it end to end.** The panel's ▲/▼ buttons now disable whenever
   `canMoveLayerStackEntry()` reports the move would be a no-op (M7's own pin/fixed-order rules,
   not just the array boundary `arrIndex === 0`/`length-1`) — before this, Selection's own DOWN
   button (never at the boundary; it sits at the top) stayed enabled and announced a phantom
   "moved to position N" for a move `moveLayerStackEntry` silently rejected. Separately, hiding
   "Zone outlines" (data-zones) no longer hides the invisible query-fill placeholder (role
   `"zone-fill"`, which after M5 is ALWAYS that placeholder): it stays composed and queryable —
   `fill-opacity: 0` already keeps it invisible — so zone click/pick keeps working while the
   outline row is hidden. The mirror case needs no exception: hiding "Atlas layer" (data-raster; "Data" then) in zone
   mode hides a REAL choropleth, which is simply correct (nothing else reads through it the way
   pick-mode depends on the query fill).

### The GEBCO sea floor (the Bathymetry row, 2026-10-23)

Ben 2026-10-22: the GEBCO bathymetric basemap is global and goes everywhere. The `basemap-bathymetry` group, empty since
R3, is now `@oceanmetrics/map`'s sea floor: the colour relief and igor hillshade of the GEBCO 2025 terrain tiers (far
z0-5 under core z0-8 under the sanctuaries' regional tier z9-10), the isobaths gated by zoom, the GEBCO undersea feature
names and the OpenStreetMap land mask, in the theme's look (navy is the dark sea floor, paper the light one).

- **Where it is composed.** `map/layers/gebco.ts#withSeaFloor` runs the package's `composeStyle` on CARTO's style.json
  as fetched, BEFORE `mergeCartoStyle` prefixes the ids, so the package's ids and order hold inside the basemap run
  (the sea, the sea floor, the mask, CARTO's land and roads, the labels). `classifyBasemapLayer` puts the relief, the
  shading, the isobaths and their depth labels in `basemap-bathymetry` (`GEBCO_SEA_FLOOR_RE`, the package's own rule),
  the mask in `basemap-land` and the undersea names in `basemap-labels`. The data draws over the whole basemap run, as
  before. The tiers are read through the storage rule (`store('basemap/')`).
- **Lazy.** `gebco.ts` (the package's composer and its strings) is its own chunk, loaded by
  `layers/basemap.ts#loadSeaFloor` the first time the row is visible (`Shell.svelte`); landing, it recomposes like the
  CARTO style does. Until then, and whenever the row is off, `composeStyle` draws CARTO's own style and no tier is
  fetched (`drawsSeaFloor`). A chunk that fails to load leaves CARTO's style.
- **Per instance.** `instance.json` `defaults.bathymetry` (schema 1.3): `on` (oceanmetrics) shows the sea floor on a
  fresh page; `off` (marinesensitivity, whose look is MMA's) keeps CARTO's own basemap and offers the row as a choice.
  The row is listed and enabled in both (`LAYER_GROUP_IN_PANEL`, `LAYER_GROUP_ENABLED`); its default visibility is
  `defaultVisible`, used by the default stack and by a `layers=` token that leaves the group out. A token is a
  deviation from the instance's default: `basemap-bathymetry:h` on oceanmetrics, `basemap-bathymetry` (visible) on
  marinesensitivity.
- **Dimmed under data.** With a raster, a range, hexagons or the OBIS layer on, the sea floor is drawn at `DATA_DIM`
  (0.5) of its theme default (the package's one `opacity` scales relief, shading and isobaths), so the data reads first.
  The row's slider scales it further: `color-relief-opacity`, and for a hillshade (which has no opacity property)
  `hillshade-exaggeration`.
- **Credit.** The attribution line adds "GEBCO Compilation Group (2025) GEBCO 2025 Grid; IHO-IOC GEBCO Gazetteer of
  Undersea Feature Names" while the sea floor draws (`basemapAttribution`); the land mask's OSM credit is CARTO's line.
- **A Svelte trap.** The shell holds CARTO's style in `$state`, a Proxy, and the package's `structuredClone` refuses
  it; `withSeaFloor` copies it as JSON first and keeps the result per style object (a WeakMap), so a recompose costs
  nothing (`tests/map/seaFloor.test.ts`, the regression case).
- **A no-op move.** Place labels moved down now swaps with the Bathymetry row; two basemap rows side by side share one
  rank (point M1 above), so that move changes no pixel. Bathymetry moves visibly only past a data row.

## Camera padding: the centre sits in the open area (WP13)

The panel (and, on a phone, the sheet) covers part of the stage, so the map's centre, and a globe
at low zoom, is drawn in the middle of what stays open, as in obis-hex. Four pieces:

- **`livePadding(stageW, stageH, chrome, {maximized})`** (`map/livePadding.ts`, pure, one test per rule in
  `tests/map/livePadding.test.ts`) turns the shell's chrome reserve (`chromePadding.ts`) into MapLibre
  padding. Sides: the reserve minus the fit gutter, kept only while the open width stays at or above
  `MIN_OPEN_SHARE = 0.4` of the stage (the larger side is dropped first). Bottom (the phone sheet and the
  rail row under it): kept only while it leaves 0.4 of the height, so a full-height sheet pads nothing. A
  maximized panel (the Table tool) pads nothing. The legend card and chip are not part of it (a legend
  appearing must not move the map). **The top bar is not either**: it is a row above the stage (measured
  at 1280x800 and 390x844, the stage starts at y=48), so `insideStage()` subtracts the part of the 48 px
  reserve that does not overlap the stage, which today is all of it.
- **`Shell.svelte`** applies it through `handle.setPadding()` in one `$effect` that reads `panelGeom`,
  `sheetGeom` and the stage size (a `ResizeObserver` on `#map`). While a pointer is held anywhere the effect
  waits, so a panel or sheet drag does not make the globe chase the pane; it re-runs on release with the
  final geometry (obis-hex re-measures on `pointerup` for the same reason). The handle eases over 250 ms,
  only when the padding differs, marks the move programmatic (the URL never records it), and defers a change
  made during a fly to that fly's `moveend` so it cannot cut a fit short.
- **The first camera is unshifted.** `paddedStudyAreaCenter` used to move the first centre by hand; now the
  study area's own centre is the camera and the estimated live padding (from the same localStorage keys,
  `initialLivePadding()`) is set before the first frame with no easing (`createMap({padding})`), then
  re-measured once on the map's first `load`, also with no easing. The first view therefore shifts once,
  never twice; on the phone the zoom still fits the free area (`symmetricPadding` of the same reserve, so the
  zoom is unchanged and the centre is the box's midpoint). `paddedStudyAreaCenter` stays exported and tested
  but the shell no longer calls it. Consequence: a `?map=` centre is now the point drawn at the middle of the
  open area (it used to be the middle of the whole stage), the same rule as obis-hex.
- **Fits are solved against the padded transform** (`map.ts#solveFit`, behind `flyToBounds`). MapLibre 6.10's
  `cameraForBounds` adds an option padding on top of `transform.padding` (its `availableWidth = width -
(transform.padding + padding)`), so passing the whole reserve would pad twice, and passing only the
  remainder works for a flat map, but its globe branch tests the extent against clip-space limits built
  from the option padding alone while projecting with the padded transform. Measured with the live panel
  open: the phone's BioTrack extent clipped at the left edge and sat under the legend chip (zoom 2.01
  against 2.33 unpadded). `solveFit` instead projects the extent's outline at a candidate camera and
  corrects centre and zoom until the outline fills the free region (`ChromePadding` = the chrome reserve
  from the stage edge, never less than the live padding; a bare number = breathing room inside the open
  area) and is centred in it, for either projection; the camera is restored before it returns. The old
  `cameraForBounds` + `residualFitPadding()` path (the reserve minus the live padding, so just the gutter) is
  kept only for a zero-size container. Never `fitBounds`; the bounds stay continuous (east may exceed 180).

Measured on the BioTrack extent (-97.9, 11.8, -43.9, 56.5) at 1280x800, panel docked left (padding left
472, stage 1280x752, open area x 492..1280 after the 20 px gutter, y 20..732): mercator, outline x 549..1223,
y 20..732 (exactly the gutter at top and bottom, centred on the open area's middle, x 886); globe, x
508..1264, y 20..732. Before this change the same fit on the globe ended at x 539..1149, y 49..758, off the
bottom of the stage. Phone 390x844 (half sheet, padding bottom 452), extent y 20..288 of the 344 px
above the sheet, x centred.

Known MapLibre 6.10 behaviour with a padding on a globe: a whole-canvas `queryRenderedFeatures()` returns
nothing (2 features unpadded, 0 padded, 2 in mercator, verified); point and small-box queries, which are all
the app makes, are unaffected. `e2e/species.smoke.spec.ts` queries a box around the feature for that reason.

## Rules with teeth

- **The basemap is CARTO vector** (`dark-matter-gl-style` / `positron-gl-style`), not raster.
  CARTO's raster endpoint (the two theme-named XYZ tile hosts this file used to point at) started
  answering with an "API KEY REQUIRED" watermark tile (owner report, 2026-09-23); its vector GL
  styles are still keyless. `layers/basemap.ts#loadBasemapStyle(theme)` fetches+caches the real
  style.json once per theme; `style.ts#mergeCartoStyle()` namespaces every one of its
  sources/layers with the `basemap-` prefix (CARTO's own style.json literally has a layer id
  `"background"`, which would otherwise collide with this module's own synthetic background layer)
  and merges them whole into the "basemap" role slot, FIRST in `LAYER_ORDER`. `EMPTY_BASEMAP_STYLE`
  (no sources, no layers — just the synthetic background colour) is the in-memory fallback while a
  theme is still cold or its fetch failed, so the app never blanks. Glyphs are set whenever EITHER
  a zone label OR the basemap's own place/road labels need them (CARTO's real style always carries
  symbol layers; the minimal test fixture may not). `tests/map/no-raster-basemap.test.ts` is the
  source-scan gate that the old raster literals (`dark_all`/`light_all`) never come back.
  - **`composeStyle()` never awaits the fetch; the resolved style is an ordinary reactive input.**
    `layers/basemap.ts#warmBasemapStyles()` warms both themes on mount and reports each one;
    `Shell.svelte` holds them in `$state` and passes the active theme's to `composeStyle()`
    (0.10.20 — between 0.10.11 and 0.10.19 nothing recomposed when the fetch resolved, and a
    style.json landing after the last reactive change meant the basemap NEVER painted). What made
    that extra recompose safe is `map/styleQueue.ts`: **at most one `setStyle` in flight**.
  - **"In flight" ends on the issued style's own `"style.load"`, not on `"idle"` (0.10.22).**
    MapLibre fires `"style.load"` at the end of a diff that changed something (synchronously, inside
    `setStyle`) and when a from-scratch rebuild has loaded; `"idle"` waits for every tile of every
    source AND for the camera to stop. Settling on `"idle"` parked the species raster's style behind
    the basemap-arrival recompose for the whole species camera flight — the bimodal ~1 s regression
    in `e2e/species.timing.spec.ts` (0.10.19 1.3–1.5 s median; 0.10.20/0.10.21 up to 3.2 s). Two
    more rules came with it: a style identical to the one last issued is not issued at all (the
    INACTIVE theme's style.json reporting in recomposes an identical style, whose empty diff fires
    no event), and "may this style be diffed yet?" is a latch set once the map's style has loaded,
    not `isStyleLoaded()` (false while any tile loads). A changed `sprite` is the one part of a
    diff `"style.load"` does not cover (MapLibre fetches it afterwards and never aborts an earlier
    fetch), so a style that changes the sprite AGAIN while the last change loads still waits for
    `"idle"`. `"idle"` and the 4 s fallback remain the backstops. Gates:
    `tests/map/styleQueue.test.ts` ("0.10.22") and `e2e/species.smoke.spec.ts` (basemap tiles hung
    so the map can never go idle: the raster must reach the style before the basemap's 4 s
    fallback could release it); seeded fault `tests/faults/style-settle-on-idle.patch`.
- **Numbers never come from the tile server** (plan D4). `titiler.ts` builds _display_ tiles;
  scores, cell ids and zonal statistics come from Parquet. `tileUrlLeaksStudyArea()` is the gate that
  a study-area key never reaches a URL — the study area is a camera, not a filter.
- **No `fitBounds`, anywhere** — a bbox inverts across the antimeridian (PIS's 67.5° span reads as
  360°). `tests/map/no-fitbounds.test.ts` scans `src/lib/map` and `src/lens` and has its own seeded
  fault.
- **A cell id is arithmetic on `boot.grid`**, never a constant and never `/cog/point`: usa05 and
  global05 disagree about what `cell_id` means.
- **The camera is URL state.** `map.ts` writes it through the caller's `onCamera` (the shell's
  `selStore.set`, i.e. `history.replaceState`), rounded, de-duplicated, debounced 300 ms, and
  **never for a programmatic move** — `flyTo` tags its events `atlasProgrammatic: true`.
- **The MapLibre wiring is `docs/spikes/S2.md`'s verdict**: named imports, `?worker&url` +
  `setWorkerUrl`, `canvasContextAttributes.preserveDrawingBuffer`, `map.resize()` at construction
  (plus a `ResizeObserver` on the container afterwards). Every map spec asserts a **rendered vector
  feature** (`isSourceLoaded()` and `queryRenderedFeatures().length > 0`), because the wrong worker
  wiring paints rasters happily while silently parsing no vector tile at all.

## Testing a lens against the map

`e2e/map-hermetic.ts` has the fixtures: a real 7 KB zones PMTiles archive served with working HTTP
range support, `blockWasm()`, and `BOOT_FIXTURE`. `routeBasemapStyle()` routes the WHOLE CARTO
vector-style chain — a minimal style.json (one `background` layer + one `water` fill, both
themes), its `sources.carto` TileJSON, every `{z}/{x}/{y}.mvt` tile (a real, tippecanoe-built
tile whose "water" layer covers the whole tile, so it paints solid regardless of which tile a
probe lands on), and the sprite (`.json` + `.png`); `routeVariedBasemapStyle()` is the same chain
with a checkerboard "water" fill instead (for a spec whose own assertion is about a CAPTURED map
image needing real pixel variance, e.g. `e2e/report.spec.ts`). `routeGlyphs()` covers the font
range. `e2e/hermetic.ts`'s `routeBucket()` already calls `routeBasemapStyle()` + `routeGlyphs()`
for every shell spec, so no spec reaches the live network by accident; a spec that wants a
distinguishable score-raster pixel still registers its own, later-winning titiler route.

The shell publishes `window.__atlasMap = { handle, composeStyle, inputs() }` for e2e and
`scripts/verify.mjs`: compose a style from `inputs()`, apply it, assert. That is the same sequence a
lens performs, so a spec written against it is testing the real path.

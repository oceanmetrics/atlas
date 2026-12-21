# Gazetteer places in the atlas (the `p.` place_id token)

> **Status in OceanMetrics Atlas (WP11, 2026-10-14).** Current for places by reference (`p.` token), the gazetteer client (`@oceanmetrics/places` from npm since 0.4.1), overlays and summaries. The lines that mention `report.html` and `src/report/gazPlaces.ts` describe the retired Report: OceanMetrics Atlas has no report page, and the Places tool's list, summaries and GeoJSON download replace it.

The atlas can hold a place from the Ocean Metrics places gazetteer **by reference**: the link carries
the gazetteer `place_id`, not the geometry. This note is the contract the `msens` R package mirrors
(the g1 codec is implemented in both; this repo does not touch msens).

## Token grammar (new kind; everything else in `g1` is unchanged)

```
place  = ... | "p." id "." name
id     = percent-encoded UTF-8 of the gazetteer place_id      1..120 encoded chars
name   = percent-encoded UTF-8 display name                   0..60 encoded chars (EMPTY is valid)
```

- `percent-encoded` is exactly the `g1` `name` encoding: unreserved set `A-Za-z0-9_-`, every other UTF-8
  byte as `%XX` with **uppercase** hex. So `:`, space, `.`, `~` are always escaped and the existing
  split rules hold: places split on `~`, a token splits on `.` into **exactly 3** parts.
- `p` is the scheme (like `z`, `g1`, `u`); the middle part is the id and the last is the name. An empty
  name leaves an empty last part (`p.BOEM%3AOCS-P%200562.`).
- Old decoders drop a `p.` token (unknown scheme), which is `decodePlaces`' existing rule for any
  unreadable token, so old readers never fail on a new link; they just lose that place.
- Examples (from `tests/fixtures/place_codec_place_id.json`, hand-written, both directions tested):

  | place_id          | name                 | token                                          |
  | ----------------- | -------------------- | ---------------------------------------------- |
  | `BOEM:OCS-P 0562` | `OCS-P 0562`         | `p.BOEM%3AOCS-P%200562.OCS-P%200562`           |
  | `NMS:CINMS`       | `Channel Islands`    | `p.NMS%3ACINMS.Channel%20Islands`              |
  | `MPAINV:CA-123`   | (empty)              | `p.MPAINV%3ACA-123.`                           |
  | `A.B~C:D`         | `St. George ~ Basin` | `p.A%2EB%7EC%3AD.St%2E%20George%20%7E%20Basin` |

  A hash mixes kinds freely: `z.pa.GAA~p.NMS%3ACINMS.Channel%20Islands~u.My%20area.0123abcd`.

- Invalid (rejected by `decodePlace`, dropped by `decodePlaces`): two parts; empty id; a raw `:` or
  other unescaped character; a truncated `%XX`; id over 120 or name over 60 encoded chars.
- The shared `tests/fixtures/place_codec.json` is **unchanged**; the new kind has its own fixture,
  `tests/fixtures/place_codec_place_id.json`. msens copies it to `inst/fixtures/` when it adds the kind.

## Resolution (what a reader does with the id)

The geometry is fetched at load from the gazetteer tree
(`https://storage.oceanmetrics.io/gazetteer/<collection>/places.parquet`, a `place_id`-filtered read):

1. find the collection: `ONMS:` ids (and a legacy `NMS:` id, read as `ONMS:`) are in `noaa_sanctuaries/`
   (0.13.0; `places/` before); any other authority is found through `index/layers.json`;
2. **unwrap** the antimeridian split. The gazetteer cuts places at +/-180; every MultiPolygon part
   whose longitude centre is west of 0 is shifted by +360 when the place has a part touching +180 and a
   part touching -180, so longitudes run contiguously past 180 (`NMS:PMNM` spans 177.8 .. 199.0). This
   is the atlas's (and g1's) unwrapped convention: g1 stores no wrapped ring. The client tests "touching"
   to 1e-6 degrees; since 0.17.0 the atlas repeats the rule within 1e-3 (`geo/antimeridian.ts`
   `joinCutParts`), for a place cut a little short of the line (`BOEM:PA:ALB`, at +/-179.9998, was two
   parts at the two ends of the map and framed at longitude 0), and sets its cut vertices to 180;
3. analyse `decode(encode(geometry))` like any other place (`analysisGeometry()`).

R: read the same parquet with DuckDB (`bbox` struct pushdown, `WHERE place_id = ?`), apply
`unwrap_polygon()` per part as above, then the existing `place.R` path. The `@oceanmetrics/places`
README has the SQL.

A failed fetch never removes the token: the place stays in the link and the list (a row reading
"couldn't load" with a Retry), a toast says why, and `report.html` leaves that place out and says so.

## What was added in the atlas

- `src/lib/geo/placeCodec.ts`: `GazPlace {kind:"gaz", id, name}`, `p.` encode/decode, `MAX_ID_CHARS`.
- `src/lib/gazetteer/`: `config.ts` (bases, built-in credits; static-safe), `resolve.ts` (lazy: fetch,
  unwrap, manifest, credits) through `@oceanmetrics/places` (see below).
- Pick from gazetteer: since 0.9.0 the Places panel is the first view of the rail's Summarize tool (Places | Table). Since 0.8.0 its button opens the place picker (a dialog with a map
  and a table of one collection; "The place picker" below). Since 0.18.0 the button is
  `src/places/GazetteerPick.svelte` alone, in both Places views: `Places.svelte` and the marinesensitivity
  instance's `ReportPlaces.svelte` (Summarize's Places view there). Its earlier on-map mode (a select of
  collections, their PMTiles drawn by a composeStyle `gazetteer` input and the clicked polygon added,
  `gazPick.ts`, `layers/gazetteer.ts`) is deleted.
- Credits: the gazetteer's `attribution` joins the map credit line (`Shell.svelte`) while a place boundary or a
  gazetteer place is on the map. Source order: the index (`places_index.parquet`) per place, then
  `layers.json`, then a built-in line for the sanctuaries (`noaa_sanctuaries`).
- Report: `src/report/gazPlaces.ts` resolves `p.` places before the report expands them.

## Decisions to know about

- **The client is the npm package.** `@oceanmetrics/places` ^0.7.0 (`oceanmetrics/platform`
  `packages/places`) is a dependency; until atlas 0.4.1 a trimmed copy of 0.1.3 lived in
  `src/lib/gazetteer/vendor/`. Its `search` is the one place search of every app since 0.7.0 (Atlas 0.16.0): the
  places page's ranking, one typo forgiven (`montery` finds Monterey Bay), and `searchWithTotal` for "8 of 250
  places". `resolve.ts` is the one module that calls it (`createClient`, `getPlace`
  with `unwrap` and `slug`, `listLayers`, `creditsFor`, `search`, `searchWithTotal`) and is reached only by dynamic
  `import()`; elsewhere only its types are imported (`import type`, erased), so neither the client nor
  hyparquet enters the static graph (`tests/gazetteer/lazyImports.test.ts`, the size budget). Its
  `hyparquet ^1.30.1` / `hyparquet-compressors ^1.1.1` resolve to the atlas's own exact pins (1.31.3 /
  1.1.2): one copy. Two rules of the client (since 0.5.1) the atlas follows: `listLayers()` leaves out `access: "unlisted"`
  rows, so the picker does not offer them, and the Layers panel lists an unlisted layer only while a
  link (`?ov=`) has it on (hidden from lists, not from a link); raster and derived layers carry
  `pmtiles: null` and are not drawn or offered.
- **Reads go to the bucket URL, not `storage.oceanmetrics.io`.** That host 302s every object request,
  including the CORS preflight a `Range` read triggers, and browsers reject a redirected preflight
  (`OPTIONS .../places.parquet` -> 302, checked 2026-10-08). The same tree on
  `https://s3.us-east-1.amazonaws.com/oceanmetrics.io-public/gazetteer/` answers CORS for `Range`. This
  mirrors how `marine-atlas/` data is read (`src/lib/release/dataBase.ts`). Override with
  `VITE_GAZETTEER_BASE`. URLs inside `layers.json` under the canonical root are re-based the same way.
- **Layer group.** The gazetteer tile layer rides in the Layers panel's "Selection" group (it is a
  picking aid shown beside the selection highlight), under the pink outline.

## WP4: overlays, search, summaries (2026-10-14)

- **Place boundaries** (the place layers; "Place layers" until 0.10.0, "Boundaries" until 0.18.0). `src/places/overlays.ts` (pure model),
  `overlays.svelte.ts` (URL + manifest wiring), `PlaceLayerList.svelte` (the body of the Layers panel's
  "Place boundaries" stack row, `data-overlays`, which expands like Outlines, open at first: one line on what they are,
  then since 0.10.0 one row per collection that is on, `drawnLayers` and `rowCountWords`, or "None drawn yet.", then
  "Add boundaries", which opens the place picker's chooser), `src/lib/map/layers/overlays.ts` (style objects), `overlayInteraction.ts` (hover,
  click, "Add <name> to Places"). The manifest is read with a plain `fetch`
  (`src/lib/gazetteer/manifest.ts`), never through the parquet client, so the overlay list adds nothing
  to the static graph beyond a few KB. `?ov=` grammar: `src/lib/gazetteer/overlayUrl.ts`. The overlays are
  drawn in every lens (WP11; the Scores lens since 0.18.0): `SpeciesLens.svelte` and `ScoresLens.svelte` mount
  `PlaceLayerList` through `LayersPanel`'s `placeLayers` snippet like the Collections lens, and `Shell.svelte` no longer conditions the overlays on
  the lens, so `?ov=` works in either.
- **Which places of a layer** (0.8.0). `ovp=<slug>:<id>,<id>` (only these) and `ovx=<slug>:<id>,<id>` (all
  but these), collections joined by `;`, parsed and written by `overlayUrl.ts` (`parseOvSubsets`,
  `formatOvSubsets`, `chosenOv`; `Sel.ovs`). A slug ends at the first `:`, so ids keep their own colons; `%`,
  `,` and `;` inside an id are percent-escaped; a malformed pair is dropped; a slug named in both keys is
  read from `ovp`; at most `MAX_SUBSET_IDS` (100) ids a collection. The overlay's layers then carry one
  filter on `place_id` (`lib/map/layers/overlays.ts` `overlayFilter`); a link without the keys has no
  filter, so it draws as before. A subset is kept while its collection is off.
- **The style of a collection** (0.11.0). `ovs=[v1;]<slug>:<token>,<token>;...` (`Sel.ovStyle`, carried raw by the
  codec; parsed and written by `src/lib/gazetteer/overlayStyleUrl.ts`, a lazy module): `c<hex6>` one colour,
  `r<okabe|viridis|cividis|magma|spectral_r>` a ramp, `w2|w3` medium or thick outline, `f0|f2` no or medium fill,
  `p<hex6><escaped id>` a place in its own colour (at most `MAX_PLACE_COLORS`, 20). The rules are plain TypeScript:
  `src/places/overlayStyle.ts` (`resolveStyle`, `defaultColorAt`, the paint expressions, `RAMP_MAX_PLACES` 1,000),
  `overlayLook.ts` (ramp colours by A to Z name over the whole collection, read with `listCollectionPlaces`; words,
  swatches, refusals), `overlayStyleEdit.ts` (the editor's gestures); `overlayStyleRuntime.ts` is the lazy chunk
  `overlays.svelte.ts` loads with the manifest, and `OverlayStyleEditor.svelte` opens from the row's swatch. The
  first collection drawn keeps the manifest's colours; later ones take the Okabe-Ito palette by position
  (`src/lib/raster/categorical.ts`, exempt from the ramp wiring gate by path). Per-place colours are a `match` on
  `place_id`, the only id the tiles carry (`place_id`, `name`, `place_type`, `status`, `status_date`, `source_id`,
  `component`; no numeric feature id), which is why both caps exist.
- **Search.** `searchGazetteer()` (`resolve.ts`, lazy) wraps the client's `search()`: areas only,
  one hit per place_id. A `p.` token carries the id alone, so an id that lives in two collections
  resolves to the first by authority order (the same lease in both BOEM layers: the same polygon).
  Since 0.13.0 the copies of one place (one `group_id`: Florida Keys is in seven collections) fold into
  one hit (`foldHits`, the client's `groupHits`), the sanctuary collection's copy shown and the others
  listed as "Also in N other collections" by title; a legacy `places` row is read as its `ONMS:` row.
- **Old links** (0.13.0). The sanctuaries moved from `places` (`NMS:<CODE>`) to `noaa_sanctuaries`
  (`ONMS:<CODE>`); `src/lib/gazetteer/alias.ts` (over `@oceanmetrics/places/alias`) rewrites a link's
  `#pl=` tokens, `ov`, `ovp`/`ovx`, `ovs` and `filter=coll:` at parse, so an old link opens the same
  places and is written back canonical. The manifest's `places` row is unlisted beside `noaa_sanctuaries`.
- **Links in and out** (0.13.0, OceanMetrics). `?place=<id>` (repeatable) adds the gazetteer place
  (by reference, a legacy id made canonical), selects it, opens Summarize and frames it once read
  (unless the link has `map=`); the key is never written back (`placeLink.ts`). A selected gazetteer
  place's row links to `https://oceanmetrics.io/places/p/<id>/` (`config.ts#placePageUrl`).
- **Summaries.** `summary.ts` (pure), `summary.svelte.ts` (wiring), `hex_centroids` read by
  `lib/catalog/centroids.ts`, point-in-polygon in `lib/geo/pip.ts`, raster statistics in
  `lib/raster/statistics.ts`. DuckDB-WASM is not involved: the centroid table and the item's value
  column are both read with hyparquet and joined in memory.
- **Raster statistics (live 2026-10-14).** titiler-v8 now allows POST in its CORS preflight, so
  `/cog/statistics` answers a browser: a place over a raster item shows pixels, mean, min, max as
  "display-grid statistics", on the band the map draws (`bidx`).
- **Layer info dialog (WP11).** The "i" button of a place-layer row (`PlaceLayerList.svelte`) opens
  `LayerInfoModal.svelte`: `lib/gazetteer/layerInfo.ts` reads `<root>/<slug>/collection.json` (the canonical
  host, then the path-style bucket URL, cached per slug) and `layerInfoModel` merges it with the manifest
  row (tested against the published `gebco_undersea` and `boem_wind_planning_rescinded` collections,
  `tests/fixtures/gazetteer/`). The places site's layer page is `https://oceanmetrics.io/places/l/<slug>`.

## The place picker (0.8.0)

One dialog, opened from the Layers panel's Place boundaries ("Add boundaries": its chooser; a boundary's count: that
collection's places) and from Summarize's "Pick from gazetteer" (its chooser of areas). Since 0.10.0 it ends in
one of two actions worded by `pickerHost.ts` `pickerActions`: **Draw** (`drawChoice`: nothing ticked is every
place; the collection becomes `ov` with `ovp`/`ovx`) and **Summarize these** (`applyToPlaces`: the ticked places
added to `#pl=` within 50, `notFit` counted; from Summarize a place unticked leaves the list). The host's own
outcome is the primary button. The chooser (the element's `group-by="authority"`: `authorityGroups`,
`authorityLabel`) groups the collections by the manifest's `authority` and opens on the collection used last by
either host (`lastPick`), else `places.summarize`, else the first (`firstPickSlug`). A manifest row with
`"download": false` (Marine Regions) is drawn and read like any other; its About dialog links its `source_link`,
never its files (`layerInfo.ts` `downloadable`).

- **The picker is `@oceanmetrics/places-ui`** (0.14.0; before, `src/lib/placePicker/`, which the package was lifted
  from): `<om-place-picker>`, a framework-free custom element. Its rules (the table: sort, the filter by name or id, pages
  of 100, the frame of a collection across the antimeridian, the words of the buttons; the selection: toggle, Choose all
  under a cap; the chooser's search, keys and words; the map's source and layers, chosen and hovered by feature state;
  the search folded by place, `hitWords`) are the package's, and `tests/placePicker/` holds the package to what the Atlas
  said. This app's own rules stay here: `src/places/pickerSubset.ts` (the subset a choice makes: the shorter of "only
  these" and "all but these", and the words "3 of 18"), `pickerHost.ts` (the two outcomes, the cap of the list, the
  collection used last), `pickerMap.ts` (`withPicker`: the package's source and layers in this app's one composed style).
- **`PlacePickerDialog.svelte` only wires the element** (places-ui 0.3.1 since 0.16.0; the element lays out its map:
  beside the table it is the pane's height and the table scrolls in its own box with the pager in view, on a phone a
  band of 8rem to 12rem above the table in a pane that scrolls; the dialog sets the picker's height,
  `--om-place-picker-height`, never the map's): the shared `Modal` (dialog role,
  Escape, focus back to the opener; its Tab trap wraps on its first and last light-DOM controls, the close button and the
  host's last button, which the element puts after its chips), its own map in the element's `map` slot through
  `createMap` and `composeStyle` + `withPicker` (one style, `applyStyle`), kept in step with the element by the package's
  `bindPickerMap` with `addLayers: false` (its source and layers come through `onstyle` into that style) and `fit: false`
  (the dialog frames with `flyToBounds`), and the host's buttons in its `actions` slot. The element starts on
  `focus-slug` (`focus()`), marks the collections the map draws (`drawn`) and offers the host's `fallback` when the
  manifest cannot be read; the name beside the pointer is this app's. It reads no URL and no gazetteer: the host hands
  it the gazetteer client, the collections on offer, the rows loader, the first choice, where to start (chooser or
  places) and its actions, and gets the choice per collection back with the action taken.
- **The hosts** (`PlaceLayerList.svelte`, `Places.svelte`) load the element, the dialog and their own rules
  (`src/places/pickerHost.ts`: what Apply means for a layer and for the list, the words of the toast) as one lazy kit
  (`src/places/pickerKit.ts`), on the first open: nothing of the picker is in the static graph
  (`tests/placePicker/wiring.test.ts`). The element and the app share one gazetteer client (`resolve.ts`
  `pickerClient`, which re-bases a row's PMTiles onto the data base, as the Layers panel's, and passes the search's
  total on, so the picker's search says "8 of 250 places"), so the manifest and the index (one GET) are read once for
  both; the rows of a collection the dialog hands the host come from `listCollectionPlaces()`.
- **A whole collection is one entry in the Layers panel's picker** (0.16.0): Draw takes a collection whole (`ov=<slug>`
  with no `ovp=`/`ovx=`), so its Choose all chooses `coll:<slug>` (`chooseAll="collection"`, places-ui's
  `choose-all`), one chip ("All 285 of Exclusive Economic Zones"), and a boundary drawn whole opens as that entry
  (`layerInitial`); the map lights every place of it (places-ui 0.3.0). The dialog counts every listed place of a whole
  collection as chosen (`pickerSubset.ts` `chosenOf`), so Draw says "Draw all 285" and Summarize these adds what fits.
  Unticking a place of it sets the collection place by place again, all but that one (`ovx`), which is why the cap
  stays `MAX_PICK`. Summarize's picker keeps choosing places one by one under its cap of 50 (`src/places/limits.ts`).
- **A large collection** (ProtectedSeas, 13,061 places): the table shows 100 rows a page and the map
  draws the collection's own PMTiles, the same tiles the layer draws, so nothing is loaded per place. A
  choice that neither list can say in 100 ids is refused in the dialog with its reason.
- **End to end**: `e2e/places.picker.spec.ts` on the synthetic tree of `tests/fixtures/picker/`.

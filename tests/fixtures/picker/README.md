# Place picker fixtures

A small synthetic gazetteer tree for the place picker (`<om-place-picker>` in `src/places/PlacePickerDialog.svelte`): two collections of
rectangles that stand for no real place.

- `fx_picker/places.geojson` (5 areas, ids `FXP:*`) and `fx_other/places.geojson` (2 areas, ids `FXO:*`):
  the sources, each feature with `place_id` and `name`.
- `fx_picker/places.pmtiles`, `fx_other/places.pmtiles`: the tiles, layer named after the collection.
- `index/places_index.parquet`: one row per place with the live index columns the client reads
  (`place_id`, `name`, `authority`, `place_type`, `geom_type`, `collection`, `bbox`, `centroid_lon`,
  `centroid_lat`, `area_km2`).
- `index/layers.json`: the manifest rows of the two collections.

Used by `tests/gazetteer/resolve.test.ts` (the real client over local HTTP) and `e2e/places.picker.spec.ts`
(the same files under the gazetteer's own URLs).

## Rebuild

From this folder:

```sh
for c in fx_picker fx_other; do
  tippecanoe -q -o $c/places.pmtiles -l $c -Z0 -z5 --no-tile-compression --force $c/places.geojson
done
duckdb < index/build.sql
```

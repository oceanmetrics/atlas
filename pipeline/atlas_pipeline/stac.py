"""STAC 1.1 writers for the atlas catalog: collections, items and the root catalog (stac-sdm v1.1.0)."""

from __future__ import annotations

import datetime
import hashlib
import json
import os
import re
from pathlib import Path

from . import biotrack as bt
from . import sdm, storage

STAC_VERSION = "1.1.0"

EXT = {
  # stac-sdm 1.1.0, https://oceanmetrics.io/stac-sdm/v1.1.0/schema.json: every Item and Collection names it
  "sdm":        sdm.IDENTIFIER,
  "scientific": "https://stac-extensions.github.io/scientific/v1.0.0/schema.json",
  "table":      "https://stac-extensions.github.io/table/v1.2.0/schema.json",
  "datacube":   "https://stac-extensions.github.io/datacube/v2.2.0/schema.json",
  "web_map":    "https://stac-extensions.github.io/web-map-links/v1.3.0/schema.json",
  "contacts":   "https://stac-extensions.github.io/contacts/v0.1.1/schema.json",
  "version":    "https://stac-extensions.github.io/version/v1.2.0/schema.json",
  "file":       "https://stac-extensions.github.io/file/v2.1.0/schema.json",
  "portolan":   "https://schemas.portolan-sdi.org/portolan/v0.2.0/schema.json",
  "raster":     "https://stac-extensions.github.io/raster/v1.1.0/schema.json",
  "projection": "https://stac-extensions.github.io/projection/v2.0.0/schema.json",
}
SOURCE_URL = "https://marinebon.org/"   # producer's public page; the raw files came from T. Couto by Google Drive

# ---- credits (citation and contacts from T. Couto 2026-10-16; license, funders and acknowledgement from Neil
# Hammerschlag 2026-10-23) ----

LICENSE = "CC-BY-4.0"
CITATION = ("Couto, T. B. A., Zulian, V., D'Antonio, B., ... & Hammerschlag, N. (under review). Unlocking the "
            "potential of acoustic telemetry to scale up marine biodiversity assessment. Frontiers in Ecology and "
            "the Environment.")
# full author list (T. Couto, 2026-10-16); the short form above is the one he suggested for the collection
CITATION_FULL = (
  "Couto, T. B. A., Zulian, V., D'Antonio, B., Ajemian, M., Aoki, D. M., Bopp, J., Buckel, J. A., Brundage, H. M. "
  "III, Cook, G. S., Dance, M. A., Doser, J., Drymon, J. M., Dureuil, M., Ellis, R. D., Fox, A. G., Fuentes, "
  "M. M. P. B., Gahagan, B., Gallagher, A. J., Gallagher, R. M., Gibson-Banks, K., Grothues, T. M., Guertin, "
  "J. R., Guttridge, T. L., Hale, E. A., Harborne, A. R., Heim, V., Hilton, E. J., Hoffman, W. S., Ingram, E. C., "
  "Lidgard, D., Lowerre-Barbieri, S. K., Massie, J. A., McGarigal, C., McGrath, P. E., Morley, D., "
  "Muller-Karger, F. E., Naisbett-Jones, L. C., Ogburn, M. B., O'Donnell, P. M., Otis, D., Papastamatiou, Y., "
  "Pate, J. H., Perrault, J. R., Powers, S., Price, C. S., Pye, J. D., Rehage, J. S., Rider, M. J., Rooker, J. R., "
  "Roday, R. E., Rudershausen, P. J., Sasso, C. R., Savoy, T., Murray, T., Shillinger, G. L., Smukall, M. J., "
  "Streich, M. K., Stunz, G. W., TinHan, T. C., van Zinnicq Bergmann, M., Wells, R. J. D., Whoriskey, F. G., "
  "Wunder, C., Young, J., & Hammerschlag, N. (under review). Unlocking the potential of acoustic telemetry to "
  "scale up marine biodiversity assessment. Frontiers in Ecology and the Environment.")
FUNDERS = ["NOAA IOOS MBON", "SECOORA", "NASA", "NOAA"]
ACKNOWLEDGEMENT = ("This work was made possible through the data sharing via the ACT, FACT, iTAG and OTN "
                   "telemetry networks.")
VERSION = "2025.05"
OBS_START, OBS_END = "2000-01-01T00:00:00Z", "2023-12-31T23:59:59Z"

CONTACTS = [
  {"name": "Neil Hammerschlag", "organization": "Shark Research Foundation / MBON BioTrack",
   "position": "Principal investigator",
   "emails": [{"value": "drneilhammer@sharkresearch.org"}], "roles": ["principal investigator"]},
  {"name": "Thiago B. A. Couto", "organization": "University of East Anglia",
   "position": "Author",
   "emails": [{"value": "t.couto@uea.ac.uk"}], "roles": ["author"]},
  {"name": "Viviane Zulian", "organization": "Universidade Federal de Santa Catarina",
   "position": "Author",
   "emails": [{"value": "zulian.vi@gmail.com"}], "roles": ["author"]},
]
PROVIDERS = [
  {"name": "MBON BioTrack", "roles": ["producer"], "url": "https://marinebon.org/"},
  {"name": "OceanMetrics", "roles": ["processor", "host"], "url": "https://oceanmetrics.io"},
]

PREDICTORS = ["depth", "sea surface temperature", "chlorophyll", "total suspended matter", "sea surface height"]

INDICATOR_METHOD = (
  "Derived merge of per-species integrated spatial occupancy models (spOccupancy, acoustic telemetry + OBIS "
  "records) over 66 species in 27,841 10-km hexagonal cells, per season (summer = May-Aug, winter = Nov-Feb). "
  "Richness = sum of the latent occupancy states (z) across species in a cell, averaged over 1,000 retained "
  "model iterations; ecoregion-weighted richness (the public "
  "richness metric) = cell richness divided by the maximum mean richness of its ecoregion (11 ecoregions). "
  "Cumulative uncertainty = sum of per-species standard deviations, scaled and ecoregion-weighted likewise "
  "(the public uncertainty metric). Groups: all, fish, ray, redlisted, shark, turtle.")
SPECIES_METHOD = "integrated spatial occupancy model, spOccupancy"

# sdm:areas of both BioTrack collections: the hexagon grid is the models' study area (fid.geojson, T. Couto's method
# description: "10-km hexagonal cells covering the US Atlantic, the Gulf of Mexico, and the Caribbean"), and every
# surface holds values on its cells only. The cells are the `hex` asset of the Collection and of each Item.
BIOTRACK_AREA = {
  "roles": ["mask"],
  "title": "MBON BioTrack model grid: 10 km hexagons over the US Atlantic, the Gulf of Mexico and the Caribbean",
  "description": (
    "Detection histories were built and the occupancy models fitted across this grid of 10-km hexagonal cells; "
    "every surface holds values on these cells only, so a place outside the grid was not modelled, which is not "
    "the same as unsuitable. The cells are the `hex` asset (PMTiles, layer `hex`, feature id `FID`)."),
  "scheme": "prediction_grid",
  "asset": "hex",
}

GROUP_TITLES = {"all": "all species", "fish": "fish", "ray": "rays", "redlisted": "red-listed species",
                "shark": "sharks", "turtle": "turtles"}

PARQUET = "application/vnd.apache.parquet"
PMTILES = "application/vnd.pmtiles"
JSON_T  = "application/json"
STYLE_T = "application/vnd.mapbox.style+json"
MD_T    = "text/markdown"
PNG_T   = "image/png"


def thumbnail_asset(title: str) -> dict:
  """thumbnail.png next to collection.json; add_file_info fills file:size and file:checksum when the file exists."""
  return {"href": "./thumbnail.png", "type": PNG_T, "roles": ["thumbnail"], "title": title}


PREVIEW_LINK = {"rel": "preview", "href": "./thumbnail.png", "type": PNG_T, "title": "Thumbnail"}


# ---- helpers ----

def write_json(path: Path, obj: dict) -> None:
  path = Path(path)
  path.parent.mkdir(parents=True, exist_ok=True)
  path.write_text(json.dumps(obj, indent=2, ensure_ascii=False) + "\n")


def sdm_value_columns(items: dict[str, dict]) -> dict[str, dict]:
  """the Items given, each table asset with `atlas:value_column` also naming that column in `sdm:value_column`
  when the Item names the stac-sdm 1.1.0 identifier (`EXT["sdm"]`, which every Item of this pipeline does), the
  version that added the field. A document that names 1.0.0 is left as it is: its schema refuses an `sdm:` key it
  does not know. `atlas:value_column` stays, the app reads it."""
  for item in items.values():
    if EXT["sdm"] not in item.get("stac_extensions", []):
      continue
    for a in item.get("assets", {}).values():
      if "atlas:value_column" in a:
        a["sdm:value_column"] = a["atlas:value_column"]
  return items


def item_index(items: list[dict]) -> dict:
  """the one-file item index of a collection (its link rel=items): a FeatureCollection of the Item objects exactly as
  written to items/<id>.json, in link order. An Item's relative hrefs stay relative to its own items/<id>.json (the
  app resolves each feature against the rel=item link of the same id), so the index adds no second href rule."""
  ids = [it["id"] for it in items]
  if len(set(ids)) != len(ids):
    raise ValueError("item index: duplicate item ids")
  return {"type": "FeatureCollection", "features": list(items)}


def bbox_polygon(bbox: list[float]) -> dict:
  w, s, e, n = bbox
  return {"type": "Polygon", "coordinates": [[[w, s], [e, s], [e, n], [w, n], [w, s]]]}


def table_columns(df) -> list[dict]:
  """table:columns from a pandas frame (dtype -> parquet-ish type)."""
  def typ(dt):
    k = str(dt)
    if k.startswith("int"):
      return k
    if k.startswith("float"):
      return k
    return "string"
  return [{"name": c, "type": typ(t)} for c, t in df.dtypes.items()]


def indicator_column_description(col: str) -> str:
  group, season, suffix = col.split("_", 2)
  return f"{bt.SUFFIX_DESCRIPTION[suffix]}; group {group}, season {season}"


def cell_species_table_columns() -> list[dict]:
  return [
    {"name": "FID", "type": "int32", "description": "hexagonal cell id (join key to hex.pmtiles feature id and values.parquet)"},
    {"name": "season", "type": "string", "description": "summer (May-Aug) or winter (Nov-Feb)"},
    {"name": "aphia_id", "type": "int32", "description": "accepted WoRMS AphiaID (join key to species.parquet)"},
    {"name": "prob", "type": "float", "description": "probability of occurrence, 0.6 or more"},
    {"name": "class", "type": "string", "description": "probability class: Likely (0.6-0.8) or Very likely (0.8-1.0)"},
  ]


def species_table_columns() -> list[dict]:
  return [
    {"name": "aphia_id", "type": "int32", "description": "accepted WoRMS AphiaID"},
    {"name": "scientific_name", "type": "string", "description": "accepted WoRMS scientific name"},
    {"name": "abbreviation", "type": "string", "description": "six-letter code used in the producer's tables"},
    {"name": "iucn_code", "type": "string", "description": "IUCN Red List category code (LC, NT, VU, EN, CR, DD, ...)"},
    {"name": "redlisted", "type": "bool", "description": "true when the species is in the red-listed group"},
    {"name": "group1", "type": "string", "description": "detailed group (Reef fish, Game fish, Shark, Ray, Turtle, ...)"},
    {"name": "group2", "type": "string", "description": "coarse group: Fish, Ray, Shark, Turtle, Seal or Invertebrate; lowercased it equals the cube dimension group (all and redlisted are not groups of their own)"},
    {"name": "common_name", "type": "string", "description": "English vernacular name from WoRMS (AphiaVernacularsByAphiaID); blank when none"},
  ]


def indicator_table_columns(values_columns: list[str], dtypes: dict[str, str]) -> list[dict]:
  cols = [{"name": "FID", "type": "int64", "description": "hexagonal cell id (join key to hex.pmtiles feature id)"}]
  for c in values_columns:
    cols.append({"name": c, "type": dtypes.get(c, "double"), "description": indicator_column_description(c)})
  return cols


def _credits() -> dict:
  return {
    "license": LICENSE,
    "sci:citation": CITATION,
    "contacts": CONTACTS,
    "providers": PROVIDERS,
    "atlas:funders": FUNDERS,
    "atlas:acknowledgement": ACKNOWLEDGEMENT,
  }


# ---- biotrack_indicators ----

def indicators_collection(bbox: list[float], values_columns: list[str], dtypes: dict[str, str],
                          values_h3_columns: list[str], n_hex: int, n_h3: int, hex_info: dict,
                          species_rows: dict[str, int] | None = None) -> dict:
  """Collection for the public indicator products: hex + values + h3 twins + the public species list
  (`species_rows` = {"cell_species": n, "species": n}; omitted when the list was not built)."""
  hex_asset = {
    "href": "./hex.pmtiles", "type": PMTILES, "roles": ["data"],
    "title": "10 km hexagon grid (geometry + FID only)",
    "pmtiles:layers": ["hex"], "atlas:id_field": "FID",
    "pmtiles:min_zoom": 0, "pmtiles:max_zoom": 10, "file:size": hex_info.get("bytes"),
  }
  hex_asset = {k: v for k, v in hex_asset.items() if v is not None}
  species_assets = {}
  if species_rows:
    species_assets = {
      "cell_species": {
        "href": "./cell_species.parquet", "type": PARQUET, "roles": ["metadata"],
        "title": "Likely and Very likely species per cell and season (public species list for a clicked cell)",
        "atlas:key_column": "FID", "table:row_count": species_rows["cell_species"],
        "table:columns": cell_species_table_columns(),
      },
      "species": {
        "href": "./species.parquet", "type": PARQUET, "roles": ["metadata"],
        "title": "species lookup: AphiaID, scientific and English common name, IUCN code, groups",
        "atlas:key_column": "aphia_id", "table:row_count": species_rows["species"],
        "table:columns": species_table_columns(),
      },
    }
  return declared({
    "type": "Collection",
    "stac_version": STAC_VERSION,
    "stac_extensions": [EXT["sdm"], EXT["scientific"], EXT["table"], EXT["datacube"], EXT["web_map"],
                        EXT["contacts"], EXT["version"], EXT["file"], EXT["portolan"]],
    "id": "biotrack_indicators",
    "updated": now_rfc3339(),
    "title": "MBON BioTrack biodiversity indicators",
    "description": (
      "Ecoregion-weighted species richness and cumulative uncertainty for the US Atlantic, the Gulf of Mexico and the Caribbean, "
      "for all species, fish, rays, red-listed species, sharks and turtles in summer and winter, in "
      f"{n_hex:,} 10-km hexagonal cells. Derived from integrated spatial occupancy models of acoustic "
      "telemetry (A-BioTrack) and OBIS records for 66 species (Couto, Hammerschlag et al.). Methods and "
      "field dictionary: README.md."),
    "license": LICENSE,
    "version": VERSION,
    "deprecated": False,
    "sci:citation": CITATION,
    "contacts": CONTACTS,
    "providers": PROVIDERS,
    "atlas:funders": FUNDERS,
    "atlas:acknowledgement": ACKNOWLEDGEMENT,
    "atlas:status": "prototype",
    "extent": {
      "spatial": {"bbox": [bbox]},
      "temporal": {"interval": [[OBS_START, OBS_END]]},
    },
    "sdm:response_type": "mixed",
    "sdm:method": "derived_merge",
    "sdm:method_detail": INDICATOR_METHOD,
    "sdm:source_authority": "MBON BioTrack",
    "sdm:temporal_interval": "seasonal",
    "sdm:climatological": True,
    "sdm:predictors": PREDICTORS,
    "cube:dimensions": {
      "group":  {"type": "other", "description": "species group", "values": bt.GROUPS},
      "season": {"type": "other", "description": "season (summer = May-Aug, winter = Nov-Feb)", "values": bt.SEASONS},
      "metric": {"type": "other", "description": "indicator metric", "values": bt.METRICS},
    },
    "summaries": {
      "group": bt.GROUPS, "season": bt.SEASONS, "metric": bt.METRICS,
      "sdm:season": bt.SEASONS, "sdm:response_type": ["mixed"],
    },
    "assets": {
      "hex": hex_asset,
      "values": {
        "href": "./values.parquet", "type": PARQUET, "roles": ["data"],
        "title": "Indicator values, one row per FID, one column per group x season x field",
        "atlas:key_column": "FID", "table:row_count": n_hex,
        "table:columns": indicator_table_columns(values_columns, dtypes),
      },
      "hex_h3": {
        "href": "./hex_h3.parquet", "type": PARQUET, "roles": ["data"],
        "title": "FID to H3 (res 7) area-weight crosswalk",
        "sdm:h3_resolution": bt_h3_res(),
        "table:columns": [
          {"name": "FID", "type": "int64", "description": "hexagonal cell id"},
          {"name": "h3", "type": "string", "description": "H3 cell index"},
          {"name": "weight", "type": "double", "description": "share of the hexagon's area inside the H3 cell; sums to 1 per FID"},
          {"name": "overlap_km2", "type": "double", "description": "intersection area in km2 (equal-area projection)"},
        ],
      },
      "hex_centroids": {
        "href": "./hex_centroids.parquet", "type": PARQUET, "roles": ["data"],
        "title": "Hexagon centroids (FID, lon, lat) for point-in-polygon summaries",
        "atlas:key_column": "FID", "table:row_count": n_hex,
        "table:columns": [
          {"name": "FID", "type": "int64", "description": "hexagonal cell id (join key to hex.pmtiles feature id)"},
          {"name": "lon", "type": "double", "description": "centroid longitude, EPSG:4326"},
          {"name": "lat", "type": "double", "description": "centroid latitude, EPSG:4326"},
        ],
      },
      "values_h3": {
        "href": "./values_h3.parquet", "type": PARQUET, "roles": ["data"],
        "title": "Indicator values aggregated to H3 res 7 (area-weighted mean)",
        "atlas:key_column": "h3", "sdm:h3_resolution": bt_h3_res(), "table:row_count": n_h3,
        "table:columns": [{"name": "h3", "type": "string", "description": "H3 cell index"}] + [
          {"name": c, "type": "double", "description": indicator_column_description(c)} for c in values_h3_columns],
      },
      **species_assets,
      "thumbnail": thumbnail_asset("Thumbnail: ecoregion-weighted species richness, all species, summer"),
      "style": {
        "href": "./styles/default.json", "type": STYLE_T, "roles": ["style"],
        "title": "MapLibre fill layer, Spectral reversed on feature-state value (0..1)",
      },
    },
    "links": [
      {"rel": "root",   "href": "../catalog.json", "type": JSON_T, "title": "OceanMetrics Atlas"},
      {"rel": "parent", "href": "../catalog.json", "type": JSON_T, "title": "OceanMetrics Atlas"},
      {"rel": "self",   "href": "./collection.json", "type": JSON_T},
      *[{"rel": "item", "href": f"./items/{i}.json", "type": "application/geo+json", "title": indicator_item_title(*i.split("_"))}
        for i in indicator_item_ids()],
      {"rel": "describedby", "href": "./README.md", "type": MD_T, "title": "Methods, field dictionary and credits"},
      {"rel": "agents", "href": "./AGENTS.md", "type": MD_T, "title": "Agent/LLM usage guide"},
      {"rel": "pmtiles", "href": "./hex.pmtiles", "type": PMTILES, "pmtiles:layers": ["hex"]},
      PREVIEW_LINK,
      {"rel": "via", "href": SOURCE_URL, "type": "text/html", "title": "MBON BioTrack (producer)"},
      {"rel": "license", "href": "https://creativecommons.org/licenses/by/4.0/", "type": "text/html",
       "title": "CC-BY-4.0"},
    ],
  })


def now_rfc3339() -> str:
  return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def indicator_item_title(group: str, season: str, metric: str) -> str:
  return f"{metric.capitalize()} of {GROUP_TITLES[group]}, {season}"


def bt_h3_res() -> int:
  from .grid import H3_RES
  return H3_RES


def indicator_item_ids() -> list[str]:
  return [f"{g}_{s}_{m}" for g in bt.GROUPS for s in bt.SEASONS for m in bt.METRICS]


def indicator_items(bbox: list[float], value_ranges: dict[str, tuple[float, float]]) -> dict[str, dict]:
  """24 Items {group}_{season}_{metric}; value_ranges maps column name -> observed (min, max)."""
  items = {}
  for g in bt.GROUPS:
    for s in bt.SEASONS:
      for m in bt.METRICS:
        iid, col = f"{g}_{s}_{m}", bt.column_name(g, s, m)
        lo, hi = value_ranges[col]
        items[iid] = {
          "type": "Feature",
          "stac_version": STAC_VERSION,
          "stac_extensions": [EXT["sdm"], EXT["table"]],
          "id": iid,
          "bbox": bbox,
          "geometry": bbox_polygon(bbox),
          "properties": {
            "title": indicator_item_title(g, s, m),
            "description": (f"Ecoregion-weighted {m} (0-1) for {GROUP_TITLES[g]} in {s} "
                            f"({'warm, May-Aug' if s == 'summer' else 'cold, Nov-Feb'}), per 10-km hexagon."),
            "datetime": None,
            "start_datetime": OBS_START,
            "end_datetime": OBS_END,
            "atlas:dims": {"group": g, "season": s, "metric": m},
            "atlas:metric": m,
            "atlas:value_range": [float(lo), float(hi)],
            "sdm:response_type": "mixed",
            "sdm:method": "derived_merge",
            "sdm:method_detail": INDICATOR_METHOD,
            "sdm:source_authority": "MBON BioTrack",
            "sdm:temporal_interval": "seasonal",
            "sdm:climatological": True,
            "sdm:season": s,
            "sdm:value_unit": "unitless",
            "sdm:value_range": [0, 1],
            "sdm:predictors": PREDICTORS,
          },
          "links": [
            {"rel": "root",       "href": "../../catalog.json", "type": JSON_T},
            {"rel": "parent",     "href": "../collection.json", "type": JSON_T},
            {"rel": "collection", "href": "../collection.json", "type": JSON_T},
            {"rel": "self",       "href": f"./{iid}.json", "type": "application/geo+json"},
          ],
          "assets": {
            "values": {
              "href": "../values.parquet", "type": PARQUET, "roles": ["data"],
              "title": f"{col} by FID", "atlas:key_column": "FID", "atlas:value_column": col,
              "table:columns": [{"name": "FID", "type": "int64"}, {"name": col, "type": "double"}],
            },
            "h3": {
              "href": "../values_h3.parquet", "type": PARQUET, "roles": ["data"],
              "title": f"{col} by H3 res 7 cell", "atlas:key_column": "h3", "atlas:value_column": col,
              "sdm:h3_resolution": bt_h3_res(),
              "table:columns": [{"name": "h3", "type": "string"}, {"name": col, "type": "double"}],
            },
            "hex": {
              "href": "../hex.pmtiles", "type": PMTILES, "roles": ["data"], "title": "10 km hexagon grid",
              "pmtiles:layers": ["hex"], "atlas:id_field": "FID",
            },
          },
          "collection": "biotrack_indicators",
        }
  return sdm_value_columns({k: declared(v) for k, v in items.items()})


# ---- biotrack_species (restricted) ----

HEX_PUBLIC_HREF = storage.store("atlas/biotrack_indicators/hex.pmtiles")


def species_collection(bbox: list[float], taxa_rows: list[dict], n_hex: int, cell_rows: int,
                       tables: dict[str, dict]) -> dict:
  """restricted collection: per-species probability and class surfaces; not linked from catalog.json."""
  names = sorted(t["scientific_name"] for t in taxa_rows)
  assets = {
    "hex": {"href": HEX_PUBLIC_HREF, "type": PMTILES, "roles": ["data"], "title": "10 km hexagon grid",
            "pmtiles:layers": ["hex"], "atlas:id_field": "FID"},
    "style": {"href": HEX_PUBLIC_HREF.replace("hex.pmtiles", "styles/default.json"), "type": STYLE_T, "roles": ["style"],
              "title": "MapLibre fill layer shared with biotrack_indicators"},
    "species": {"href": "./species.parquet", "type": PARQUET, "roles": ["metadata"],
                "title": "species lookup (AphiaID, names, IUCN, groups, WoRMS match status)"},
    "cell_species": {"href": "./cell_species.parquet", "type": PARQUET, "roles": ["data"],
                     "title": "long table of Likely / Very likely species per cell (FID, season, aphia_id, prob, class)",
                     "table:row_count": cell_rows,
                     "table:columns": [{"name": "FID", "type": "int32"}, {"name": "season", "type": "string"},
                                       {"name": "aphia_id", "type": "int32"}, {"name": "prob", "type": "float"},
                                       {"name": "class", "type": "string"}]},
  }
  assets["thumbnail"] = thumbnail_asset("Thumbnail: 2x2 panel of four species probability surfaces, summer")
  for key, info in tables.items():
    assets[key] = {"href": f"./{key}.parquet", "type": PARQUET, "roles": ["data"],
                   "title": info["title"], "atlas:key_column": "FID", "table:row_count": n_hex,
                   "table:columns": info["columns"]}
  return declared({
    "type": "Collection",
    "stac_version": STAC_VERSION,
    "stac_extensions": [EXT["sdm"], EXT["scientific"], EXT["table"], EXT["datacube"], EXT["web_map"],
                        EXT["contacts"], EXT["version"], EXT["file"], EXT["portolan"]],
    "id": "biotrack_species",
    "updated": now_rfc3339(),
    "title": "MBON BioTrack per-species occupancy (restricted)",
    "description": (
      "Per-species probability of occurrence and probability class (Unlikely / Likely 0.6-0.8 / Very likely "
      f"0.8-1.0) for 66 species in {n_hex:,} 10-km hexagonal cells, summer and winter. RESTRICTED: shared by "
      "unlisted link only (Neil Hammerschlag, 2026-10-23: the species list only, no public maps or downloads); do not "
      "redistribute."),
    "license": LICENSE,
    "version": VERSION,
    "deprecated": False,
    "sci:citation": CITATION,
    "contacts": CONTACTS,
    "providers": PROVIDERS,
    "atlas:funders": FUNDERS,
    "atlas:acknowledgement": ACKNOWLEDGEMENT,
    "atlas:status": "prototype",
    "atlas:access": "restricted",
    "extent": {"spatial": {"bbox": [bbox]}, "temporal": {"interval": [[OBS_START, OBS_END]]}},
    "sdm:response_type": "probability",
    "sdm:method": "occupancy_model",
    "sdm:method_detail": SPECIES_METHOD,
    "sdm:source_authority": "MBON BioTrack",
    "sdm:temporal_interval": "seasonal",
    "sdm:climatological": True,
    "sdm:predictors": PREDICTORS,
    "cube:dimensions": {
      "taxon":  {"type": "other", "description": "species (accepted WoRMS name)", "values": names},
      "season": {"type": "other", "description": "season (summer = May-Aug, winter = Nov-Feb)", "values": bt.SEASONS},
    },
    "summaries": {"season": bt.SEASONS, "sdm:season": bt.SEASONS, "sdm:response_type": ["probability"]},
    "assets": assets,
    "links": [
      {"rel": "root", "href": "./collection.json", "type": JSON_T},
      {"rel": "self", "href": "./collection.json", "type": JSON_T},
      *[{"rel": "item", "href": f"./items/{t['aphia_id']}_{s}.json", "type": "application/geo+json",
         "title": f"{t['scientific_name']}, {s}"} for t in taxa_rows for s in bt.SEASONS],
      {"rel": "describedby", "href": "./README.md", "type": MD_T, "title": "Methods and access notes"},
      {"rel": "agents", "href": "./AGENTS.md", "type": MD_T, "title": "Agent/LLM usage guide"},
      {"rel": "pmtiles", "href": HEX_PUBLIC_HREF, "type": PMTILES, "pmtiles:layers": ["hex"]},
      PREVIEW_LINK,
      {"rel": "via", "href": SOURCE_URL, "type": "text/html", "title": "MBON BioTrack (producer)"},
      {"rel": "license", "href": "https://creativecommons.org/licenses/by/4.0/", "type": "text/html",
       "title": "CC-BY-4.0"},
    ],
  })


def species_items(bbox: list[float], taxa_rows: list[dict], value_ranges: dict[tuple[int, str], tuple[float, float]]) -> dict[str, dict]:
  """132 Items {aphia_id}_{season}, one per species and season."""
  items = {}
  for t in taxa_rows:
    aid, name = int(t["aphia_id"]), t["scientific_name"]
    col = f"aphia_{aid}"
    for s in bt.SEASONS:
      iid = f"{aid}_{s}"
      lo, hi = value_ranges[(aid, s)]
      taxon = {"scientific_name": name, "authorities": {"worms": aid}, "group": str(t["group2"]).lower()}
      if t.get("iucn_code"):
        taxon["redlist_code"] = t["iucn_code"]   # no IUCN taxon id in the source sheet: authorities.iucn omitted
      items[iid] = {
        "type": "Feature",
        "stac_version": STAC_VERSION,
        "stac_extensions": [EXT["sdm"], EXT["table"]],
        "id": iid,
        "bbox": bbox,
        "geometry": bbox_polygon(bbox),
        "properties": {
          "title": f"Probability of occurrence of {name}, {s}",
          "datetime": None, "start_datetime": OBS_START, "end_datetime": OBS_END,
          "atlas:dims": {"taxon": name, "season": s},
          "atlas:group_fine": t.get("group1"),
          "atlas:value_range": [float(lo), float(hi)],
          "sdm:response_type": "probability",
          "sdm:method": "occupancy_model",
          "sdm:method_detail": SPECIES_METHOD,
          "sdm:source_authority": "MBON BioTrack",
          "sdm:temporal_interval": "seasonal",
          "sdm:climatological": True,
          "sdm:season": s,
          "sdm:value_unit": "probability",
          "sdm:value_range": [0, 1],
          "sdm:taxon": taxon,
        },
        "links": [
          {"rel": "root",       "href": "../collection.json", "type": JSON_T},
          {"rel": "parent",     "href": "../collection.json", "type": JSON_T},
          {"rel": "collection", "href": "../collection.json", "type": JSON_T},
          {"rel": "self",       "href": f"./{iid}.json", "type": "application/geo+json"},
        ],
        "assets": {
          "prob": {"href": f"../prob_{s}.parquet", "type": PARQUET, "roles": ["data"],
                   "title": f"probability of occurrence, {name}, {s}",
                   "atlas:key_column": "FID", "atlas:value_column": col,
                   "table:columns": [{"name": "FID", "type": "int64"}, {"name": col, "type": "double"}]},
          "class": {"href": f"../class_{s}.parquet", "type": PARQUET, "roles": ["data"],
                    "title": f"probability class, {name}, {s}",
                    "atlas:key_column": "FID", "atlas:value_column": col,
                    "table:columns": [{"name": "FID", "type": "int64"}, {"name": col, "type": "string"}]},
          "hex": {"href": HEX_PUBLIC_HREF, "type": PMTILES, "roles": ["data"], "title": "10 km hexagon grid",
                  "pmtiles:layers": ["hex"], "atlas:id_field": "FID"},
        },
        "collection": "biotrack_species",
      }
  return sdm_value_columns({k: declared(v) for k, v in items.items()})


# ---- swfsc_cce_becker2020b (restricted) ----
# NOAA SWFSC habitat-based cetacean density models for the California Current (Becker et al. 2020), as delivered
# (animals per km2) and area-weighted onto the 0.05 degree global grid by oceanmetrics/workflows ingest_swfsc_cce.qmd.
# Shared by an unlisted link for provider and BOEM/MMA review: its OWN unlisted prefix
# (pipeline/restricted_prefix_swfsc_cce.txt, git-ignored), never biotrack's, and never linked from catalog.json.

CCE_ID = "swfsc_cce_becker2020b"
CCE_INPORT = "https://www.fisheries.noaa.gov/inport/item/64349"
CCE_DOI = "10.25923/3znq-yx13"
CCE_ARCGIS = "https://noaa.maps.arcgis.com/home/item.html?id=566b4ad31f1d40eeb65b8cf3a4f087ca"
CCE_REPORT = "https://repository.library.noaa.gov/view/noaa/27826"
# InPort 64349 "Data Set Credit" (checked 2026-10-22), in the atlas' citation style
CCE_CITATION = (
  "Becker, E. A., Forney, K. A., Miller, D. L., Fiedler, P. C., Barlow, J., & Moore, J. E. (2020). Habitat-based "
  "density estimates for cetaceans in the California Current Ecosystem based on 1991-2018 survey data. U.S. "
  "Department of Commerce, NOAA Technical Memorandum NMFS-SWFSC-638. https://doi.org/10.25923/3znq-yx13")
# InPort 64349 "Use Constraints" / "Data Use Constraints", verbatim (the ArcGIS item's licenseInfo is the same text).
# InPort states no license; NOAA Fisheries publishes the product.
CCE_USE_CONSTRAINTS = (
  '*** No Warranty*** The user assumes the entire risk related to its use of these data. NMFS is providing these '
  'data "as is," and NMFS disclaims any and all warranties, whether express or implied, including (without '
  'limitation) any implied warranties of merchantability or fitness for a particular purpose. No warranty expressed '
  'or implied is made regarding the accuracy or utility of the data on any other system or for general or '
  'scientific purposes, nor shall the act of distribution constitute any such warranty. It is strongly recommended '
  'that careful attention be paid to the contents of the metadata file associated with these data to evaluate '
  'dataset limitations, restrictions or intended use. In no event will NMFS be liable to you or to any third party '
  'for any direct, indirect, incidental, consequential, special or exemplary damages or lost profit resulting from '
  'any use or misuse of these data.')
# public domain as a US Government work (17 U.S.C. 105), Ben 2026-10-22, to check with SWFSC: InPort states no
# license. CC-PDDC is the atlas' id for a US Government work (the BOEM gazetteer collections use it) and, unlike
# "other", has an SPDX page.
CCE_LICENSE = "CC-PDDC"
CCE_LICENSE_URL = "https://www.usa.gov/government-copyright"
CCE_LICENSE_TITLE = "Public domain: a US Government work, 17 U.S.C. § 105 (to check; InPort 64349 states no license)"
CCE_NOTE = (
  "Under review: shared by link for provider and BOEM/MMA review; not for distribution. Density as delivered "
  "(animals per km²), area-weighted onto a 0.05° grid by Ocean Metrics for the Marine Sensitivity Toolkit; not "
  "yet used in any score.")
# no email is shown for anyone (the collection is shared by link)
CCE_CONTACTS = [
  {"name": "Elizabeth A. Becker", "organization": "NOAA Southwest Fisheries Science Center",
   "position": "Lead author, NOAA-TM-NMFS-SWFSC-638", "roles": ["principal investigator"]},
]
CCE_PROVIDERS = [
  {"name": "NOAA Southwest Fisheries Science Center (SWFSC)", "roles": ["producer"],
   "url": "https://www.fisheries.noaa.gov/about/southwest-fisheries-science-center",
   "description": "habitat-based density models, Becker et al. 2020 (NOAA-TM-NMFS-SWFSC-638)"},
  {"name": "NOAA Fisheries Office of Science and Technology", "roles": ["host"], "url": CCE_INPORT,
   "description": "distributor of the delivered file geodatabase (InPort 64349)"},
  {"name": "Ocean Metrics", "roles": ["processor", "host"], "url": "https://oceanmetrics.io",
   "description": "area-weighted onto the 0.05 degree grid of the Marine Sensitivity Toolkit"},
]
CCE_START, CCE_END = "1991-07-01T00:00:00Z", "2018-11-30T23:59:59Z"
CCE_SEASON = "summer-fall"
CCE_SEASON_LABEL = "Summer-Fall (July-November)"
CCE_METHOD_DETAIL = (
  "Habitat-based density models (generalized additive models of line-transect sightings, with segment-specific "
  "detection probability and dynamic covariates from an ocean model calibrated to the California Current "
  "Ecosystem) fit to NOAA SWFSC ship surveys 1991-2018 (Becker et al. 2020); Summer-Fall (July-November) density "
  "in animals per km2 and its coefficient of variation, as delivered, area-weighted onto the 0.05 degree global "
  "grid by Ocean Metrics.")
# sdm:areas: the delivered predictions cover the models' prediction cells in the California Current Ecosystem and a
# COG is nodata everywhere else (swfsc_cce.valid_bbox reads each Item's bbox from it). The ingest keeps no polygon of
# the study area, so the area names the dataset it comes from (InPort 64349), not a geometry.
CCE_AREA = {
  "roles": ["mask"],
  "title": "California Current Ecosystem: the prediction cells of the SWFSC models (Becker et al. 2020)",
  "description": (
    "Density and its coefficient of variation are delivered for the models' prediction cells in the California "
    "Current Ecosystem (InPort 64349, 0.1 degree cells) and area-weighted onto the 0.05 degree grid; every other "
    "cell of a COG is nodata, which means not modelled, not zero density. No polygon of the study area is "
    "published with this collection: an Item's bbox is the extent of its valid cells."),
  "scheme": "prediction_grid",
  "href": CCE_INPORT,
  "citation": CCE_CITATION,
}
CCE_VARIABLES = ["density", "cv"]
CCE_VARIABLE_LABELS = {"density": "Density (animals per km²)", "cv": "Coefficient of variation"}
CCE_UNITS = {"density": "animals/km2", "cv": "unitless"}
CCE_BIDX = {"density": 1, "cv": 2}
# density: a FIXED [0, p98] per species, p98 = models.csv density_p98 (the ingest's 98th percentile of the band) to 3
# significant figures, so the legend reads 0 -> p98 and the app makes no /cog/statistics read for the range. ("auto"
# drew [min, p98] and sent the minimum, e.g. 1.85e-14, as titiler's histogram_range, whose pattern rejects a negative
# exponent: 422, no legend histogram for 7 of 13 species.) cv: a fixed 0-2 so species compare (the delivered cv's
# 98th percentile runs 0.26 to 3.96 across the 13 species; a cv of 1 is a standard error as large as the density,
# above 2 draws at the top colour).
CCE_CV_RESCALE = [0, 2]


def cce_density_rescale(row: dict) -> list[float]:
  """[0, p98] to 3 significant figures (density_max when p98 is not positive); never an exponent below 1e-6, which
  the app would send to titiler as a negative-exponent histogram_range."""
  hi = float(row["density_p98"])
  if not hi > 0:
    hi = float(row["density_max"])
  if not hi > 0:
    raise ValueError(f"{row.get('species')}: density_p98 and density_max are not positive")
  hi = float(f"{hi:.3g}")
  if hi < 1e-6:
    raise ValueError(f"{row.get('species')}: p98 {hi} is below 1e-6 (an exponent in the app's histogram request)")
  return [0, hi]
CCE_COLORMAP = {"density": "viridis", "cv": "magma"}
COG_T = "image/tiff; application=geotiff; profile=cloud-optimized"


def restricted_base_url(prefix: str, coll_id: str) -> str:
  """the absolute URL of a restricted collection's folder, as its Items name their files (titiler and the browser
  read them by it); ends with '/'. It is on `storage.RESTRICTED_HOST`, the one address the pipeline writes that is
  not the storage host: the storage host serves `atlas-restricted/` only with `?key=`, which no reader passes yet
  (`storage.py` says what has to happen before the bucket is deleted)."""
  if not prefix or "/" in prefix:
    raise ValueError(f"bad restricted prefix {prefix!r}")
  return storage.restricted(f"atlas-restricted/{prefix}/{coll_id}/")


def cce_label(row: dict) -> str:
  """"Humpback whale (Megaptera novaeangliae)"; a name WoRMS no longer accepts keeps its delivered name and adds the
  accepted one, the genus abbreviated when it is the same: "Long-beaked common dolphin (Delphinus capensis; WoRMS
  accepted: D. delphis)"."""
  sci, acc = row["scientific_name"], (row.get("scientific_name_accepted") or "").strip()
  if not acc or acc == sci:
    return f"{row['species']} ({sci})"
  g_sci, g_acc, *rest = sci.split()[:1] + acc.split()
  short = f"{g_acc[0]}. {' '.join(rest)}" if g_sci == g_acc and rest else acc
  return f"{row['species']} ({sci}; WoRMS accepted: {short})"


def cce_item_id(row: dict, variable: str) -> str:
  return f"{int(row['worms_id'])}_{variable}"


def _sig(v: float, digits: int = 6) -> float:
  """a float to `digits` significant figures (a float32 pixel prints as 0.0020000000949949026 otherwise)."""
  return float(f"{float(v):.{digits}g}")


def projection_code(ds, default: str = "EPSG:4326") -> str:
  """`proj:code` of an open rasterio dataset: its EPSG code when the raster has one, else `default` (the collection's
  known CRS: every grid is EPSG:4326 today)."""
  epsg = ds.crs.to_epsg() if ds.crs else None
  return f"EPSG:{epsg}" if epsg else default


def _cce_bands(nodata, stats: list[dict] | None = None) -> list[dict]:
  """the two bands of a CCE COG; `nodata` None writes `nodata: null` (the profile's spelling of "none"), `stats` is
  [band 1 statistics, band 2 statistics] (`cog.band_summary(...)["statistics"]`)."""
  nd = None if nodata is None else ("nan" if nodata != nodata else nodata)
  bands = [
    {"name": "density", "description": "density, animals per km2", "data_type": "float32", "unit": "animals/km2", "nodata": nd},
    {"name": "cv", "description": "coefficient of variation of density", "data_type": "float32", "unit": "unitless", "nodata": nd},
  ]
  for b, st in zip(bands, stats or []):
    b["statistics"] = st
  return bands


def cce_collection(rows: list[dict], bbox: list[float], base_url: str, assets: dict | None = None) -> dict:
  """restricted collection: species x variable (density band 1, cv band 2) over the shared 2-band COGs of the
  delivered Summer-Fall models; not linked from catalog.json. `rows` are models.csv rows; `base_url` is
  restricted_base_url(...); `assets` adds collection assets (thumbnail, models.csv)."""
  ids = [str(int(r["worms_id"])) for r in rows]
  if len(set(ids)) != len(ids):
    raise ValueError("duplicate worms_id in models.csv")
  n = len(rows)
  return declared({
    "type": "Collection",
    "stac_version": STAC_VERSION,
    "stac_extensions": [EXT["sdm"], EXT["scientific"], EXT["datacube"], EXT["contacts"], EXT["raster"], EXT["file"]],
    "id": CCE_ID,
    "updated": now_rfc3339(),
    "title": "California Current cetacean density, SWFSC (Becker et al. 2020), under review",
    "description": (
      f"Habitat-based density models for {n} cetacean species in the California Current Ecosystem from NOAA SWFSC "
      "ship line-transect surveys 1991-2018 (Becker et al. 2020, NOAA-TM-NMFS-SWFSC-638). One season, Summer-Fall "
      "(July-November). Pick a species and a variable: density (animals per km2) or its coefficient of "
      "variation, both as delivered, area-weighted onto a 0.05 degree grid. UNDER REVIEW: shared by link for "
      "provider and BOEM/MMA review; not for distribution. Methods and credits: README.md."),
    "license": CCE_LICENSE,
    "deprecated": False,
    "sci:citation": CCE_CITATION,
    "sci:doi": CCE_DOI,
    "contacts": CCE_CONTACTS,
    "providers": CCE_PROVIDERS,
    "atlas:funders": [],
    "atlas:status": "under review",
    "atlas:access": "restricted",
    "atlas:note": CCE_NOTE,
    "atlas:use_constraints": CCE_USE_CONSTRAINTS,
    "extent": {"spatial": {"bbox": [bbox]}, "temporal": {"interval": [[CCE_START, CCE_END]]}},
    "sdm:response_type": "density",
    "sdm:method": "density_surface_model",
    "sdm:method_detail": CCE_METHOD_DETAIL,
    "sdm:source_authority": "NOAA SWFSC",
    "sdm:temporal_interval": "seasonal",
    "sdm:climatological": True,
    "cube:dimensions": {
      "species": {"type": "other", "title": "Species", "description": "species (WoRMS AphiaID; common and scientific name)",
                  "values": ids, "atlas:labels": {str(int(r["worms_id"])): cce_label(r) for r in rows},
                  "atlas:taxon_dim": True},
      "variable": {"type": "other", "title": "Variable", "description": "density (band 1) or its coefficient of variation (band 2)",
                   "values": CCE_VARIABLES, "atlas:labels": CCE_VARIABLE_LABELS},
    },
    "summaries": {"sdm:response_type": ["density"], "variable": CCE_VARIABLES, "atlas:season": [CCE_SEASON]},
    "assets": dict(assets or {}),
    "links": [
      {"rel": "root", "href": "./collection.json", "type": JSON_T},
      {"rel": "self", "href": "./collection.json", "type": JSON_T},
      *[{"rel": "item", "href": f"./items/{cce_item_id(r, v)}.json", "type": "application/geo+json",
         "title": f"{cce_label(r)} · {CCE_VARIABLE_LABELS[v]}"} for r in rows for v in CCE_VARIABLES],
      {"rel": "describedby", "href": "./README.md", "type": MD_T, "title": "Methods, review status and credits"},
      {"rel": "cite-as", "href": f"https://doi.org/{CCE_DOI}", "type": "text/html",
       "title": "Becker et al. 2020, NOAA-TM-NMFS-SWFSC-638"},
      {"rel": "via", "href": CCE_INPORT, "type": "text/html", "title": "InPort 64349 (NOAA Fisheries metadata)"},
      {"rel": "related", "href": CCE_ARCGIS, "type": "text/html", "title": "Delivered file geodatabase (ArcGIS Online)"},
      {"rel": "license", "href": CCE_LICENSE_URL, "type": "text/html", "title": CCE_LICENSE_TITLE},
      {"rel": "license", "href": CCE_INPORT, "type": "text/html",
       "title": "NOAA Fisheries use constraints (No Warranty), InPort 64349"},
    ],
  })


def cce_items(rows: list[dict], bbox: list[float] | dict[int, list[float]], base_url: str,
              nodata=None, stats: dict[int, list[dict]] | list[dict] | None = None,
              proj_code: str | dict[int, str] = "EPSG:4326") -> dict[str, dict]:
  """2 Items per species ({worms_id}_density, {worms_id}_cv) over ONE 2-band COG each; hrefs are absolute under the
  restricted prefix (`base_url` + cog/<file>). `bbox`, `nodata`, `stats` and `proj_code` are one value for all, or
  {worms_id: value} (each COG's own data extent, nodata, per-band statistics and CRS; build() reads them from the file).
  Without `stats` the bands carry no statistics and the `cog` profile check fails."""
  items = {}
  for r in rows:
    wid = int(r["worms_id"])
    box = bbox[wid] if isinstance(bbox, dict) else bbox
    nd = nodata.get(wid) if isinstance(nodata, dict) else nodata
    st = stats.get(wid) if isinstance(stats, dict) else stats
    crs = proj_code.get(wid, "EPSG:4326") if isinstance(proj_code, dict) else proj_code
    href = f"{base_url}cog/{r['cog']}"
    taxon = {"scientific_name": r["scientific_name"], "common_name": r["species"], "authorities": {"worms": wid},
             "group": "mammal"}
    for v in CCE_VARIABLES:
      iid = cce_item_id(r, v)
      props = {
        "title": f"{cce_label(r)} · {CCE_VARIABLE_LABELS[v]}",
        "description": (f"{CCE_VARIABLE_LABELS[v]} of {r['species']} ({r['scientific_name']}), {CCE_SEASON_LABEL}, "
                        "California Current Ecosystem (Becker et al. 2020), on the 0.05 degree grid. Under review."),
        "datetime": None, "start_datetime": CCE_START, "end_datetime": CCE_END,
        "proj:code": crs,
        "atlas:dims": {"species": str(wid), "variable": v},
        "atlas:season": CCE_SEASON,
        "atlas:mdl_key": r.get("mdl_key"),
        # the delivered WoRMS id is kept as the key; its accepted id when WoRMS no longer accepts it
        "atlas:worms_status": r.get("worms_status") or None,
        "atlas:worms_id_accepted": (int(float(r["worms_id_accepted"]))
                                    if str(r.get("worms_id_accepted") or "").strip()
                                    and int(float(r["worms_id_accepted"])) != wid else None),
        "atlas:scientific_name_accepted": (r.get("scientific_name_accepted")
                                           if r.get("scientific_name_accepted")
                                           and r.get("scientific_name_accepted") != r["scientific_name"] else None),
        "sdm:response_type": "density",
        "sdm:method": "density_surface_model",
        "sdm:method_detail": CCE_METHOD_DETAIL,
        "sdm:source_authority": "NOAA SWFSC",
        "sdm:temporal_interval": "seasonal",
        "sdm:climatological": True,
        "sdm:value_unit": CCE_UNITS[v],
        "sdm:taxon": taxon,
      }
      if v == "density":
        props |= {"sdm:value_range": [float(r["density_min"]), float(r["density_max"])],
                  "atlas:density_p98": float(r["density_p98"]), "atlas:n_cells": int(r["n_cells"])}
      else:
        props |= {"atlas:cv_median": float(r["cv_median"])}
      # STAC requires the datetime key, null when the Item gives start_datetime and end_datetime
      props = {k: x for k, x in props.items() if x is not None or k == "datetime"}
      items[iid] = {
        "type": "Feature",
        "stac_version": STAC_VERSION,
        "stac_extensions": [EXT["sdm"], EXT["raster"], EXT["projection"]],
        "id": iid,
        "bbox": box,
        "geometry": bbox_polygon(box),
        "properties": props,
        "links": [
          {"rel": "root",       "href": "../collection.json", "type": JSON_T},
          {"rel": "parent",     "href": "../collection.json", "type": JSON_T},
          {"rel": "collection", "href": "../collection.json", "type": JSON_T},
          {"rel": "self",       "href": f"./{iid}.json", "type": "application/geo+json"},
        ],
        "assets": {
          "cog": {"href": href, "type": COG_T, "roles": ["data"],
                  "title": f"{r['species']}, {CCE_VARIABLE_LABELS[v]} (band {CCE_BIDX[v]})",
                  "atlas:bidx": CCE_BIDX[v],
                  "atlas:rescale": cce_density_rescale(r) if v == "density" else CCE_CV_RESCALE,
                  "atlas:colormap": CCE_COLORMAP[v],
                  "raster:bands": _cce_bands(nd, st)},
        },
        "collection": CCE_ID,
      }
  return {k: declared(v) for k, v in items.items()}


# ---- sefsc_gm v2 (restricted): Gulf line-transect surveys + density models on one hexagon grid ----
# Shared by an unlisted link for review with the provider first: its OWN unlisted prefix
# (pipeline/restricted_prefix_sefsc_gm.txt, git-ignored), never linked from catalog.json. Version 1 is the MST v8
# external collection msens-v8-gm; v2 links back to it (predecessor-version) and nothing public links forward.

SEFSC_ID = "sefsc_gm"
SEFSC_VERSION = "2"
SEFSC_V1_URL = "https://oceanmetrics.io/atlas/?c=msens-v8-gm"
SEFSC_PREDECESSOR = {"rel": "predecessor-version", "href": SEFSC_V1_URL, "type": "text/html",
                     "title": "Version 1: NCEI 0256800 v2.2 annual densities as a 0-100 index on the 0.05° grid "
                              "(MarineSensitivity v8)"}
SEFSC_NCEI = "https://www.ncei.noaa.gov/archive/accession/0256800"
SEFSC_NCEI_ISO = "https://www.ncei.noaa.gov/access/metadata/landing-page/bin/iso?id=gov.noaa.nodc:256800"
# the density models' citation: authors = the "Dataset Author List" of the accession's documentation (NOAA SEFSC Cetacean
# and Sea Turtle Spatial Density Models for the Gulf of Mexico.docx); year = the ISO 19115-2 dateStamp (2022-07-27) of v2.2;
# the ISO record names no DOI for the accession itself
SEFSC_CITATION = (
  "Litz, J., Aichinger Dias, L., Rappucci, G., Martinez, A., Soldevilla, M., Garrison, L., Mullin, K., Barry, K., & "
  "Foster, M. (2022). NOAA SEFSC Cetacean and Sea Turtle Spatial Density Models for the Gulf of Mexico (NCEI Accession "
  "0256800, version 2.2). NOAA National Centers for Environmental Information. " + SEFSC_NCEI)
SEFSC_SURVEY_CITATION = (
  "NOAA Southeast Fisheries Science Center, Marine Mammal and Turtle Division (2026). Gulf broadscale vessel "
  "(2003-2024) and aerial (2011-2018) line-transect survey effort and marine mammal sightings, delivered to the Marine "
  "Minerals Administration (formerly BOEM) on 12 November 2026 (L. Garrison).")
SEFSC_LICENSE_TITLE = "Public domain: a US Government work, 17 U.S.C. § 105 (to check with the provider)"
SEFSC_NOTE = (
  "Under review: shared by link for review with the provider (NOAA SEFSC) first; not for distribution. Survey effort, "
  "sightings and density models as delivered, on the models' own 40 km² hexagons; not used in any score.")
SEFSC_ACK = ("Related funding agencies of the density models (NCEI 0256800): U.S. Department of the Interior, Bureau of "
             "Ocean Energy Management; NOAA NMFS Southeast Fisheries Science Center; NOAA Office of Response and "
             "Restoration; U.S. Navy; NOAA RESTORE Science Program.")
# no email for anyone (the collection is shared by link)
SEFSC_CONTACTS = [
  {"name": "Lance Garrison", "organization": "NOAA Southeast Fisheries Science Center, Marine Mammal and Turtle Division",
   "roles": ["producer", "point of contact"]},
]
SEFSC_PROVIDERS = [
  {"name": "NOAA Southeast Fisheries Science Center (SEFSC), Marine Mammal and Turtle Division", "roles": ["producer", "licensor"],
   "url": "https://www.fisheries.noaa.gov/about/southeast-fisheries-science-center",
   "description": "line-transect surveys (vessel 2003-2024, aerial 2011-2018), sightings and the GoMMAPPS spatial density models"},
  {"name": "NOAA National Centers for Environmental Information (NCEI)", "roles": ["host"], "url": SEFSC_NCEI,
   "description": "archive of the density models (accession 0256800, version 2.2)"},
  {"name": "Ocean Metrics", "roles": ["processor", "host"], "url": "https://oceanmetrics.io",
   "description": "survey layers, sighting crosswalk and per-hexagon tables (MarineSensitivity/workflows ingest_sefsc_gm-surveys.qmd)"},
]
SEFSC_SURVEY_LAYERS = ["survey_all", "survey_vessel", "survey_aerial"]
SEFSC_SURVEY_LABELS = {"survey_all": "Surveys, vessel + aerial", "survey_vessel": "Vessel surveys, 2003–2024",
                       "survey_aerial": "Aerial surveys, 2011–2018"}
SEFSC_MONTHS = ["annual"] + [f"{m:02d}" for m in range(1, 13)]
SEFSC_MONTH_LABELS = {"annual": "Annual (surveys: all months)",
                      **{f"{m:02d}": datetime.date(2000, m, 1).strftime("%B") for m in range(1, 13)}}
SEFSC_VARIABLES = ["effort_km", "groups", "individuals", "density", "cv"]
SEFSC_VARIABLE_LABELS = {"effort_km": "Survey effort (km)", "groups": "Sightings (groups)", "individuals": "Individuals sighted",
                         "density": "Density (animals per km²)", "cv": "Coefficient of variation"}
SEFSC_UNITS = {"effort_km": "km", "groups": "count", "individuals": "count", "density": "animals/km2", "cv": "unitless"}
SEFSC_CV_RANGE = [0, 2]    # a fixed 0-2 like the CCE cv, so models compare
SEFSC_MODEL_INTERVAL = ("2003-01-01T00:00:00Z", "2019-12-31T23:59:59Z")   # the surveys the models were fit to (NCEI abstract)
SEFSC_METHOD_DETAIL = (
  "Generalized additive model spatial density models (NOAA SEFSC, GoMMAPPS) of vessel and aerial line-transect "
  "surveys 2003-2019 with monthly averaged oceanographic covariates (2015-2019), predicted per month on 40 km² "
  "hexagons (NCEI 0256800 v2.2): density = abundance per hexagon / Area_km2 and its CV as delivered; annual = the "
  "day-weighted mean of the twelve months, an unmodelled month counting as 0. Survey layers: on-effort length, "
  "sightings and individuals per hexagon and month from the delivered effort segments and sightings.")

# sdm:areas: the density models are predicted per hexagon of their own 40 km2 grid (hexagons.parquet, as delivered
# with NCEI 0256800 v2.2) and the survey layers are tallied on the same hexagons; a surface holds values on them
# only. The hexagons are the `hex` asset of the Collection and of each Item.
SEFSC_AREA = {
  "roles": ["mask"],
  "title": "Gulf model hexagons (40 km²) of the NOAA SEFSC density models (NCEI 0256800 v2.2)",
  "description": (
    "The density models are predicted per hexagon of this grid, as delivered, and the survey layers are tallied "
    "on the same hexagons; every surface holds values on these hexagons only, so a place outside the grid was "
    "not modelled, which is not the same as zero density. The hexagons are the `hex` asset (PMTiles, layer "
    "`hex`, feature id `FID` = HEXID)."),
  "scheme": "prediction_grid",
  "asset": "hex",
}


def sefsc_layer_order(models: list[dict]) -> list[str]:
  """the layer dimension: the three survey layers, then the models alphabetically by their label."""
  return SEFSC_SURVEY_LAYERS + [m["layer"] for m in sorted(models, key=lambda r: r["label"].lower())]


def sefsc_item_id(layer: str, month: str, variable: str) -> str:
  return f"{layer}_{month}_{variable}"


def sefsc_value_range(row: dict) -> list[float]:
  """[0, p98] to 3 significant figures (the max when p98 is not positive; 1 when nothing is); cv a fixed [0, 2]."""
  if row["variable"] == "cv":
    return list(SEFSC_CV_RANGE)
  for k in ("p98", "max"):
    hi = float(row[k])
    if hi > 0:
      return [0, float(f"{hi:.3g}")]
  return [0, 1]


def _sefsc_taxon(m: dict) -> dict:
  group = "turtle" if "sea_turtle" in m["layer"] else "mammal"
  return {"scientific_name": m["scientific_name"], "common_name": m["label"],
          "authorities": {"worms": int(float(m["aphia_id"]))}, "group": group}


def sefsc_collection(models: list[dict], layers: list[dict], bbox: list[float], interval: tuple[str, str],
                     assets: dict, overlays: list[dict], filters: list[dict] | None = None) -> dict:
  """the restricted collection: layer x month x variable over the hexagon grid (values.parquet), the survey overlays
  (`atlas:overlays`, PMTiles assets) and the downloads. `layers` are layers.csv rows (one per values column)."""
  order = sefsc_layer_order(models)
  labels = {**SEFSC_SURVEY_LABELS, **{m["layer"]: m["label"] for m in models}}
  present = {r["layer"] for r in layers}
  if set(order) != present:
    raise ValueError(f"layers.csv layers {sorted(present ^ set(order))} differ from the survey layers + models.csv")
  months = [m for m in SEFSC_MONTHS if any(r["month"] == m for r in layers)]
  variables = [v for v in SEFSC_VARIABLES if any(r["variable"] == v for r in layers)]
  ids = [sefsc_item_id(r["layer"], r["month"], r["variable"]) for r in layers]
  if len(set(ids)) != len(ids):
    raise ValueError("duplicate layer x month x variable in layers.csv")
  for o in overlays:
    if o["asset"] not in assets:
      raise ValueError(f"overlay {o['id']}: asset {o['asset']} is not a collection asset")
  return declared({
    "type": "Collection",
    "stac_version": STAC_VERSION,
    "stac_extensions": [EXT["sdm"], EXT["scientific"], EXT["table"], EXT["datacube"], EXT["contacts"],
                        EXT["version"], EXT["file"]],
    "id": SEFSC_ID,
    "updated": now_rfc3339(),
    "title": "Gulf line-transect surveys and density models, NOAA SEFSC (version 2, under review)",
    "description": (
      "NOAA SEFSC broadscale vessel (2003-2024) and aerial (2011-2018) line-transect survey effort and marine mammal "
      "sightings in the Gulf, with the 19 cetacean and sea turtle spatial density models (NCEI 0256800 v2.2) on their "
      "own 40 km² hexagons. Pick a layer (the surveys, or a density model), a month and a variable to paint the "
      f"hexagons; the sightings, effort lines and hexagons are layers of their own over it ({len(models)} models, "
      f"{len(layers)} hexagon surfaces). UNDER REVIEW: shared by link for review with the provider; not for "
      "distribution. Version 2 of the atlas' SEFSC Gulf layer (version 1: the annual densities as a 0-100 index). "
      "Methods, checks and questions for the provider: README.md."),
    "license": CCE_LICENSE,
    "version": SEFSC_VERSION,
    "deprecated": False,
    "sci:citation": SEFSC_CITATION,
    "contacts": SEFSC_CONTACTS,
    "providers": SEFSC_PROVIDERS,
    "atlas:funders": [],
    "atlas:acknowledgement": SEFSC_ACK,
    "atlas:status": "review",
    "atlas:access": "restricted",
    "atlas:note": SEFSC_NOTE,
    "atlas:survey_citation": SEFSC_SURVEY_CITATION,
    "extent": {"spatial": {"bbox": [bbox]}, "temporal": {"interval": [list(interval)]}},
    "sdm:response_type": "mixed",
    "sdm:method": "density_surface_model",
    "sdm:method_detail": SEFSC_METHOD_DETAIL,
    "sdm:source_authority": "NOAA SEFSC",
    "sdm:temporal_interval": "monthly",
    "cube:dimensions": {
      "layer": {"type": "other", "title": "Layer", "atlas:taxon_dim": True,
                "description": "the survey layers (vessel + aerial, vessel, aerial), then the 19 density models",
                "values": order, "atlas:labels": {k: labels[k] for k in order}},
      "month": {"type": "other", "title": "Month",
                "description": "annual (density models: the day-weighted mean of the 12 months; surveys: all months) or a month",
                "values": months, "atlas:labels": {k: SEFSC_MONTH_LABELS[k] for k in months}},
      "variable": {"type": "other", "title": "Variable",
                   "description": "surveys: effort_km, groups, individuals; density models: density, cv",
                   "values": variables, "atlas:labels": {k: SEFSC_VARIABLE_LABELS[k] for k in variables}},
    },
    "summaries": {"layer": order, "month": months, "variable": variables,
                  "sdm:response_type": ["density", "uncertainty", "mixed"]},
    "atlas:overlays": overlays,
    **({"atlas:overlay_filters": filters} if filters else {}),
    "assets": dict(assets),
    "links": [
      {"rel": "root", "href": "./collection.json", "type": JSON_T},
      {"rel": "self", "href": "./collection.json", "type": JSON_T},
      *[{"rel": "item", "href": f"./items/{i}.json", "type": "application/geo+json", "title": r["title"]}
        for i, r in zip(ids, layers)],
      {"rel": "items", "href": "./items.json", "type": "application/geo+json",
       "title": f"All {len(ids)} Items in one FeatureCollection (the same objects as items/*.json)"},
      {"rel": "describedby", "href": "./README.md", "type": MD_T, "title": "Methods, checks, questions for the provider, credits"},
      dict(SEFSC_PREDECESSOR),
      {"rel": "via", "href": SEFSC_NCEI, "type": "text/html", "title": "NCEI accession 0256800 (the density models)"},
      {"rel": "describedby", "href": SEFSC_NCEI_ISO, "type": "text/html", "title": "NCEI 0256800 metadata (ISO 19115-2)"},
      {"rel": "license", "href": CCE_LICENSE_URL, "type": "text/html", "title": SEFSC_LICENSE_TITLE},
    ],
  })


def sefsc_items(models: list[dict], layers: list[dict], bbox: list[float],
                intervals: dict[str, tuple[str, str]]) -> dict[str, dict]:
  """one Item per values column (layers.csv row), id {layer}_{month}_{variable}, painted from ../values.parquet by FID.
  `intervals` maps each survey layer to its (start, end); the models take SEFSC_MODEL_INTERVAL. A density-model Item
  carries `atlas:overlay_filter` (the sightings whose `models` holds |<layer>|)."""
  by_layer = {m["layer"]: m for m in models}
  items = {}
  for r in layers:
    lyr, mon, var, col = r["layer"], r["month"], r["variable"], r["column"]
    iid = sefsc_item_id(lyr, mon, var)
    survey = lyr in SEFSC_SURVEY_LAYERS
    m = by_layer.get(lyr)
    if not survey and m is None:
      raise ValueError(f"{col}: layer {lyr} is neither a survey layer nor in models.csv")
    start, end = intervals[lyr] if survey else SEFSC_MODEL_INTERVAL
    props = {
      "title": r["title"],
      "description": r["description"] + " Under review.",
      "datetime": None, "start_datetime": start, "end_datetime": end,
      "atlas:dims": {"layer": lyr, "month": mon, "variable": var},
      "atlas:metric": var,
      "atlas:value_range": sefsc_value_range(r),
      "atlas:n_hex": int(float(r["n_hex"])),
      "atlas:p98": float(f"{float(r['p98']):.6g}"),
      "sdm:response_type": "mixed" if survey else ("density" if var == "density" else "uncertainty"),
      "sdm:method": "line_transect_survey" if survey else "density_surface_model",
      "sdm:source_authority": "NOAA SEFSC",
      "sdm:temporal_interval": "annual" if mon == "annual" else "monthly",
      "sdm:climatological": not survey,
      "sdm:value_unit": SEFSC_UNITS[var],
      "sdm:value_range": [float(f"{float(r['min']):.6g}"), float(f"{float(r['max']):.6g}")],
    }
    if not survey:
      props["sdm:taxon"] = _sefsc_taxon(m)
      props["atlas:overlay_filter"] = {"field": "models", "token": lyr}
    items[iid] = {
      "type": "Feature",
      "stac_version": STAC_VERSION,
      "stac_extensions": [EXT["sdm"], EXT["table"]],
      "id": iid,
      "bbox": bbox,
      "geometry": bbox_polygon(bbox),
      "properties": props,
      "links": [
        {"rel": "root",       "href": "../collection.json", "type": JSON_T},
        {"rel": "parent",     "href": "../collection.json", "type": JSON_T},
        {"rel": "collection", "href": "../collection.json", "type": JSON_T},
        {"rel": "self",       "href": f"./{iid}.json", "type": "application/geo+json"},
      ],
      "assets": {
        "values": {"href": "../values.parquet", "type": PARQUET, "roles": ["data"], "title": f"{col} by FID",
                   "atlas:key_column": "FID", "atlas:value_column": col,
                   "table:columns": [{"name": "FID", "type": "int64"}, {"name": col, "type": "double"}]},
        # the collection's hexagon tiles, here as the geometry of the Item's sdm:areas (role `area`); the app draws
        # an Item's own `hex` asset as it draws the collection's (the same file, layer and id field)
        "hex": {"href": "../hex.pmtiles", "type": PMTILES, "roles": ["area"],
                "title": "40 km² model hexagons (geometry + FID = HEXID only)", "pmtiles:layers": ["hex"],
                "atlas:id_field": "FID"},
      },
      "collection": SEFSC_ID,
    }
  return sdm_value_columns({k: declared(v) for k, v in items.items()})


# ---- sdm:areas and sdm:reviews (optional, per collection) ----
# what limited a collection's models, and who reviewed its surfaces: {<collection id>: {"areas": [...], "reviews":
# [...]}}, both optional, written by `declared` into the Collection and each of its Items and checked against the
# stac-sdm 1.1.0 schema by stacsdm4py (the keys and the rules: `sdm.declare`, pipeline/README.md "sdm:areas and
# sdm:reviews"). An area is declared only where the inputs record it: a collection whose models were not limited to
# an area has no entry (aquamaps_native is global), and a place of the gazetteer is named (`gazetteer`
# https://oceanmetrics.io/places with `ids`) only by an id the gazetteer really holds.
SDM_DECLARED: dict[str, dict[str, list[dict]]] = {
  "biotrack_indicators": {"areas": [BIOTRACK_AREA]},
  "biotrack_species":    {"areas": [BIOTRACK_AREA]},
  CCE_ID:                {"areas": [CCE_AREA]},
  SEFSC_ID:              {"areas": [SEFSC_AREA]},
}


def declared(doc: dict) -> dict:
  """`doc`, a Collection or an Item of this pipeline, with the `sdm:areas` and `sdm:reviews` its collection declares
  in `SDM_DECLARED` (none: left as it is), each checked by stacsdm4py (`sdm.declare`)."""
  cid = doc.get("id") if doc.get("type") == "Collection" else doc.get("collection")
  return sdm.declare(doc, SDM_DECLARED.get(cid))


# ---- root catalog ----

# the AquaMaps EOV share product: staged and uploaded by oceanmetrics/workflows/aquamaps_eov.qmd; only the root
# catalog (this file's output) links it
EOV_TITLE = "AquaMaps EOV share"

# the catalog as it is published, on the public storage host: the copy other writers add their links to
PUBLISHED_CATALOG = storage.store("atlas/catalog.json")

# ---- the community catalog (optional, off by default) ----
# community models are published by the hosted publish Worker (platform: workers/publish) into a store of its own,
# behind its own public address, with its own root catalog.json: nothing of it lives under atlas/, and the Worker
# does not write to the Atlas root. The Atlas root links that catalog with ONE `child` link, written by this
# pipeline, and only when the address is configured: the environment variable ATLAS_COMMUNITY_CATALOG, the https
# address of the community catalog.json. Unset or empty (the default): no link is written. No address is built in.
COMMUNITY_ENV = "ATLAS_COMMUNITY_CATALOG"
COMMUNITY_TITLE = "Community models"
# the link field that marks the community link as this pipeline's own, so that a rebuild replaces it (the address
# changed) or drops it (the setting unset) and never carries the old one over as another writer's
COMMUNITY_MARK = "atlas:community"
_HTTPS_RE = re.compile(r"^https://[A-Za-z0-9.-]+(:\d+)?/\S+$")


def community_catalog(env=None) -> str | None:
  """the address of the community catalog, from the setting `ATLAS_COMMUNITY_CATALOG` (`env`: a mapping, default the
  process environment), or None when it is unset or empty. Raises ValueError on a value that is not the https
  address of a JSON file: a mistyped setting stops the build, it does not write a broken link."""
  v = (os.environ if env is None else env).get(COMMUNITY_ENV, "").strip()
  if not v:
    return None
  if not _HTTPS_RE.match(v) or not v.endswith(".json"):
    raise ValueError(f"{COMMUNITY_ENV}={v!r}: not the https address of a catalog.json")
  return v


def community_link(href: str) -> dict:
  """the one `child` link from the Atlas root to the community catalog at `href`."""
  return {"rel": "child", "href": href, "type": JSON_T, "title": COMMUNITY_TITLE, COMMUNITY_MARK: True}


def is_foreign_child(link: dict) -> bool:
  """a `child` link of the published root catalog that this pipeline did not write, and so must not drop: an absolute
  href outside the stores this pipeline links (`MANAGED_BASES`) that is not its own community link (`COMMUNITY_MARK`).
  Every other child is the pipeline's: `root_catalog` writes it or it is stale."""
  h = link.get("href")
  if link.get("rel") != "child" or not isinstance(h, str) or link.get(COMMUNITY_MARK):
    return False
  return h.startswith(("http://", "https://")) and not h.startswith(MANAGED_BASES)


def root_catalog(external_children: list[dict], published: dict | None = None, community: str | None = None) -> dict:
  """OceanMetrics Atlas root; the restricted species collection is deliberately absent. `community` is the address
  of the community catalog (`community_catalog()`; None: not linked): one child link, after the pipeline's other
  children. `published` is the catalog as it is published now: its child links of other writers (`is_foreign_child`)
  are carried over as they are, after the pipeline's own, once each."""
  cat = _root_catalog(external_children)
  if community:
    if any(l["rel"] == "child" and l["href"] == community for l in cat["links"]):
      raise ValueError(f"{COMMUNITY_ENV}={community!r}: already a child of the Atlas root")
    cat["links"].append(community_link(community))
  seen = {l["href"] for l in cat["links"] if l["rel"] == "child"}
  for l in (published or {}).get("links") or []:
    if isinstance(l, dict) and is_foreign_child(l) and l["href"] not in seen:
      seen.add(l["href"])
      cat["links"].append(dict(l))
  return cat


def _root_catalog(external_children: list[dict]) -> dict:
  return {
    "type": "Catalog",
    "stac_version": STAC_VERSION,
    "stac_extensions": [EXT["portolan"]],
    "id": "oceanmetrics-atlas",
    "updated": now_rfc3339(),
    "title": "OceanMetrics Atlas",
    "description": (
      "Maps of species distribution and biodiversity products: the AquaMaps EOV share, MBON BioTrack richness and uncertainty "
      "indicators, AquaMaps habitat suitability (native 0.5 degree and global 0.05 degree), plus the MarineSensitivity SDM collections by reference. Supported by the Marine Minerals Administration (MMA) and the "
      "Marine Biodiversity Observation Network (MBON). Built by OceanMetrics."),
    "links": [
      {"rel": "root", "href": "./catalog.json", "type": JSON_T, "title": "OceanMetrics Atlas"},
      {"rel": "self", "href": "./catalog.json", "type": JSON_T},
      {"rel": "describedby", "href": "./README.md", "type": MD_T, "title": "Human-readable documentation"},
      {"rel": "agents", "href": "./AGENTS.md", "type": MD_T, "title": "Agent/LLM usage guide"},
      # aquamaps_eov is FIRST: the atlas opens on the first child (its `all` x `risk` item), see CHANGELOG 0.2.0.
      # It is written and uploaded by oceanmetrics/workflows/aquamaps_eov.qmd, not built here.
      {"rel": "child", "href": "./aquamaps_eov/collection.json", "type": JSON_T, "title": EOV_TITLE},
      {"rel": "child", "href": "./biotrack_indicators/collection.json", "type": JSON_T,
       "title": "MBON BioTrack biodiversity indicators"},
      {"rel": "child", "href": "./aquamaps_native/collection.json", "type": JSON_T,
       "title": "AquaMaps habitat suitability (native 0.5° and global 0.05°)"},
      # the obis-h3 release's stable collection (obisindicators 0.11, absolute hrefs into the current release), by
      # absolute href in its own picker group (`atlas:group`, read by the app's catalog loader)
      *[{"rel": "child", "href": c["href"], "type": JSON_T, "title": c["title"], "atlas:group": c["group"]}
        for c in OBIS_CHILDREN],
      *[{"rel": "child", "href": c["href"], "type": JSON_T, "title": c["title"]} for c in external_children],
    ],
  }


# the obis-h3 STAC collection (h3 profile 1.1): one stable url, rewritten by each obis-h3 refresh after latest.json
OBIS_H3_COLLECTION = storage.store("obis-h3/collection.json")
OBIS_CHILDREN = [
  {"href": OBIS_H3_COLLECTION, "title": "OBIS biodiversity indicators on H3", "group": "obis"},
]

MST_STAC = "https://file.marinesensitivity.org/stac"
# where the children this pipeline links by absolute href live: MarineSensitivity and the OceanMetrics storage host,
# and the hosts the bucket answered on before the freeze (a published catalog that still names one of them for a
# child this pipeline writes holds a stale link, not another writer's: it is replaced, never kept beside the new one)
MANAGED_BASES = (MST_STAC + "/", storage.STORAGE + "/", *(h + "/" for h in storage.LEGACY_HOSTS))
# the v7 collections are linked one by one (ids msens-v7-<key>, titles as the MST STAC states them), not through the v7
# parent: the parent also lists `am_0.05`, the USA-clipped AquaMaps downscale that `aquamaps_native` replaces with the
# global v8 one. Checked against https://file.marinesensitivity.org/stac/v7/collection.json on 2026-10-15.
MST_V7_CHILDREN = [
  ("ms_merge", "Merged Model"),
  ("rng_iucn", "IUCN Range"),
  ("rng_fws", "FWS Range"),
  ("bl", "BirdLife Range"),
  ("ch_nmfs", "NMFS Critical Habitat"),
  ("ch_fws", "FWS Critical Habitat"),
  ("ca_nmfs", "NMFS Core Area"),
  ("rng_turtle_swot_dps", "SWOT+DPS Turtle Range"),
]
# v8 `am` (AquaMaps) is deliberately not a child: the OceanMetrics `aquamaps_native` collection is the AquaMaps entry
EXTERNAL_CHILDREN = [
  *[{"href": f"{MST_STAC}/v7/{k}/collection.json", "title": t} for k, t in MST_V7_CHILDREN],
  {"href": f"{MST_STAC}/v8/gm/collection.json", "title": "NOAA SEFSC (density)"},
  {"href": f"{MST_STAC}/v8/nc/collection.json", "title": "NOAA NCCOS (density)"},
]


# ---- structural checks (offline) ----

REQUIRED_SDM = ["sdm:response_type", "sdm:method", "sdm:source_authority", "sdm:temporal_interval"]


def check_stac_required(obj: dict) -> list[str]:
  """returns problems: missing stac fields, sdm core fields, or missing extension url."""
  bad = []
  kind = obj.get("type")
  for k in ("type", "stac_version", "id", "links"):
    if k not in obj:
      bad.append(f"missing {k}")
  if kind == "Collection":
    for k in ("description", "license", "extent"):
      if k not in obj:
        bad.append(f"missing {k}")
    src = obj
  elif kind == "Feature":
    for k in ("geometry", "bbox", "properties", "assets"):
      if k not in obj:
        bad.append(f"missing {k}")
    src = obj.get("properties", {})
  else:
    return bad
  if kind == "Feature" or "sdm:response_type" in obj:
    bad += [f"missing {k}" for k in REQUIRED_SDM if k not in src]
    if EXT["sdm"] not in obj.get("stac_extensions", []):
      bad.append("stac-sdm 1.1.0 extension not declared")
  return bad


# ---- file:size and file:checksum on local assets ----

def multihash_sha256(path: Path, cache: dict | None = None) -> str:
  """sha256 as a multihash hex string (0x12 0x20 prefix), as the file extension asks."""
  key = str(path)
  if cache is not None and key in cache:
    return cache[key]
  h = hashlib.sha256()
  with open(path, "rb") as f:
    while block := f.read(1 << 20):
      h.update(block)
  out = "1220" + h.hexdigest()
  if cache is not None:
    cache[key] = out
  return out


def add_file_info(obj: dict, base_dir: Path, cache: dict | None = None) -> dict:
  """add file:size and file:checksum to every asset whose href is a relative path that exists."""
  for a in obj.get("assets", {}).values():
    if a["href"].startswith("http"):
      continue
    p = (Path(base_dir) / a["href"]).resolve()
    if p.exists():
      a["file:size"] = p.stat().st_size
      a["file:checksum"] = multihash_sha256(p, cache)
  if any("file:size" in a for a in obj.get("assets", {}).values()) and EXT["file"] not in obj["stac_extensions"]:
    obj["stac_extensions"].append(EXT["file"])
  return obj

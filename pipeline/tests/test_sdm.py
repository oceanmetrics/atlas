"""stac-sdm 1.1.0 in the writers (atlas_pipeline/sdm.py, stac.SDM_DECLARED), one test per rule.

Regressions of the harvest of the published catalog (2026-12-03), each reproduced first from the writer's own output:
  sefsc_gm       Items with `sdm:temporal_interval: annual` and `sdm:response_type: uncertainty` (1.1.0 values) under
                 the 1.0.0 identifier -> every document names 1.1.0
  aquamaps_eov   Items written by oceanmetrics/workflows R/eov_share.R (`stac_item_eov`), rewritten here by
                 `build.py cog-assets`: `sdm:env_datetime` a string, the datacube extension declared without
                 `cube:dimensions` -> `sdm.conform`, in `cog-assets` and `sdm-conform`
  check          `uv run pipeline/build.py check --validate` raised ModuleNotFoundError (build.py's own environment
                 had no stacsdm4py) and judged the item index as a diagnostics bundle
"""

import copy
import json
import re
import shutil
import sys
from pathlib import Path

import numpy as np
import pytest
from rasterio.transform import from_origin
from stacsdm4py import SDM_1_0_0, SDM_1_0_0_ALIAS, SDM_1_1_0, validate

from atlas_pipeline import aquamaps as aq
from atlas_pipeline import biotrack as bt
from atlas_pipeline import cli, profiles, sdm, sefsc_gm, stac, swfsc_cce

sys.path.insert(0, str(Path(__file__).resolve().parent))
import test_aquamaps  # noqa: E402
import test_check  # noqa: E402
import test_cog  # noqa: E402
import test_sefsc_gm  # noqa: E402
import test_stac  # noqa: E402
import test_swfsc_cce  # noqa: E402

DATACUBE = stac.EXT["datacube"]
HAS_TILES = shutil.which("tippecanoe") is not None and shutil.which("pmtiles") is not None
# one Item exactly as workflows R/eov_share.R writes it: `stac_item_eov("fish", "risk", n_taxa = 12345L, q99 = 0.5)`
# through `write_stac_json` (workflows aefdebf, 2026-12-03); the content is the writer's, the whitespace prettier's
EOV_ITEM = Path(__file__).resolve().parent / "fixtures" / "eov_share" / "fish_risk.json"


# ---- what the writers build ----

def sefsc_docs() -> tuple[dict, dict[str, dict]]:
  _, layers = test_sefsc_gm.values_fixture()
  bbox = [-98, 18, -80, 31]
  assets = {o["id"]: {"href": f"./{o['id']}.pmtiles", "type": stac.PMTILES, "roles": ["overlay"],
                      "pmtiles:layers": [o["id"]]} for o in sefsc_gm.OVERLAYS}
  assets["hex"] = {"href": "./hex.pmtiles", "type": stac.PMTILES, "roles": ["data"], "pmtiles:layers": ["hex"]}
  coll = stac.sefsc_collection(test_sefsc_gm.MODELS, layers, bbox, ("2003-01-01T00:00:00Z", "2024-12-31T23:59:59Z"),
                               assets, sefsc_gm.overlays_block(test_sefsc_gm._fields()))
  return coll, stac.sefsc_items(test_sefsc_gm.MODELS, layers, bbox, test_sefsc_gm._intervals())


def species_docs() -> tuple[dict, dict[str, dict]]:
  rows = test_stac.taxa_rows()
  rng = {(r["aphia_id"], s): (0.0, 0.9) for r in rows for s in bt.SEASONS}
  return stac.species_collection(test_stac.BBOX, rows, 3, 10, {}), stac.species_items(test_stac.BBOX, rows, rng)


def written() -> dict[str, tuple[dict, dict[str, dict]]]:
  """{collection id: (the Collection, its Items)} of every builder, from the synthetic inputs of their own tests."""
  return {
    "biotrack_indicators": (test_stac.make_collection(), stac.indicator_items(test_stac.BBOX, test_stac.ranges())),
    "biotrack_species": species_docs(),
    stac.CCE_ID: test_swfsc_cce.collection_and_items(),
    stac.SEFSC_ID: sefsc_docs(),
    aq.COLLECTION_ID: (test_aquamaps.make_collection(), {}),
  }


def documents() -> dict[str, dict]:
  out = {}
  for cid, (coll, items) in written().items():
    out[cid] = coll
    out |= {f"{cid}/{iid}": it for iid, it in items.items()}
  return out


def area_advice(doc: dict) -> list[str]:
  return [f"{i.pointer}: {i.message}" for i in validate(doc, advice=True).advice if i.rule.startswith("area")]


# ---- the identifier: every Item and Collection names stac-sdm 1.1.0 ----

def test_every_item_and_collection_names_stac_sdm_1_1_0_and_validates():
  docs = documents()
  assert {d["type"] for d in docs.values()} == {"Collection", "Feature"} and len(docs) > 50
  assert stac.EXT["sdm"] == sdm.IDENTIFIER == SDM_1_1_0 == "https://oceanmetrics.io/stac-sdm/v1.1.0/schema.json"
  for name, d in docs.items():
    assert d["stac_extensions"].count(SDM_1_1_0) == 1, name
    assert not any(u in (SDM_1_0_0, SDM_1_0_0_ALIAS) for u in d["stac_extensions"]), name
    assert stac.check_stac_required(d) == [], name
    res = validate(d, advice=False)   # the stac-sdm 1.1.0 schema and STAC core are bundled: offline
    assert res.ok and res.schemas == ["sdm-1.1.0"] and "stac-core-1.1.0" in res.checks, f"{name}: {res.summary()}"


def test_check_stac_required_asks_for_the_1_1_0_identifier():
  item = next(iter(stac.indicator_items(test_stac.BBOX, test_stac.ranges()).values()))
  item["stac_extensions"] = [SDM_1_0_0 if u == SDM_1_1_0 else u for u in item["stac_extensions"]]
  assert stac.check_stac_required(item) == ["stac-sdm 1.1.0 extension not declared"]


def test_the_repointed_aquamaps_collection_names_1_1_0_even_when_the_live_one_names_1_0_0(tmp_path):
  """`build.py aquamaps-registry` rewrites the PUBLISHED collection.json, which names 1.0.0 until it is republished."""
  aq.build(tmp_path / "v1", tables=test_aquamaps.tables(), use_thumbnail=False, log=lambda m: None)
  d = tmp_path / "v1" / "aquamaps_native"
  live = json.loads((d / "collection.json").read_text())
  live["stac_extensions"] = [SDM_1_0_0 if u == SDM_1_1_0 else u for u in live["stac_extensions"]]
  import pyarrow as pa
  import pyarrow.parquet as pq
  t = pq.read_table(d / "registry.parquet")
  for col in aq.COPY_COLUMNS:
    t = t.append_column(pa.field(col, pa.string()), pa.array([None] * t.num_rows, pa.string()))
  pq.write_table(t, tmp_path / "v2.parquet")
  out = aq.registry_version_collection(live, tmp_path / "v2.parquet")
  assert out["stac_extensions"] == [SDM_1_1_0 if u == SDM_1_0_0 else u for u in live["stac_extensions"]]
  assert SDM_1_0_0 in live["stac_extensions"]   # the input is not changed
  assert validate(out, advice=False).ok


# ---- regression: sefsc_gm Items used 1.1.0 values under the 1.0.0 identifier ----

def test_regression_sefsc_annual_and_uncertainty_items_are_valid_under_the_identifier_they_name():
  """harvest 2026-12-03: published sefsc_gm Items were invalid, `sdm:temporal_interval: annual` and
  `sdm:response_type: uncertainty` being 1.1.0 values under the 1.0.0 identifier (`stac.sefsc_items`)."""
  _, items = sefsc_docs()
  annual = [i for i in items.values() if i["properties"]["sdm:temporal_interval"] == "annual"]
  cv = [i for i in items.values() if i["properties"]["sdm:response_type"] == "uncertainty"]
  assert annual and cv
  for it in annual + cv:
    # the defect: the Item as it was published (1.0.0 identifier, none of the fields 1.1.0 added)
    old = copy.deepcopy(it)
    old["stac_extensions"] = [SDM_1_0_0 if u == SDM_1_1_0 else u for u in old["stac_extensions"]]
    del old["properties"]["sdm:areas"], old["assets"]["hex"], old["assets"]["values"]["sdm:value_column"]
    res = validate(old, advice=False)
    assert not res.ok and {e.pointer for e in res.errors} <= {"/properties/sdm:temporal_interval",
                                                              "/properties/sdm:response_type"}, res.summary()
    # as written now
    res = validate(it, advice=False)
    assert res.ok and res.schemas == ["sdm-1.1.0"], f"{it['id']}: {res.summary()}"


# ---- regression: the aquamaps_eov Items of workflows R/eov_share.R ----

def eov_written() -> dict:
  return json.loads(EOV_ITEM.read_text())


def test_regression_the_eov_item_as_its_writer_writes_it_has_the_two_defects_of_the_harvest():
  it = eov_written()
  assert it["properties"]["sdm:env_datetime"] == "2019-10"
  res = validate(it, advice=False)
  assert [(e.schema, e.pointer) for e in res.errors] == [("sdm-1.0.0", "/properties/sdm:env_datetime")]
  assert DATACUBE in it["stac_extensions"] and "cube:dimensions" not in it["properties"]
  assert not any("cube:dimensions" in a for a in it["assets"].values())


def test_conform_clears_both_and_names_1_1_0_and_changes_nothing_else():
  it = eov_written()
  changes = sdm.conform(it)
  assert len(changes) == 3 and all(isinstance(c, str) for c in changes)
  before = eov_written()
  assert it["stac_extensions"] == [SDM_1_1_0, *[u for u in before["stac_extensions"][1:] if u != DATACUBE]]
  assert it["properties"]["sdm:env_datetime"] == ["2019-10-01T00:00:00Z", "2019-10-31T23:59:59Z"]
  res = validate(it, advice=False)
  assert res.ok and res.schemas == ["sdm-1.1.0"] and "stac-core-1.1.0" in res.checks, res.summary()
  # only those two keys differ
  before["stac_extensions"], before["properties"]["sdm:env_datetime"] = it["stac_extensions"], it["properties"]["sdm:env_datetime"]
  assert it == before
  assert sdm.conform(it) == [] and it == before   # a second run changes nothing


@pytest.mark.network
def test_the_conformed_eov_item_passes_every_declared_extension_schema():
  it = eov_written()
  res = validate(it, network=True, advice=False)
  assert ("datacube-v2.2.0", "/properties/cube:dimensions") in [(e.schema, e.pointer) for e in res.errors]   # the defect
  sdm.conform(it)
  res = validate(it, network=True, advice=False)
  assert res.ok and res.skipped == [], res.summary()


@pytest.mark.parametrize(("value", "interval"), [
  ("2019-10", ["2019-10-01T00:00:00Z", "2019-10-31T23:59:59Z"]),
  ("2019", ["2019-01-01T00:00:00Z", "2019-12-31T23:59:59Z"]),
  ("2020-02", ["2020-02-01T00:00:00Z", "2020-02-29T23:59:59Z"]),   # a leap year
  ("2019-10-07", ["2019-10-07T00:00:00Z", "2019-10-07T23:59:59Z"]),
  ("2019-10-01T00:00:00Z", ["2019-10-01T00:00:00Z", "2019-10-01T00:00:00Z"]),   # an instant
])
def test_env_interval_is_the_period_a_date_names(value, interval):
  assert sdm.env_interval(value) == interval


@pytest.mark.parametrize("value", ["October 2019", "2019-13", "2019-02-30", "10/2019", "", "2019-10/2019-12"])
def test_env_interval_refuses_what_it_cannot_read(value):
  with pytest.raises(ValueError):
    sdm.env_interval(value)


def test_conform_keeps_the_datacube_extension_of_a_document_that_has_dimensions_and_an_interval_already_one():
  coll = test_stac.make_collection()   # a Collection with cube:dimensions
  coll["stac_extensions"] = [SDM_1_0_0_ALIAS if u == SDM_1_1_0 else u for u in coll["stac_extensions"]] + [SDM_1_0_0]
  coll["sdm:env_datetime"] = ["2000-01-01T00:00:00Z", None]
  assert sdm.conform(coll) == ["stac_extensions: the stac-sdm 1.0.0 identifier replaced by the 1.1.0 one"]
  assert DATACUBE in coll["stac_extensions"] and coll["stac_extensions"].count(SDM_1_1_0) == 1
  assert coll["sdm:env_datetime"] == ["2000-01-01T00:00:00Z", None]
  # an asset's own sdm:env_datetime is read too; a Catalog is left alone
  it = eov_written()
  del it["properties"]["sdm:env_datetime"]
  it["assets"]["cog"]["sdm:env_datetime"] = "2019"
  assert any(c.startswith("/assets/cog/sdm:env_datetime") for c in sdm.conform(it))
  assert it["assets"]["cog"]["sdm:env_datetime"] == ["2019-01-01T00:00:00Z", "2019-12-31T23:59:59Z"]
  cat = stac.root_catalog([])
  assert sdm.conform(cat) == [] and cat == {**stac.root_catalog([]), "updated": cat["updated"]}


def nine_band_tif(path: Path) -> Path:
  """an EOV-shaped score COG at 0.5 degree with the nine bands the writer's `raster:bands` lists."""
  a = np.full((360, 720), 255, dtype="uint8")
  a[60:300, :] = np.random.default_rng(5).integers(0, 89, (240, 720))
  return test_cog.write_tif(path, [a] * 9, from_origin(-180, 90, 0.5, 0.5), nodata=255, compress="deflate")


def test_cog_assets_writes_the_eov_item_valid(tmp_path):
  """the path the published Items took: R/eov_share.R writes them, `build.py cog-assets` rewrites them in place."""
  tif = nine_band_tif(tmp_path / "score_risk.tif")
  p = tmp_path / "items" / "fish_risk.json"
  stac.write_json(p, eov_written())
  assert cli.main(["cog-assets", str(p), str(tif)]) == 0
  it = json.loads(p.read_text())
  assert SDM_1_1_0 in it["stac_extensions"] and SDM_1_0_0 not in it["stac_extensions"] and DATACUBE not in it["stac_extensions"]
  assert it["properties"]["sdm:env_datetime"] == ["2019-10-01T00:00:00Z", "2019-10-31T23:59:59Z"]
  assert "cog_3857" in it["assets"] and profiles.check_cog_assets(it) == []
  assert validate(it, advice=False).ok


def test_cog_assets_refuses_an_item_that_fails_the_stac_sdm_schema(tmp_path):
  tif = nine_band_tif(tmp_path / "score_risk.tif")
  bad = eov_written()
  bad["properties"]["sdm:temporal_interval"] = "weekly"
  p = tmp_path / "items" / "fish_risk.json"
  stac.write_json(p, bad)
  with pytest.raises(ValueError, match="sdm:temporal_interval"):
    cli.cog_assets([p], tif)


def old_collection() -> dict:
  """a Collection as a 1.0.0 writer leaves it: the 1.0.0 identifier, `cube:dimensions`, no 1.1.0 field."""
  coll = test_stac.make_collection()
  coll["stac_extensions"] = [SDM_1_0_0 if u == SDM_1_1_0 else u for u in coll["stac_extensions"]]
  del coll["sdm:areas"]
  return coll


def test_sdm_conform_rewrites_the_documents_in_place_once(tmp_path):
  item, coll = tmp_path / "items" / "fish_risk.json", tmp_path / "collection.json"
  stac.write_json(item, eov_written())
  stac.write_json(coll, old_collection())
  assert cli.main(["sdm-conform", "--offline", str(item), str(coll)]) == 0
  it, c = json.loads(item.read_text()), json.loads(coll.read_text())
  assert it["properties"]["sdm:env_datetime"] == ["2019-10-01T00:00:00Z", "2019-10-31T23:59:59Z"]
  assert SDM_1_1_0 in it["stac_extensions"] and DATACUBE not in it["stac_extensions"]
  assert SDM_1_1_0 in c["stac_extensions"] and DATACUBE in c["stac_extensions"] and "cube:dimensions" in c
  assert validate(it, advice=False).ok and validate(c, advice=False).ok
  # a second run finds nothing to change and leaves the files alone
  stamp = (item.stat().st_mtime_ns, coll.stat().st_mtime_ns)
  assert cli.sdm_conform([item, coll], network=False) == {str(item): [], str(coll): []}
  assert (item.stat().st_mtime_ns, coll.stat().st_mtime_ns) == stamp


def test_sdm_conform_writes_nothing_when_a_document_stays_invalid_or_cannot_be_read(tmp_path):
  good, bad = tmp_path / "fish_risk.json", tmp_path / "all_risk.json"
  stac.write_json(good, eov_written())
  for fault in ({"sdm:temporal_interval": "weekly"}, {"sdm:env_datetime": "October 2019"}):
    doc = eov_written()
    doc["properties"] |= fault
    stac.write_json(bad, doc)
    assert cli.main(["sdm-conform", "--offline", str(good), str(bad)]) == 1
    assert json.loads(good.read_text()) == eov_written()   # all or nothing: the valid one is not written either
  stac.write_json(bad, stac.root_catalog([]))
  with pytest.raises(ValueError, match="not a STAC Item or Collection"):
    cli.sdm_conform([bad], network=False)


# ---- sdm:areas: declared where the inputs record the area that limited the models ----

def test_the_collections_whose_inputs_record_a_study_area_declare_it_as_a_mask():
  w = written()
  assert set(stac.SDM_DECLARED) == {"biotrack_indicators", "biotrack_species", stac.CCE_ID, stac.SEFSC_ID}
  want = {"biotrack_indicators": stac.BIOTRACK_AREA, "biotrack_species": stac.BIOTRACK_AREA,
          stac.CCE_ID: stac.CCE_AREA, stac.SEFSC_ID: stac.SEFSC_AREA}
  for cid, area in want.items():
    coll, items = w[cid]
    assert coll["sdm:areas"] == [area] and area["roles"] == ["mask"] and area["title"] and area["description"]
    assert items and all(it["properties"]["sdm:areas"] == [area] for it in items.values())
    for doc in [coll, *items.values()]:
      assert area_advice(doc) == [], doc["id"]   # each gives a geometry a client can fetch, under the role `area`
    # no place of the gazetteer is named: no input names a place id of https://oceanmetrics.io/places
    assert "gazetteer" not in area and "ids" not in area


def test_an_area_asset_is_the_hexagon_grid_and_has_the_role_area():
  w = written()
  for cid in ("biotrack_indicators", "biotrack_species", stac.SEFSC_ID):
    coll, items = w[cid]
    assert stac.SDM_DECLARED[cid]["areas"][0]["asset"] == "hex"
    assert coll["assets"]["hex"]["roles"] == ["data", "area"] and coll["assets"]["hex"]["type"] == stac.PMTILES
    for it in items.values():
      hx = it["assets"]["hex"]
      assert "area" in hx["roles"] and hx["type"] == stac.PMTILES and hx["pmtiles:layers"] == ["hex"]
  # BioTrack Items already drew their own hex asset: it stays a data asset; a sefsc_gm Item's is its area only, the
  # collection's file (the app draws an Item's own `hex` asset as it draws the collection's)
  assert all(it["assets"]["hex"]["roles"] == ["data", "area"] for it in w["biotrack_indicators"][1].values())
  assert all(it["assets"]["hex"] == {"href": "../hex.pmtiles", "type": stac.PMTILES, "roles": ["area"],
                                     "title": "40 km² model hexagons (geometry + FID = HEXID only)",
                                     "pmtiles:layers": ["hex"], "atlas:id_field": "FID"}
             for it in w[stac.SEFSC_ID][1].values())
  # the CCE study area has no geometry in the inputs: the dataset it comes from, no asset
  assert stac.CCE_AREA["href"] == stac.CCE_INPORT and "asset" not in stac.CCE_AREA
  assert not any("area" in a.get("roles", []) for it in w[stac.CCE_ID][1].values() for a in it["assets"].values())


def test_a_collection_whose_inputs_record_no_area_gets_none():
  coll, _ = written()[aq.COLLECTION_ID]   # aquamaps_native: global surfaces
  assert "sdm:areas" not in coll and "sdm:reviews" not in coll
  assert not any("sdm:reviews" in d or "sdm:reviews" in d.get("properties", {}) for d in documents().values())


# ---- sdm:areas and sdm:reviews declared in a collection's config ----

REVIEW = {"reviewer": {"name": "A. Reviewer", "id": "https://orcid.org/0000-0002-1825-0097", "affiliation": "Example Lab"},
          "date": "2026-12-01", "rating": 4, "comment": "Matches the shelf-break distribution; too high inshore.",
          "version": "2019.10"}
# a synthetic entry: example.org is no gazetteer, and no collection of the pipeline names one
REALMS = {"roles": ["background", "mask"], "title": "Marine realms that hold at least one record",
          "scheme": "marine_realms", "gazetteer": "https://example.org/places", "ids": ["marine_realms:3", 11]}


def test_a_collection_config_declares_areas_and_reviews_checked_by_stacsdm4py(monkeypatch):
  monkeypatch.setitem(stac.SDM_DECLARED, aq.COLLECTION_ID, {"areas": [REALMS], "reviews": [REVIEW]})
  coll = test_aquamaps.make_collection()
  assert coll["sdm:areas"] == [REALMS] and coll["sdm:reviews"] == [REVIEW]
  res = validate(coll, advice=True)
  assert res.ok and not [i for i in res.advice if i.rule.startswith("area")], res.summary()


def test_a_declaration_with_items_goes_to_those_items_only(monkeypatch):
  entry = {"areas": [stac.BIOTRACK_AREA], "reviews": [{**REVIEW, "items": ["all_summer_richness"]}]}
  monkeypatch.setitem(stac.SDM_DECLARED, "biotrack_indicators", entry)
  items = stac.indicator_items(test_stac.BBOX, test_stac.ranges())
  review = {k: v for k, v in REVIEW.items()}
  assert items["all_summer_richness"]["properties"]["sdm:reviews"] == [review]
  assert [i for i, it in items.items() if "sdm:reviews" in it["properties"]] == ["all_summer_richness"]
  assert "sdm:reviews" not in test_stac.make_collection()
  assert all(it["properties"]["sdm:areas"] == [stac.BIOTRACK_AREA] for it in items.values())   # no `items`: everywhere
  assert validate(items["all_summer_richness"], advice=False).ok


def doc_with_hex() -> dict:
  return next(iter(stac.indicator_items(test_stac.BBOX, test_stac.ranges()).values()))


@pytest.mark.parametrize(("entry", "message"), [
  ({"area": [REALMS]}, "unknown key area"),
  ({"areas": [{**REALMS, "role": "mask"}]}, "unknown key role"),
  ({"areas": [{"roles": ["mask"], "asset": "grid"}]}, "names the asset 'grid'"),
  ({"areas": [{"title": "no role"}]}, "roles"),
  ({"areas": [{"roles": ["mask"], "ids": [1.5]}]}, "ids"),
  ({"reviews": [{k: v for k, v in REVIEW.items() if k != "date"}]}, "date of the review"),
  ({"reviews": [{**REVIEW, "reviewer": {"name": "A. Reviewer", "id": "a.reviewer@example.org"}}]}, "@"),
  ({"reviews": [{**REVIEW, "rating": 6}]}, "rating"),
  ({"reviews": [{**REVIEW, "items": "all_summer_richness"}]}, "a list of Item ids"),
])
def test_a_bad_declaration_fails_the_build(entry, message):
  with pytest.raises((ValueError, TypeError), match=re.escape(message)):
    sdm.declare(doc_with_hex(), entry)


def test_declare_replaces_what_the_document_held_and_leaves_an_undeclared_one_alone():
  doc = doc_with_hex()
  first = copy.deepcopy(doc)
  assert sdm.declare(doc, None) == first and sdm.declare(doc, {}) == first
  sdm.declare(doc, {"areas": [stac.BIOTRACK_AREA]})
  assert doc == first   # the same entry again: one area, the role `area` once
  assert doc["assets"]["hex"]["roles"].count("area") == 1


def test_a_1_0_0_document_takes_no_area():
  doc = doc_with_hex()
  doc["stac_extensions"] = [SDM_1_0_0 if u == SDM_1_1_0 else u for u in doc["stac_extensions"]]
  with pytest.raises(ValueError, match="1.0.0"):
    sdm.declare(doc, {"areas": [stac.BIOTRACK_AREA]})


# ---- regression: `uv run pipeline/build.py` has stacsdm4py, at the commit pyproject.toml pins ----

def test_build_py_and_pyproject_pin_the_same_stacsdm4py_commit():
  """`uv run pipeline/build.py ...` runs in the environment of the script's inline metadata, not the project's:
  without stacsdm4py there, `check --validate` raised ModuleNotFoundError, and the writers now import it."""
  pipe = cli.PIPE_DIR
  rev = re.search(r'^stacsdm4py = \{ git = "https://github\.com/oceanmetrics/stacsdm4py", rev = "([0-9a-f]{40})" \}$',
                  (pipe / "pyproject.toml").read_text(), re.M)[1]
  header = (pipe / "build.py").read_text().split("# ///")[1]
  assert f'"stacsdm4py @ git+https://github.com/oceanmetrics/stacsdm4py@{rev}"' in header
  assert f"stacsdm4py?rev={rev}#{rev}" in (pipe / "uv.lock").read_text()
  import stacsdm4py
  assert tuple(map(int, stacsdm4py.__version__.split(".")[:2])) >= (0, 2)   # area(), review(), add_area(), add_review()


# ---- the pipeline's own validation (`check --validate`) over everything the tests stage ----

@pytest.fixture(scope="module")
def staged(tmp_path_factory) -> Path:
  """one staging tree with every collection the tests build: the root catalog and biotrack_species (test_check),
  biotrack_indicators (its STAC only), swfsc_cce_becker2020b and aquamaps_native as built, and sefsc_gm when the tile
  tools are installed."""
  tmp = tmp_path_factory.mktemp("stage")
  out = test_check.stage(tmp)
  coll, items = written()["biotrack_indicators"]
  stac.write_json(out / "biotrack_indicators" / "collection.json", coll)
  for iid, it in items.items():
    stac.write_json(out / "biotrack_indicators" / "items" / f"{iid}.json", it)
  swfsc_cce.build(test_swfsc_cce.make_src(tmp), out, prefix_file=tmp / "prefix_cce.txt", thumbnail=False, log=lambda m: None)
  aq.build(out, tables=test_aquamaps.tables(), use_thumbnail=False, log=lambda m: None)
  if HAS_TILES:
    sefsc_gm.build(test_sefsc_gm.make_src(tmp / "sefsc_src"), out, prefix_file=tmp / "prefix_sefsc.txt", thumbnail=False,
                   log=lambda *_: None)
  return out


def test_everything_staged_passes_the_bundled_schemas(staged):
  """offline: the stac-sdm schema and STAC core of every document; what is left is only what needs the network."""
  bad = cli.validate_stac(staged, network=False)
  assert [m for m in bad if ": not checked: " not in m] == []
  n = len([p for p in staged.rglob("*.json") if p.parent.name == "items"])
  assert n > 30 and (staged / stac.CCE_ID / "collection.json").exists()


@pytest.mark.network
def test_everything_staged_passes_validate_stac(staged):
  """`build.py check --validate`: stac-sdm, STAC core and every declared extension, nothing left unchecked."""
  assert cli.validate_stac(staged) == []


def test_regression_validate_stac_leaves_the_item_index_to_its_item_files(tmp_path):
  """the one-file item index (rel=items, a FeatureCollection) was judged as a diagnostics bundle: three errors for a
  staged sefsc_gm. Its features are the items/*.json objects, each validated there."""
  _, items = sefsc_docs()
  d = tmp_path / stac.SEFSC_ID
  for iid, it in items.items():
    stac.write_json(d / "items" / f"{iid}.json", it)
  stac.write_json(d / "items.json", stac.item_index(list(items.values())))
  bad = cli.validate_stac(tmp_path, network=False)
  assert not any(m.startswith(f"{stac.SEFSC_ID}/items.json") for m in bad)
  assert [m for m in bad if ": not checked: " not in m] == []
  # a seeded fault in an item file is still caught
  it = items["rices_whale_04_cv"]
  it["properties"]["sdm:response_type"] = "spread"
  stac.write_json(d / "items" / "rices_whale_04_cv.json", it)
  assert any("rices_whale_04_cv.json" in m and "sdm:response_type" in m for m in cli.validate_stac(tmp_path, network=False))

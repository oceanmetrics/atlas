import json

import pytest

from atlas_pipeline import biotrack as bt
from atlas_pipeline import cli, docs, stac

BBOX = [-97.9, 11.7, -43.8, 56.6]


def ranges():
  return {bt.column_name(g, s, m): (0.0, 1.0) for g in bt.GROUPS for s in bt.SEASONS for m in bt.METRICS}


def make_collection():
  cols = list(ranges())
  return stac.indicators_collection(BBOX, cols, {}, cols, 3, 10, {"bytes": 1})


def test_indicator_collection_required_fields_and_extensions():
  c = make_collection()
  assert stac.check_stac_required(c) == []
  assert c["stac_version"] == "1.1.0" and c["license"] == "CC-BY-4.0"
  for k in ("sdm", "scientific", "table", "datacube", "web_map", "contacts", "version"):
    assert stac.EXT[k] in c["stac_extensions"]
  assert c["sdm:response_type"] == "mixed" and c["sdm:method"] == "derived_merge"
  assert c["sdm:source_authority"] == "MBON BioTrack" and c["sdm:climatological"] is True
  # Neil Hammerschlag 2026-10-23: CC BY 4.0 confirmed, the paper's funders, the telemetry networks acknowledged
  assert c["atlas:funders"] == ["NOAA IOOS MBON", "SECOORA", "NASA", "NOAA"] and c["atlas:status"] == "prototype"
  assert all(n in c["atlas:acknowledgement"] for n in ("ACT", "FACT", "iTAG", "OTN"))
  assert not any("placeholder" in l.get("title", "") for l in c["links"])
  assert c["cube:dimensions"]["group"]["values"] == ["all", "fish", "ray", "redlisted", "shark", "turtle"]
  assert c["cube:dimensions"]["season"]["values"] == ["summer", "winter"]
  assert c["cube:dimensions"]["metric"]["values"] == ["richness", "uncertainty"]
  assert c["sci:citation"].startswith("Couto, T. B. A., Zulian, V., D'Antonio, B., ... & Hammerschlag, N. (under review).")
  assert "Frontiers in Ecology and the Environment" in c["sci:citation"] and "in prep" not in c["sci:citation"]


def test_indicator_collection_assets_and_links():
  c = make_collection()
  assert c["assets"]["hex"]["pmtiles:layers"] == ["hex"] and c["assets"]["hex"]["atlas:id_field"] == "FID"
  assert c["assets"]["values_h3"]["sdm:h3_resolution"] == 7
  assert c["assets"]["values"]["table:columns"][0]["name"] == "FID"
  rels = [l["rel"] for l in c["links"]]
  for r in ("root", "self", "item", "describedby", "agents", "license"):
    assert r in rels
  assert rels.count("item") == 24
  assert all(not l["href"].startswith("/") for l in c["links"])
  assert [x["roles"][0] for x in c["contacts"]] == ["principal investigator", "author", "author"]


def test_credits_follow_couto_2026_10_16():
  # regression: citation, contacts and emails as corrected by T. Couto (2026-10-16)
  by_name = {x["name"]: x for x in stac.CONTACTS}
  assert by_name["Neil Hammerschlag"]["emails"][0]["value"] == "drneilhammer@sharkresearch.org"
  assert by_name["Thiago B. A. Couto"]["organization"] == "University of East Anglia"
  assert by_name["Thiago B. A. Couto"]["emails"][0]["value"] == "t.couto@uea.ac.uk"
  assert by_name["Viviane Zulian"]["organization"] == "Universidade Federal de Santa Catarina"
  assert stac.CITATION_FULL.startswith("Couto, T. B. A., Zulian, V., D'Antonio, B., Ajemian, M.,")
  assert stac.CITATION_FULL.endswith("Frontiers in Ecology and the Environment.")
  assert "Wunder, C., Young, J., & Hammerschlag, N. (under review)" in stac.CITATION_FULL


def test_indicator_collection_lists_hex_centroids_asset():
  a = make_collection()["assets"]["hex_centroids"]
  assert a["href"] == "./hex_centroids.parquet" and a["atlas:key_column"] == "FID" and a["table:row_count"] == 3
  assert [c["name"] for c in a["table:columns"]] == ["FID", "lon", "lat"]


def test_24_items_with_dims_and_value_columns():
  items = stac.indicator_items(BBOX, ranges())
  assert len(items) == 24
  it = items["shark_summer_richness"]
  assert stac.check_stac_required(it) == []
  p = it["properties"]
  assert p["atlas:dims"] == {"group": "shark", "season": "summer", "metric": "richness"}
  assert p["atlas:metric"] == "richness" and p["sdm:season"] == "summer"
  assert p["datetime"] is None and p["start_datetime"] == "2000-01-01T00:00:00Z" and p["end_datetime"].startswith("2023-12-31")
  assert it["assets"]["values"]["href"] == "../values.parquet"
  assert it["assets"]["values"]["atlas:value_column"] == "shark_summer_richness"
  assert it["assets"]["h3"]["href"] == "../values_h3.parquet"
  assert it["assets"]["h3"]["atlas:value_column"] == "shark_summer_richness"
  assert it["assets"]["hex"]["href"] == "../hex.pmtiles"
  assert p["atlas:value_range"] == [0.0, 1.0]
  assert stac.indicator_item_ids() == list(items)


def taxa_rows():
  return [{"aphia_id": 105836, "scientific_name": "Alopias vulpinus", "group1": "Shark", "group2": "Shark", "iucn_code": "VU"},
          {"aphia_id": 137205, "scientific_name": "Caretta caretta", "group1": "Turtle", "group2": "Turtle", "iucn_code": "EN"}]


def test_species_items_carry_taxon_and_column_assets():
  rows = taxa_rows()
  rng = {(r["aphia_id"], s): (0.0, 0.9) for r in rows for s in bt.SEASONS}
  items = stac.species_items(BBOX, rows, rng)
  assert sorted(items) == ["105836_summer", "105836_winter", "137205_summer", "137205_winter"]
  it = items["105836_winter"]
  assert stac.check_stac_required(it) == []
  tx = it["properties"]["sdm:taxon"]
  assert tx == {"scientific_name": "Alopias vulpinus", "authorities": {"worms": 105836}, "group": "shark", "redlist_code": "VU"}
  assert it["properties"]["sdm:response_type"] == "probability" and it["properties"]["sdm:method"] == "occupancy_model"
  assert it["assets"]["prob"]["href"] == "../prob_winter.parquet"
  assert it["assets"]["prob"]["atlas:value_column"] == "aphia_105836"
  assert it["assets"]["class"]["href"] == "../class_winter.parquet"


def test_species_collection_is_restricted_probability():
  rows = taxa_rows()
  c = stac.species_collection(BBOX, rows, 3, 5, {"prob_summer": {"title": "t", "columns": []}})
  assert stac.check_stac_required(c) == []
  assert c["sdm:response_type"] == "probability" and c["sdm:method"] == "occupancy_model"
  assert c["sdm:method_detail"] == "integrated spatial occupancy model, spOccupancy"
  assert c["atlas:access"] == "restricted"
  assert sum(1 for l in c["links"] if l["rel"] == "item") == 4
  assert c["contacts"] == stac.CONTACTS and c["license"] == "CC-BY-4.0"


def test_root_catalog_links_the_obis_h3_collection_in_its_own_group():
  cat = stac.root_catalog(stac.EXTERNAL_CHILDREN)
  obis = [l for l in cat["links"] if l["rel"] == "child" and "obis-h3" in l["href"]]
  assert obis == [{"rel": "child", "href": stac.OBIS_H3_COLLECTION, "type": stac.JSON_T,
                   "title": "OBIS biodiversity indicators on H3", "atlas:group": "obis"}]
  assert obis[0]["href"].startswith("https://") and obis[0]["href"].endswith("/obis-h3/collection.json")
  # after the atlas' own collections (the app opens on the first child), before the MarineSensitivity ones
  children = [l["href"] for l in cat["links"] if l["rel"] == "child"]
  assert children.index(stac.OBIS_H3_COLLECTION) == 3
  assert all(not h.startswith(stac.MST_STAC) for h in children[:4])


# ---- sdm:value_column (stac-sdm 1.1.0) beside atlas:value_column ----

def table_items():
  """the Items of the two builders tested here that write `atlas:value_column`, under the identifier `EXT` names."""
  rows = taxa_rows()
  rng = {(r["aphia_id"], s): (0.0, 0.9) for r in rows for s in bt.SEASONS}
  return {**stac.indicator_items(BBOX, ranges()), **stac.species_items(BBOX, rows, rng)}


def test_every_table_asset_names_its_value_column_in_sdm_value_column():
  """every Item names stac-sdm 1.1.0 (released 2026-12-03), the version that has the field."""
  assert stac.EXT["sdm"] == "https://oceanmetrics.io/stac-sdm/v1.1.0/schema.json"
  items = table_items()
  assert len(items) > 24
  for item in items.values():
    assert stac.EXT["sdm"] in item["stac_extensions"]
    for key, a in item["assets"].items():
      if "atlas:value_column" in a:   # the table assets: the same column under both names
        assert a["sdm:value_column"] == a["atlas:value_column"]
        assert a["sdm:value_column"] in [c["name"] for c in a["table:columns"]]
      else:                           # the hexagon tiles have no value column
        assert key == "hex" and "sdm:value_column" not in a


def test_sdm_value_columns_goes_by_each_items_own_identifier():
  asset = lambda: {"values": {"href": "../values.parquet", "atlas:value_column": "density"},
                   "hex": {"href": "../hex.pmtiles"}}
  old = "https://marinesensitivity.github.io/stac-sdm/v1.0.0/schema.json"   # its schema refuses the 1.1.0 field
  items = {"old": {"stac_extensions": [old], "assets": asset()},
           "new": {"stac_extensions": [stac.EXT["sdm"], stac.EXT["table"]], "assets": asset()},
           "none": {"assets": asset()}}
  out = stac.sdm_value_columns(items)
  assert out is items and out["new"]["assets"]["values"]["sdm:value_column"] == "density"
  assert out["new"]["assets"]["values"]["atlas:value_column"] == "density"   # kept: the app reads it
  assert "sdm:value_column" not in out["new"]["assets"]["hex"]
  assert out["old"]["assets"] == asset() and out["none"]["assets"] == asset()


# ---- child links of other writers, and the community catalog ----

# a link another writer added to the published root: an absolute href outside the stores the pipeline links
OTHER = {"rel": "child", "href": "https://example.org/sdm/cod/collection.json", "type": "application/json",
         "title": "Another writer's"}
# what the publish Worker used to append to the Atlas root (platform workers/publish before its own store)
REVIEWED = {"rel": "child", "href": "./community_reviewed/collection.json", "type": "application/json",
            "title": "Community models (reviewed)"}
# an address for the tests only: the production one is a setting, never a default
COMMUNITY = "https://community.example.org/catalog.json"


def published_with(*links, community=None):
  cat = stac.root_catalog(stac.EXTERNAL_CHILDREN, community=community)
  cat["links"] += [dict(l) for l in links]
  return cat


def children(cat):
  return [l["href"] for l in cat["links"] if l["rel"] == "child"]


def test_a_link_another_writer_added_to_the_published_catalog_is_kept_as_written_and_last():
  own = stac.root_catalog(stac.EXTERNAL_CHILDREN)
  cat = stac.root_catalog(stac.EXTERNAL_CHILDREN, published_with(OTHER))
  assert cat["links"][-1] == OTHER and cat["links"][:-1] == own["links"]
  assert children(cat)[0] == "./aquamaps_eov/collection.json"   # the app still opens on the first child
  assert stac.root_catalog(stac.EXTERNAL_CHILDREN, None) == own == stac.root_catalog(stac.EXTERNAL_CHILDREN, {})
  # any absolute href outside the pipeline's stores, a catalog as well as a collection
  catalog = {"rel": "child", "href": "https://example.net/stac/catalog.json"}
  cat = stac.root_catalog(stac.EXTERNAL_CHILDREN, published_with(OTHER, catalog))
  assert cat["links"][-2:] == [OTHER, catalog]


def test_a_kept_link_is_not_duplicated():
  # twice in the published catalog, and a rebuild from a catalog that already carries it
  once = stac.root_catalog(stac.EXTERNAL_CHILDREN, published_with(OTHER, OTHER))
  assert children(once).count(OTHER["href"]) == 1
  again = stac.root_catalog(stac.EXTERNAL_CHILDREN, once)
  assert again["links"] == once["links"]
  # the pipeline's own children are not taken from the published catalog a second time
  assert len(children(again)) == len(set(children(again))) == len(children(stac.root_catalog(stac.EXTERNAL_CHILDREN))) + 1


def test_a_stale_link_of_the_pipeline_is_still_removed():
  stale = [
    {"rel": "child", "href": "./biotrack_old/collection.json", "title": "a collection the pipeline dropped"},
    {"rel": "child", "href": f"{stac.MST_STAC}/v7/am_0.05/collection.json", "title": "a dropped MarineSensitivity child"},
    {"rel": "child", "href": "https://s3.us-east-1.amazonaws.com/oceanmetrics.io-public/obis-h3/v1/collection.json"},
    {"rel": "child", "href": "https://storage.oceanmetrics.io/atlas/aquamaps_old/collection.json"},
    {"rel": "child", "href": "./biotrack_species/collection.json", "title": "restricted: never linked"},
    {"rel": "item", "href": OTHER["href"]},   # not a child link
    {"rel": "child"},                         # no href
  ]
  cat = stac.root_catalog(stac.EXTERNAL_CHILDREN, published_with(*stale, OTHER))
  assert children(cat) == children(stac.root_catalog(stac.EXTERNAL_CHILDREN)) + [OTHER["href"]]
  assert not any(stac.is_foreign_child(l) for l in stale) and stac.is_foreign_child(OTHER)
  # a title or other field the published catalog gives one of the pipeline's own links does not come back either
  published = published_with()
  published["links"][4]["title"] = "an old title"
  assert stac.root_catalog(stac.EXTERNAL_CHILDREN, published)["links"] == stac.root_catalog(stac.EXTERNAL_CHILDREN)["links"]


def test_regression_no_community_collection_is_expected_under_the_atlas_prefix():
  """the publish Worker has a store and a root catalog of its own: it no longer appends
  ./community_reviewed/collection.json to the Atlas root, and the pipeline keeps no slug of it."""
  assert not hasattr(stac, "FOREIGN_SLUGS")
  absolute = {**REVIEWED, "href": "https://storage.oceanmetrics.io/atlas/community_reviewed/collection.json"}
  assert not stac.is_foreign_child(REVIEWED) and not stac.is_foreign_child(absolute)
  # under atlas/ every child is the pipeline's: one it does not write is stale, whatever its folder is called
  cat = stac.root_catalog(stac.EXTERNAL_CHILDREN, published_with(REVIEWED, absolute))
  assert children(cat) == children(stac.root_catalog(stac.EXTERNAL_CHILDREN))


def test_the_community_catalog_is_not_linked_unless_its_address_is_set(monkeypatch):
  assert stac.COMMUNITY_ENV == "ATLAS_COMMUNITY_CATALOG"
  assert stac.community_catalog() is None                       # unset (conftest): the default
  assert stac.community_catalog({}) is None and stac.community_catalog({stac.COMMUNITY_ENV: "  "}) is None
  cat = stac.root_catalog(stac.EXTERNAL_CHILDREN)
  assert not any(stac.COMMUNITY_MARK in l for l in cat["links"])
  assert all(h.startswith("./") or h.startswith(stac.MANAGED_BASES) for h in children(cat))
  monkeypatch.setenv(stac.COMMUNITY_ENV, COMMUNITY)
  assert stac.community_catalog() == COMMUNITY


def test_no_community_address_is_built_into_the_pipeline():
  """the production address is not confirmed: it is a setting, and no source file may carry one as a default."""
  import re
  from pathlib import Path
  src = Path(stac.__file__).parent
  for p in [*src.glob("*.py"), src.parent / "build.py", src.parent / "publish.sh"]:
    text = p.read_text()
    assert "sdm.oceanmetrics.io" not in text, p.name
    assert not re.search(r"ATLAS_COMMUNITY_CATALOG[\"']?\s*,\s*[\"']http", text), p.name


def test_the_community_catalog_is_one_child_link_after_the_pipelines_other_children():
  own = stac.root_catalog(stac.EXTERNAL_CHILDREN)
  cat = stac.root_catalog(stac.EXTERNAL_CHILDREN, community=COMMUNITY)
  link = {"rel": "child", "href": COMMUNITY, "type": "application/json", "title": "Community models",
          "atlas:community": True}
  assert cat["links"] == own["links"] + [link] == own["links"] + [stac.community_link(COMMUNITY)]
  assert children(cat)[0] == "./aquamaps_eov/collection.json"   # the app still opens on the first child
  # another writer's links follow it, and a rebuild over the catalog it published writes it once
  cat = stac.root_catalog(stac.EXTERNAL_CHILDREN, published_with(OTHER, community=COMMUNITY), COMMUNITY)
  assert cat["links"] == own["links"] + [link, OTHER]
  assert stac.root_catalog(stac.EXTERNAL_CHILDREN, cat, COMMUNITY)["links"] == cat["links"]
  # an address that is already a child is refused, not written twice
  with pytest.raises(ValueError, match="already a child"):
    stac.root_catalog(stac.EXTERNAL_CHILDREN, community=stac.OBIS_H3_COLLECTION)


def test_a_changed_or_unset_community_address_leaves_no_old_link_behind():
  published = published_with(OTHER, community=COMMUNITY)
  assert not stac.is_foreign_child(stac.community_link(COMMUNITY))   # the pipeline's own, although outside its stores
  moved = "https://models.example.org/community/catalog.json"
  cat = stac.root_catalog(stac.EXTERNAL_CHILDREN, published, moved)
  assert [l["href"] for l in cat["links"] if l.get(stac.COMMUNITY_MARK)] == [moved] and COMMUNITY not in children(cat)
  cat = stac.root_catalog(stac.EXTERNAL_CHILDREN, published)   # the setting unset again
  assert children(cat) == children(stac.root_catalog(stac.EXTERNAL_CHILDREN)) + [OTHER["href"]]


@pytest.mark.parametrize("value", [
  "http://community.example.org/catalog.json",    # not https
  "community.example.org/catalog.json",           # no scheme
  "https://community.example.org",                # no file
  "https://community.example.org/",               # a folder
  "https://community.example.org/cat alog.json",  # a space
  "./community/catalog.json",                     # relative: nothing of it is under atlas/
])
def test_a_mistyped_community_address_stops_the_build(value, tmp_path, monkeypatch):
  with pytest.raises(ValueError, match="ATLAS_COMMUNITY_CATALOG"):
    stac.community_catalog({stac.COMMUNITY_ENV: value})
  monkeypatch.setenv(stac.COMMUNITY_ENV, value)
  with pytest.raises(ValueError, match="not the https address of a catalog.json"):
    cli.build_catalog(tmp_path / "out", fetch_titles=False, published=None, say=lambda m: None)
  assert not (tmp_path / "out" / "catalog.json").exists()


def test_build_catalog_links_the_community_catalog_from_the_setting_and_says_so(tmp_path, monkeypatch):
  said = []
  path = cli.build_catalog(tmp_path / "out", fetch_titles=False, published=None, say=said.append)
  assert not any(stac.COMMUNITY_MARK in l for l in json.loads(path.read_text())["links"])
  assert said == ["community catalog: not linked (ATLAS_COMMUNITY_CATALOG is unset)",
                  "no child link of another writer to keep"]
  monkeypatch.setenv(stac.COMMUNITY_ENV, COMMUNITY)
  said.clear()
  path = cli.build_catalog(tmp_path / "out", fetch_titles=False, published=None, say=said.append)
  cat = json.loads(path.read_text())
  assert cat["links"][-1] == stac.community_link(COMMUNITY)
  assert said == [f"community catalog: linked {COMMUNITY} (ATLAS_COMMUNITY_CATALOG)",
                  "no child link of another writer to keep"]
  assert cli.check_staging(tmp_path / "out") == []
  assert cli.stac_problems(cat, network=False, unchecked=False) == []   # STAC core: a link may carry the mark


def test_build_catalog_reads_the_published_catalog_and_says_what_it_kept(tmp_path):
  src = tmp_path / "published.json"
  src.write_text(json.dumps(published_with(OTHER)))
  said = []
  path = cli.build_catalog(tmp_path / "out", fetch_titles=False, published=str(src), say=said.append)
  assert json.loads(path.read_text())["links"][-1] == OTHER
  assert said == [f"read the published catalog {src}",
                  "community catalog: not linked (ATLAS_COMMUNITY_CATALOG is unset)",
                  f"kept 1 child link(s) of other writers: {OTHER['href']}"]
  assert cli.check_staging(tmp_path / "out") == []
  # nothing published yet (a 404 reads as None): built without, and said
  said.clear()
  path = cli.build_catalog(tmp_path / "new", fetch_titles=False, published=str(tmp_path / "none.json"), say=said.append)
  assert OTHER["href"] not in children(json.loads(path.read_text()))
  assert said == [f"no catalog is published at {tmp_path / 'none.json'}: no link to carry over",
                  "community catalog: not linked (ATLAS_COMMUNITY_CATALOG is unset)",
                  "no child link of another writer to keep"]


def test_build_catalog_works_offline_says_so_and_keeps_the_links_of_the_staged_catalog(tmp_path, monkeypatch):
  def no_network(src):
    raise ConnectionError("no route to host")
  monkeypatch.setattr(cli.cog3857, "read_bytes", no_network)
  said = []
  # nothing staged: the catalog is written without the link, and the first thing said is that it was built offline
  path = cli.build_catalog(tmp_path / "out", fetch_titles=False, say=said.append)
  assert children(json.loads(path.read_text())) == children(stac.root_catalog(stac.EXTERNAL_CHILDREN))
  assert said[0].startswith(f"OFFLINE: the published catalog {stac.PUBLISHED_CATALOG} could not be read "
                            "(ConnectionError: no route to host)")
  assert said[1:] == ["community catalog: not linked (ATLAS_COMMUNITY_CATALOG is unset)",
                      "no child link of another writer to keep"]
  # a catalog staged by an earlier, online build has the link: it is kept
  stac.write_json(path, published_with(OTHER))
  said.clear()
  path = cli.build_catalog(tmp_path / "out", fetch_titles=False, say=said.append)
  assert json.loads(path.read_text())["links"][-1] == OTHER
  assert said[0].startswith("OFFLINE") and said[2].startswith("kept 1 child link(s) of other writers")


def test_read_published_catalog_returns_none_and_a_reason_for_no_file_bad_json_and_no_network(tmp_path):
  assert cli.read_published_catalog(str(tmp_path / "none.json")) == (
    None, f"no catalog is published at {tmp_path / 'none.json'}: no link to carry over")
  (tmp_path / "bad.json").write_text("<html>")
  cat, note = cli.read_published_catalog(str(tmp_path / "bad.json"))
  assert cat is None and note.startswith("OFFLINE") and "JSONDecodeError" in note
  cat, note = cli.read_published_catalog("https://example.org/catalog.json", reader=lambda src: b'{"links": []}')
  assert cat == {"links": []} and note == "read the published catalog https://example.org/catalog.json"


def test_restricted_collection_not_linked_from_root_catalog():
  cat = stac.root_catalog(stac.EXTERNAL_CHILDREN)
  text = json.dumps(cat)
  assert "biotrack_species" not in text and "restricted" not in text
  children = [l["href"] for l in cat["links"] if l["rel"] == "child"]
  assert children[:2] == ["./aquamaps_eov/collection.json", "./biotrack_indicators/collection.json"]
  assert "https://file.marinesensitivity.org/stac/v7/ms_merge/collection.json" in children
  assert "https://file.marinesensitivity.org/stac/v8/gm/collection.json" in children
  assert "https://file.marinesensitivity.org/stac/v8/nc/collection.json" in children
  assert "MMA" in cat["description"] and "MBON" in cat["description"]


def test_check_stac_required_flags_missing_sdm_fields():
  it = stac.indicator_items(BBOX, ranges())["all_summer_richness"]
  del it["properties"]["sdm:method"]
  assert "missing sdm:method" in stac.check_stac_required(it)


def test_style_is_spectral_reversed_11_stops_on_feature_state():
  s = docs.style_default()
  expr = s["paint"]["fill-color"]
  interp = expr[3]
  assert interp[0] == "interpolate" and interp[2] == ["feature-state", "value"]
  stops = interp[3:]
  assert len(stops) == 22 and stops[0] == 0 and stops[-2] == 1.0
  assert stops[1] == "#5e4fa2" and stops[-1] == "#9e0142"
  assert s["source-layer"] == "hex"


def test_ulid_shape_and_ordering():
  a, b = cli.ulid(1_000), cli.ulid(2_000)
  assert len(a) == 26 and set(a) <= set(cli.CROCKFORD)
  assert a[:10] < b[:10]


def test_restricted_prefix_is_created_once(tmp_path):
  p = tmp_path / "restricted_prefix.txt"
  first = cli.restricted_prefix(p)
  assert first == cli.restricted_prefix(p) and len(first) == 26


# ---- public species list assets ----

def test_species_list_assets_are_public_with_table_columns():
  cols = list(ranges())
  c = stac.indicators_collection(BBOX, cols, {}, cols, 3, 10, {"bytes": 1}, species_rows={"cell_species": 7, "species": 2})
  cs, sp = c["assets"]["cell_species"], c["assets"]["species"]
  assert cs["href"] == "./cell_species.parquet" and sp["href"] == "./species.parquet"
  assert [x["name"] for x in cs["table:columns"]] == ["FID", "season", "aphia_id", "prob", "class"]
  assert [x["name"] for x in sp["table:columns"]] == [
    "aphia_id", "scientific_name", "abbreviation", "iucn_code", "redlisted", "group1", "group2", "common_name"]
  assert cs["table:row_count"] == 7 and sp["table:row_count"] == 2
  assert all(x["type"] and x["description"] for x in cs["table:columns"] + sp["table:columns"])


def test_collection_without_species_rows_has_no_species_assets():
  c = make_collection()
  assert "cell_species" not in c["assets"] and "species" not in c["assets"]


def test_per_species_map_surfaces_are_not_in_the_public_collection():
  c = stac.indicators_collection(BBOX, list(ranges()), {}, list(ranges()), 3, 10, {"bytes": 1}, species_rows={"cell_species": 1, "species": 1})
  assert not any(k.startswith(("prob_", "class_")) for k in c["assets"])


def test_readme_and_agents_mention_the_species_list():
  counts = {"n_hex": 3, "n_values_cols": 5, "n_null_richness": 0, "n_cell_species": 1234, "n_species": 66}
  readme, agents = docs.indicators_readme([], counts), docs.indicators_agents(counts)
  for text in (readme, agents):
    assert "cell_species.parquet" in text and "species.parquet" in text and "common_name" in text and "1,234" in text


def test_readme_lists_every_collection_asset_and_the_credits_funders():
  # regression: the live README predated hex_centroids; every asset key must be named, funders match the JSON
  cols = list(ranges())
  c = stac.indicators_collection(BBOX, cols, {}, cols, 3, 10, {"bytes": 1}, species_rows={"cell_species": 7, "species": 2})
  readme = docs.indicators_readme([], {"n_hex": 3, "n_values_cols": 2, "n_null_richness": 0, "n_cell_species": 7, "n_species": 2})
  assert set(c["assets"]) == {"hex", "values", "hex_h3", "values_h3", "cell_species", "species", "hex_centroids", "thumbnail", "style"}
  for key in c["assets"]:
    assert f"| `{key}` |" in readme, key
  assert c["atlas:funders"] == ["NOAA IOOS MBON", "SECOORA", "NASA", "NOAA"]
  # funders: the paper's for Neil's collections (no MMA); MMA wording lives on the root catalog alone
  assert "Funders: NOAA IOOS MBON, SECOORA, NASA, NOAA\n" in readme and "MMA" not in readme and "MMA" not in c["description"]
  assert f"Acknowledgement: {stac.ACKNOWLEDGEMENT}\n" in readme and "PLACEHOLDER" not in readme
  sp = stac.species_collection(BBOX, [{"scientific_name": "A b", "aphia_id": 1}], 3, 0, {})
  assert sp["atlas:funders"] == ["NOAA IOOS MBON", "SECOORA", "NASA", "NOAA"] and "MMA" not in sp["description"]
  assert "MMA" not in docs.species_readme({"n_hex": 3, "cell_rows": 0}) + docs.species_agents()

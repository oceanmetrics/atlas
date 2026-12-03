"""atlas_pipeline.storage: the pipeline's one storage rule, and the read-time rebase of URLs that published tables
written before the S3 freeze still carry (the aquamaps_native registry: 18,697 rows; the 3857 side tables; the release
tables). No read reaches S3; a table written from old rows names only the storage host."""

import pyarrow as pa
import pyarrow.parquet as pq
import pytest

from atlas_pipeline import aquamaps, cli, cog3857, stac, storage

ST = "https://storage.oceanmetrics.io"
S3 = "https://s3.us-east-1." + "amazonaws.com/oceanmetrics.io" + "-public"
S3_VIRTUAL = "https://oceanmetrics.io" + "-public.s3." + "amazonaws.com"
KEY = "marine-atlas/cog/usa05/9fe6f75498affae1.tif"


def test_store_is_the_key_on_the_storage_host():
  assert storage.STORAGE == ST
  assert storage.store("atlas/catalog.json") == f"{ST}/atlas/catalog.json"
  assert storage.store("/marine-atlas/") == f"{ST}/marine-atlas/"
  assert storage.LEGACY_HOSTS == (S3, S3_VIRTUAL)


def test_on_storage_moves_both_s3_forms_and_keeps_path_query_and_fragment():
  assert storage.on_storage(f"{S3}/{KEY}") == f"{ST}/{KEY}"
  assert storage.on_storage(f"{S3_VIRTUAL}/{KEY}?x=1#f") == f"{ST}/{KEY}?x=1#f"
  assert storage.on_storage(S3) == ST
  assert storage.on_storage(storage.on_storage(f"{S3}/{KEY}")) == f"{ST}/{KEY}"   # idempotent
  assert storage.on_storage(f"{ST}/{KEY}") == f"{ST}/{KEY}"


def test_on_storage_leaves_every_other_host_and_value_alone():
  for other in ("https://file.marinesensitivity.org/stac/v8/am/collection.json",
                "https://titiler.marinesensitivity.org/cog/tiles/{z}/{x}/{y}?url=x",
                f"{S3}-logs/x.tif",                                   # a bucket that only begins with the name
                "https://naturalearth.s3." + "amazonaws.com/50m_physical/ne_50m_land.zip",   # another bucket
                "/local/mirror/a.tif", "./rel.tif", ""):
    assert storage.on_storage(other) == other
    assert not storage.names_legacy(other)
  assert storage.on_storage(None) is None and storage.on_storage(3) == 3
  assert storage.names_legacy(f"see {S3}/{KEY}") and not storage.names_legacy(None)


def test_the_pipelines_own_urls_are_on_the_storage_host():
  assert aquamaps.V8_TABLES == f"{ST}/marine-atlas/v8/tables"
  assert aquamaps.V7_TABLES == f"{ST}/marine-atlas/v7/tables"
  assert aquamaps.COLLECTION_URL == f"{ST}/atlas/aquamaps_native/collection.json"
  assert cog3857.BASE == f"{ST}/marine-atlas/" and cog3857.OM_BASE == f"{ST}/atlas/"
  assert stac.OBIS_H3_COLLECTION == f"{ST}/obis-h3/collection.json"
  assert stac.PUBLISHED_CATALOG == f"{ST}/atlas/catalog.json"
  # a child the published catalog still names on S3 is one of ours (stale), not another writer's
  assert all(any(b.startswith(h) for b in stac.MANAGED_BASES) for h in (ST, S3, S3_VIRTUAL))


def registry_table(n=3):
  """rows as the published aquamaps_native registry has them: cog_url and cog_url_005 on S3"""
  return pa.table({
    "sp_key": [f"Rep-{i}" for i in range(n)],
    "cog_url": [f"{S3}/marine-atlas/v8/native/am/{i:016x}.tif" for i in range(n)],
    "cog_url_005": [f"{S3_VIRTUAL}/marine-atlas/cog/usa05/{i + 100:016x}.tif" for i in range(n)],
    "source": ["https://file.marinesensitivity.org/stac/v8/am/collection.json"] * n,
    "rescale_max": pa.array([100] * n, pa.int32()),
  })


def test_rebase_urls_moves_every_s3_url_of_a_registry_and_nothing_else():
  t = registry_table()
  out, moved = cog3857.rebase_urls(t)
  assert moved == 6 and out.schema == t.schema and out.num_rows == 3
  assert out["cog_url"].to_pylist() == [f"{ST}/marine-atlas/v8/native/am/{i:016x}.tif" for i in range(3)]
  assert out["cog_url_005"].to_pylist() == [f"{ST}/marine-atlas/cog/usa05/{i + 100:016x}.tif" for i in range(3)]
  assert out["source"].to_pylist() == t["source"].to_pylist() and out["sp_key"].equals(t["sp_key"])
  assert cog3857.rebase_urls(out) == (out, 0)   # a rebased table is left as it is


def test_old_registry_rows_are_read_on_the_storage_host(tmp_path):
  """REGRESSION (the S3 freeze): the refs the sweep reads out of a registry written before the freeze"""
  refs = cog3857.registry_refs(registry_table(2))
  assert [u for u, _ in refs] == [f"{ST}/marine-atlas/v8/native/am/{i:016x}.tif" for i in range(2)] + \
                                 [f"{ST}/marine-atlas/cog/usa05/{i + 100:016x}.tif" for i in range(2)]
  assert not any(storage.names_legacy(u) for u, _ in refs)


def test_every_http_read_is_made_on_the_storage_host(monkeypatch, tmp_path):
  import requests
  seen = []

  class R:
    status_code, content = 200, b"x"
    def raise_for_status(self): pass
    def iter_content(self, _n): return [b"x"]
    def __enter__(self): return self
    def __exit__(self, *a): return False

  monkeypatch.setattr(requests, "get", lambda url, **kw: seen.append(url) or R())
  assert cog3857.read_bytes(f"{S3}/atlas/aquamaps_native/collection.json") == b"x"
  cog3857.fetch(f"{S3_VIRTUAL}/{KEY}", tmp_path / "a.tif")
  assert seen == [f"{ST}/atlas/aquamaps_native/collection.json", f"{ST}/{KEY}"]


def test_storage_rebase_rewrites_a_published_registry_without_s3(tmp_path, capsys):
  src, dest = tmp_path / "registry.parquet", tmp_path / "out" / "registry.parquet"
  pq.write_table(registry_table(5), src, row_group_size=2)
  assert cli.main(["storage-rebase", str(src), str(dest)]) == 0
  out = pq.read_table(dest)
  assert out.num_rows == 5 and out.schema.names == registry_table().schema.names
  assert not any(storage.names_legacy(v) for c in ("cog_url", "cog_url_005") for v in out[c].to_pylist())
  assert pq.read_table(src)["cog_url"][0].as_py().startswith(S3)   # the source is untouched
  with pytest.raises(SystemExit):
    cli.main(["storage-rebase", str(src), str(src)])


def test_a_side_table_written_from_old_rows_names_the_storage_host_and_keeps_its_layout(tmp_path):
  rows = [{"content_hash": f"{i:016x}", "url": f"{S3}/marine-atlas/cog/usa05/{i:016x}.tif",
           "cog_3857_key": f"marine-atlas/cog_3857/{i:016x}_3857.tif", "proj:code": "EPSG:3857",
           "src_proj:code": "EPSG:4326", "bands": 1, "bytes": 1, "md5": "m", "src_bytes": 1, "src_md5": "s",
           "created": "2026-10-01T00:00:00Z"} for i in range(4)]
  old = tmp_path / "old.parquet"
  pq.write_table(pa.Table.from_pylist(rows, schema=cog3857.SCHEMA), old)   # as published before the freeze
  r = cog3857.rebase_table(old, tmp_path / "new.parquet")
  assert r == {"rows": 4, "moved": 4, "kind": "side table"}
  new = pq.read_table(tmp_path / "new.parquet")
  assert new.schema.equals(cog3857.SCHEMA)
  assert new["url"].to_pylist() == [f"{ST}/marine-atlas/cog/usa05/{i:016x}.tif" for i in range(4)]
  assert new["content_hash"].to_pylist() == sorted(new["content_hash"].to_pylist())


def test_restricted_items_are_written_on_the_storage_host_like_everything_else():
  """REGRESSION (the S3 freeze): a restricted collection's Items named their files on the S3 bucket, the one old
  address the pipeline still wrote, and stopped working with it. The storage Worker serves a file under
  atlas-restricted/<ULID>/ by its exact path without a key, so they name the storage host. (A made-up ULID.)"""
  url = stac.restricted_base_url("01HZX3K9M2Q7R8S4T5V6W7X8Y9", "sefsc_gm")
  assert url == f"{ST}/atlas-restricted/01HZX3K9M2Q7R8S4T5V6W7X8Y9/sefsc_gm/"
  assert not storage.names_legacy(url)
  assert not hasattr(storage, "RESTRICTED_HOST") and not hasattr(storage, "restricted")
  assert ST in cli.RESTRICTED_NOTE and not storage.names_legacy(cli.RESTRICTED_NOTE)
  for bad in ("", "a/b"):
    with pytest.raises(ValueError):
      stac.restricted_base_url(bad, "sefsc_gm")


def test_share_link_is_the_atlas_app_with_the_collection_on_the_storage_host():
  """the review link of an unlisted collection: ?collection= is the percent-encoded URL of its collection.json on
  the storage host, never the S3 bucket; the app reads exactly that URL back."""
  key = "atlas-restricted/01HZX3K9M2Q7R8S4T5V6W7X8Y9/sefsc_gm/collection.json"
  link = storage.share_link(key)
  assert link == ("https://oceanmetrics.io/atlas/?collection=https%3A%2F%2Fstorage.oceanmetrics.io%2Fatlas-restricted"
                  "%2F01HZX3K9M2Q7R8S4T5V6W7X8Y9%2Fsefsc_gm%2Fcollection.json")
  from urllib.parse import parse_qs, urlsplit
  assert parse_qs(urlsplit(link).query)["collection"] == [f"{ST}/{key}"]
  assert storage.share_link("/" + key) == link
  assert not storage.names_legacy(link)
  with pytest.raises(ValueError):
    storage.share_link("atlas-restricted/01HZX3K9M2Q7R8S4T5V6W7X8Y9/sefsc_gm/")

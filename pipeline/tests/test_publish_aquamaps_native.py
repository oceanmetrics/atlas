"""publish.sh --only aquamaps_native: the collection.json alone, repointed at registry/v2, published additively.

Seeded faults the gate must catch: a --delete or a folder publish anywhere (a registry rewrite), a destination outside
atlas/aquamaps_native, an upload before the registry file it names is confirmed on the bucket (a HEAD of the storage
host: the script names no S3 bucket and never calls aws).
"""

import json

from atlas_pipeline import storage
from publish_fakes import STORAGE, run_publish

PREFIX = "atlas/aquamaps_native"


def stage_native(tmp_path, href="./registry/v2/registry.parquet"):
  d = tmp_path / "stage" / "aquamaps_native"
  (d / "registry" / "v2").mkdir(parents=True, exist_ok=True)
  (d / "collection.json").write_text(json.dumps({"assets": {"registry": {"href": href}}}))
  # files a full publish would send: they must never go
  (d / "registry" / "v2" / "registry.parquet").write_text("x")
  (d / "registry.parquet").write_text("x")
  (d / "registry_index.json").write_text("[]")
  return d


def test_dry_run_by_default_publishes_only_the_collection_no_cache(tmp_path):
  d = stage_native(tmp_path)
  r, calls, _ = run_publish(tmp_path, d.parent, "--only", "aquamaps_native")
  assert r.returncode == 0, r.stderr
  assert "DRY RUN" in r.stdout
  assert calls == [f"--dry-run --cache-control no-cache {d}/collection.json {PREFIX}"]
  assert not any("--delete" in c for c in calls)


def test_really_publishes_the_one_collection_file_and_no_registry(tmp_path):
  d = stage_native(tmp_path)
  r, calls, _ = run_publish(tmp_path, d.parent, "--only", "aquamaps_native", "--really")
  assert r.returncode == 0, r.stderr
  assert calls == [f"--really --cache-control no-cache {d}/collection.json {PREFIX}"]


def test_the_registry_the_collection_names_is_checked_on_the_bucket_first(tmp_path):
  d = stage_native(tmp_path)
  r, calls, reads = run_publish(tmp_path, d.parent, "--only", "aquamaps_native", "--really")
  assert reads == [f"curl -fsS -I --max-time 60 {STORAGE}/atlas/aquamaps_native/registry/v2/registry.parquet"]
  assert len(calls) == 1


def test_the_registry_is_checked_on_the_storage_host_of_the_pipeline_never_with_aws(tmp_path):
  """REGRESSION (the S3 freeze): the read was `aws s3api head-object` on the S3 bucket. Without ATLAS_STORAGE the
  script asks atlas_pipeline/storage.py, the pipeline's one storage rule."""
  d = stage_native(tmp_path)
  r, calls, reads = run_publish(tmp_path, d.parent, "--only", "aquamaps_native", storage=None)
  assert r.returncode == 0, r.stderr
  assert reads == [f"curl -fsS -I --max-time 60 {storage.STORAGE}/atlas/aquamaps_native/registry/v2/registry.parquet"]
  assert storage.STORAGE == "https://storage.oceanmetrics.io" and not any(l.startswith("aws") for l in reads)


def test_a_registry_that_is_not_on_the_bucket_publishes_nothing(tmp_path):
  d = stage_native(tmp_path)
  r, calls, _ = run_publish(tmp_path, d.parent, "--only", "aquamaps_native", "--really", head_fails=True)
  assert r.returncode == 1 and "not on the bucket" in r.stderr and calls == []


def test_a_registry_href_outside_the_collection_folder_is_refused(tmp_path):
  for href in ("../other/registry.parquet", "https://evil.test/r.parquet", "./a/../../r.parquet", "./registry.csv"):
    d = stage_native(tmp_path, href)
    r, calls, _ = run_publish(tmp_path, d.parent, "--only", "aquamaps_native", "--really")
    assert r.returncode == 1 and calls == [], href


def test_without_a_staged_collection_nothing_runs(tmp_path):
  r, calls, _ = run_publish(tmp_path, tmp_path / "empty", "--only", "aquamaps_native", "--really")
  assert r.returncode == 1 and calls == []

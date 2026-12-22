"""One client-free copy per extractor revision and report hash. Publish the files together."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

from extract import ReviewRequired, extract, json_bytes, publish, unique_fields

HERE = Path(__file__).resolve().parent
DEFAULT_CACHE = HERE.parents[4] / "tmp" / "enter-macro-v5"
REVISION = hashlib.sha256((HERE / "extract.py").read_bytes()).hexdigest()


class CacheError(ValueError):
    """The source or its cached extraction needs review before a client run."""


def sha256(raw: bytes) -> str:
    return hashlib.sha256(raw).hexdigest()


def load_or_extract(report: Path, root: Path = DEFAULT_CACHE, expected_hash: str | None = None) -> dict:
    """A cache hit checks the source, revision and both file hashes without re-reading the table."""
    try:
        raw = report.read_bytes()
        source_hash = sha256(raw)
        if expected_hash and source_hash != expected_hash:
            raise CacheError("macro report changed while reading the client inputs")
        entry = root.resolve() / REVISION / source_hash
        identity = {"revision": REVISION, "source_sha256": source_hash}
        reused = entry.exists()
        if not reused:
            scenario, trace = extract(raw)
            # A local filename can refer to a client. Keep it only in facts.sources.report.
            files = {"scenario": json_bytes(scenario), "trace": json_bytes(trace)}
            hashes = {f"{name}_sha256": sha256(data) for name, data in files.items()}
            files["manifest"] = json_bytes({**identity, **hashes})
            try:
                publish(entry, files)
            except FileExistsError:
                reused = True  # a concurrent producer published first, verify its entry below

        scenario_path, trace_path = entry / "scenario.json", entry / "trace.json"
        manifest = json.loads((entry / "manifest.json").read_bytes(), object_pairs_hook=unique_fields)
        scenario_bytes, trace_bytes = scenario_path.read_bytes(), trace_path.read_bytes()
        hashes = {"scenario_sha256": sha256(scenario_bytes), "trace_sha256": sha256(trace_bytes)}
        if manifest != {**identity, **hashes}:
            raise CacheError("cached macro extraction differs from its manifest")
        evidence = json.loads(trace_bytes, object_pairs_hook=unique_fields)
        if not isinstance(evidence, dict) or evidence.get("sha256") != source_hash:
            raise CacheError("cached trace does not match the source report")
        return {"scenario": str(scenario_path), "trace": str(trace_path), "sha256": hashes["scenario_sha256"],
                "trace_sha256": hashes["trace_sha256"], "reused": reused, "revision": REVISION}
    except (OSError, UnicodeError, json.JSONDecodeError, ReviewRequired) as exc:
        raise CacheError(str(exc)) from exc

"""Reusable helpers for CVAT RLE encoding, XML generation, and CCSN batch management."""

from __future__ import annotations

import json
import random
import xml.etree.ElementTree as ET
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from xml.dom import minidom

import numpy as np

from .datasets import (
    DEFAULT_CLASS_COLORS,
    Taxonomy,
    compute_md5,
    load_golden_dataset,
)

DEFAULT_BATCHES_MANIFEST_NAME = "batches_manifest.json"
SPLIT_ORDER = ("train", "val", "test")


def encode_cvat_rle(mask: np.ndarray) -> dict[str, Any] | None:
    """Encode a 2D binary mask into CVAT XML RLE format.

    Returns ``None`` if the mask contains no foreground pixels. Otherwise returns:
    ``{"rle": list[int], "left": int, "top": int, "width": int, "height": int}``
    where ``rle`` alternates counts of 0s and 1s in row-major order over the tight
    bounding box, always starting with the count of leading 0s (0 if top-left is 1).
    """
    arr = np.asarray(mask, dtype=bool)
    if arr.ndim != 2:
        raise ValueError(f"Expected 2D mask array, got shape {arr.shape}")

    if not np.any(arr):
        return None

    ys, xs = np.nonzero(arr)
    left = int(xs.min())
    top = int(ys.min())
    width = int(xs.max() - left + 1)
    height = int(ys.max() - top + 1)

    sub = arr[top : top + height, left : left + width].ravel()
    changes = np.flatnonzero(sub[1:] != sub[:-1]) + 1
    starts = np.concatenate(([0], changes))
    ends = np.concatenate((changes, [sub.size]))
    runs = (ends - starts).astype(int).tolist()

    if bool(sub[0]):
        runs = [0] + runs

    if sum(runs) != width * height:
        raise ValueError(
            f"RLE encoding invariant failed: sum={sum(runs)} != {width}*{height}={width * height}"
        )

    return {
        "rle": runs,
        "left": left,
        "top": top,
        "width": width,
        "height": height,
    }


def taxonomy_cvat_label_name(class_id: int, taxonomy: Taxonomy) -> str:
    """Return canonical CVAT label name matching `golden1/annotations.xml` (e.g. `'1: Cu'`)."""
    if class_id not in taxonomy.classes:
        raise KeyError(f"Class ID {class_id} not present in taxonomy classes.")
    return f"{class_id}: {taxonomy.classes[class_id]}"


def build_cvat_labels_spec(taxonomy: Taxonomy) -> list[dict[str, Any]]:
    """Build ordered CVAT label specifications for all taxonomy classes (`0..12`)."""
    specs: list[dict[str, Any]] = []
    for cid in sorted(taxonomy.classes.keys()):
        specs.append(
            {
                "name": taxonomy_cvat_label_name(cid, taxonomy),
                "color": DEFAULT_CLASS_COLORS.get(cid, "#ffffff"),
                "type": "any",
                "attributes": [],
            }
        )
    return specs


def write_cvat_annotations_xml(
    items: list[dict[str, Any]],
    output_path: Path,
    taxonomy: Taxonomy,
    task_name: str,
) -> None:
    """Write a CVAT 1.1 XML annotation file with implicit sky and pixel-level `<mask>` RLE.

    Each entry in ``items`` must contain:
      - ``filename`` (str)
      - ``width`` (int)
      - ``height`` (int)
      - ``cvat_label`` (str)
      - ``mask_rle`` (dict | None) from :func:`encode_cvat_rle`
    """
    root = ET.Element("annotations")
    version_el = ET.SubElement(root, "version")
    version_el.text = "1.1"

    meta_el = ET.SubElement(root, "meta")
    task_el = ET.SubElement(meta_el, "task")
    ET.SubElement(task_el, "name").text = task_name
    ET.SubElement(task_el, "size").text = str(len(items))
    ET.SubElement(task_el, "mode").text = "annotation"
    ET.SubElement(task_el, "overlap").text = "0"
    ET.SubElement(task_el, "subset").text = "default"
    ET.SubElement(task_el, "start_frame").text = "0"
    ET.SubElement(task_el, "stop_frame").text = str(max(0, len(items) - 1))

    labels_el = ET.SubElement(task_el, "labels")
    for spec in build_cvat_labels_spec(taxonomy):
        lbl_el = ET.SubElement(labels_el, "label")
        ET.SubElement(lbl_el, "name").text = spec["name"]
        ET.SubElement(lbl_el, "color").text = spec["color"]
        ET.SubElement(lbl_el, "type").text = spec["type"]
        ET.SubElement(lbl_el, "attributes")

    ET.SubElement(meta_el, "dumped").text = datetime.now(timezone.utc).strftime(
        "%Y-%m-%d %H:%M:%S.%f+00:00"
    )

    for idx, item in enumerate(items):
        img_el = ET.SubElement(
            root,
            "image",
            attrib={
                "id": str(idx),
                "name": str(item["filename"]),
                "width": str(int(item["width"])),
                "height": str(int(item["height"])),
            },
        )
        mask_rle = item.get("mask_rle")
        if mask_rle is not None:
            ET.SubElement(
                img_el,
                "mask",
                attrib={
                    "label": str(item["cvat_label"]),
                    "source": "auto",
                    "occluded": "0",
                    "rle": ", ".join(str(int(v)) for v in mask_rle["rle"]),
                    "left": str(int(mask_rle["left"])),
                    "top": str(int(mask_rle["top"])),
                    "width": str(int(mask_rle["width"])),
                    "height": str(int(mask_rle["height"])),
                    "z_order": "0",
                },
            )

    raw_bytes = ET.tostring(root, encoding="utf-8")
    pretty_bytes = minidom.parseString(raw_bytes).toprettyxml(indent="  ", encoding="utf-8")
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_bytes(pretty_bytes)


def load_clean_ccsn_pool(
    split_manifest_path: Path,
    data_dir: Path,
    golden_dir: Path,
    taxonomy: Taxonomy,
) -> list[dict[str, Any]]:
    """Load the clean, deduplicated CCSN pool from ``split_manifest.json``.

    Performs belt-and-suspenders MD5 verification against ``data/raw/golden`` and
    confirms every image file exists on disk.
    """
    if not split_manifest_path.is_file():
        raise FileNotFoundError(f"Split manifest not found: {split_manifest_path}")

    manifest = json.loads(split_manifest_path.read_text(encoding="utf-8"))
    golden = load_golden_dataset(golden_dir=golden_dir, taxonomy=taxonomy)
    golden_md5s = golden.exclusion_md5s
    ccsn_map = taxonomy.mapping.get("ccsn", {})

    pool: list[dict[str, Any]] = []
    skipped_golden = 0
    skipped_missing = 0
    seen_md5s: set[str] = set()

    for split_name in SPLIT_ORDER:
        for rec in manifest.get("splits", {}).get(split_name, []):
            rel_path = str(rec["path"])
            abs_path = data_dir / rel_path
            if not abs_path.is_file():
                skipped_missing += 1
                continue

            md5 = str(rec.get("md5") or compute_md5(abs_path))
            # Re-verify actual file bytes against golden holdout
            disk_md5 = compute_md5(abs_path)
            if md5 in golden_md5s or disk_md5 in golden_md5s:
                skipped_golden += 1
                continue
            if disk_md5 in seen_md5s:
                continue
            seen_md5s.add(disk_md5)

            label = str(rec["label"])
            if label not in ccsn_map:
                raise KeyError(f"CCSN label '{label}' missing from taxonomy mapping.")
            unified_id = int(ccsn_map[label])

            pool.append(
                {
                    "path": rel_path,
                    "abs_path": abs_path,
                    "filename": abs_path.name,
                    "label": label,
                    "unified_id": unified_id,
                    "cvat_label": taxonomy_cvat_label_name(unified_id, taxonomy),
                    "source_split": split_name,
                    "md5": disk_md5,
                    "width": int(rec["width"]),
                    "height": int(rec["height"]),
                }
            )

    if skipped_golden > 0:
        raise RuntimeError(
            f"Safety check failed: {skipped_golden} golden holdout image(s) found in split manifest!"
        )
    if skipped_missing > 0:
        raise FileNotFoundError(
            f"{skipped_missing} image(s) referenced in {split_manifest_path} are missing under {data_dir}."
        )

    return pool


def select_stratified_batch(
    pool: list[dict[str, Any]],
    already_used_md5s: set[str],
    per_class: int | None = 10,
    total_limit: int | None = None,
    seed: int = 42,
) -> list[dict[str, Any]]:
    """Deterministically select a stratified batch across CCSN classes and splits.

    Within each class, images are shuffled per ``source_split`` (``train``/``val``/``test``)
    and interleaved round-robin so every batch has a balanced split representation.
    The returned list is sorted cleanly by ``(unified_id, filename)``.
    """
    available = [rec for rec in pool if rec["md5"] not in already_used_md5s]
    by_class: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for rec in available:
        by_class[rec["label"]].append(rec)

    rng = random.Random(seed)
    selected: list[dict[str, Any]] = []

    for label in sorted(by_class.keys(), key=lambda lbl: by_class[lbl][0]["unified_id"]):
        by_split: dict[str, list[dict[str, Any]]] = defaultdict(list)
        for rec in by_class[label]:
            by_split[rec["source_split"]].append(rec)

        split_queues: list[list[dict[str, Any]]] = []
        for sp in SPLIT_ORDER:
            items = list(by_split.get(sp, ()))
            items.sort(key=lambda r: r["filename"])
            rng.shuffle(items)
            if items:
                split_queues.append(items)

        interleaved: list[dict[str, Any]] = []
        max_len = max((len(q) for q in split_queues), default=0)
        for i in range(max_len):
            for q in split_queues:
                if i < len(q):
                    interleaved.append(q[i])

        if per_class is None or per_class <= 0:
            selected.extend(interleaved)
        else:
            selected.extend(interleaved[:per_class])

    if total_limit is not None and total_limit > 0:
        selected = selected[:total_limit]

    selected.sort(key=lambda r: (int(r["unified_id"]), str(r["filename"])))
    return selected


def load_batches_manifest(path: Path) -> dict[str, Any]:
    """Load `batches_manifest.json` or return an empty manifest structure."""
    if not path.is_file():
        return {"batches": {}}
    return json.loads(path.read_text(encoding="utf-8"))


def save_batches_manifest(path: Path, manifest: dict[str, Any]) -> None:
    """Persist `batches_manifest.json` with deterministic formatting."""
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")

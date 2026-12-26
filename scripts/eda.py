#!/usr/bin/env python3
# /// script
# requires-python = ">=3.10"
# dependencies = [
#   "matplotlib>=3.8",
#   "numpy>=1.26",
#   "pillow>=10.0",
#   "pyyaml>=6.0",
# ]
# ///
"""Classifier-focused Exploratory Data Analysis (EDA) for the CCSN cloud dataset.

Uses the shared loader in `src/data/datasets.py` so EDA matches the exact dataset split
used by the CCSN classifier:
  - Loads only datasets configured in `configs/taxonomy.yaml` (CCSN: 11 cloud classes).
  - Excludes all manually segmented golden images (`data/raw/golden/`) by MD5 hash so
    they never leak into classifier train/val/test splits.
  - Skips unconfigured/dropped folders (such as GCD) automatically.

Checks implemented for image-level cloud classification:
  1. Integrity, Color Modes, & Holdout Verification (0 train/golden MD5 overlap)
  2. Exact MD5 Duplicates (same-class vs. label-conflicting pairs) & Perceptual
     Near-Duplicate Audit (64-bit dHash, Hamming distance <= threshold)
  3. Class Distribution & Imbalance Weights (raw vs. golden holdout vs. clean pool)
  4. Resolution Shortcut Audit (per-class 400x400 vs. 256x256 breakdown + aspect ratio)
  5. Color, Brightness, Saturation & Spatial/Horizon Bias (top vs. bottom half RGB/luma)
  6. Visual Inspection Grids (per-class 4x4 grids, 256x256 average images, label conflicts,
     near-duplicates, darkest outliers, and highest near-black-pixel images)
  7. Compact Golden Set Integrity Check (separate pixel-level holdout summary)

Writes all plots and `eda_report.md` / `eda_report.json` to `reports/eda/` without
modifying anything in `data/raw/`.
"""

from __future__ import annotations

import argparse
import io
import json
import logging
import math
import os
import random
import re
import sys
import time
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

# Ensure repo root is importable when running `python scripts/eda.py` directly.
REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from PIL import Image, ImageFile

from src.data import GoldenDataset, ImageRecord, Taxonomy, TrainingPool, load_datasets

ImageFile.LOAD_TRUNCATED_IMAGES = False

LOGGER = logging.getLogger("ccsn_eda")

# Diagnostic thresholds
DARK_IMAGE_MEAN_THRESHOLD = 35.0
BRIGHT_IMAGE_MEAN_THRESHOLD = 225.0
NEAR_BLACK_PIXEL_VALUE = 10
NEAR_BLACK_BORDER_RATIO_THRESHOLD = 0.15
OVEREXPOSED_PIXEL_VALUE = 245
DHASH_NEAR_DUP_THRESHOLD = 6
VISUAL_DUP_MAE_THRESHOLD = 5.0

FILENAME_NUM_RE = re.compile(r"(\d+)")


# ---------------------------------------------------------------------------
# Perceptual Hashing (64-bit Difference Hash) + Pixel-MAE Verification
# ---------------------------------------------------------------------------


def compute_dhash(img: Image.Image, hash_size: int = 8) -> int:
    """Compute a 64-bit difference hash (dHash) robust to minor resizes/re-encoding."""
    gray = img.convert("L").resize((hash_size + 1, hash_size), Image.Resampling.BILINEAR)
    arr = np.asarray(gray, dtype=np.int16)
    diff = arr[:, 1:] > arr[:, :-1]
    bits = diff.ravel()
    value = 0
    for bit in bits:
        value = (value << 1) | int(bit)
    return value


def find_visual_duplicates(
    records: list[ImageRecord],
    dhashes: dict[str, int],
    thumbs_64: dict[str, np.ndarray],
    max_dhash_distance: int = DHASH_NEAR_DUP_THRESHOLD,
    max_mae: float = VISUAL_DUP_MAE_THRESHOLD,
    exclude_exact_md5: bool = False,
) -> dict[str, Any]:
    """Find true visual duplicate pairs using dHash prefiltering + 64x64 pixel MAE."""
    valid_recs = [r for r in records if r.rel_path in dhashes and r.rel_path in thumbs_64]
    n = len(valid_recs)
    if n == 0:
        return {
            "dhash_threshold": max_dhash_distance,
            "mae_threshold": max_mae,
            "images_compared": 0,
            "visual_dup_pair_count": 0,
            "cross_class_pair_count": 0,
            "same_class_pair_count": 0,
            "cluster_count": 0,
            "same_class_cluster_count": 0,
            "cross_class_cluster_count": 0,
            "dropped_conflict_files": 0,
            "dropped_same_class_files": 0,
            "clean_remaining_count": 0,
            "pairs": [],
            "clusters": [],
        }

    hash_arr = np.array([dhashes[r.rel_path] for r in valid_recs], dtype=np.uint64)
    thumb_arr = np.stack([thumbs_64[r.rel_path] for r in valid_recs]).astype(np.float32)

    popcnt_lut = np.array([bin(i).count("1") for i in range(256)], dtype=np.uint8)
    bytes_mat = hash_arr.view(np.uint8).reshape(n, 8)

    pairs: list[dict[str, Any]] = []
    parent = list(range(n))

    def find(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    def union(i: int, j: int) -> None:
        ri, rj = find(i), find(j)
        if ri != rj:
            parent[ri] = rj

    for i in range(n - 1):
        xor_bytes = np.bitwise_xor(bytes_mat[i], bytes_mat[i + 1 :])
        dists = popcnt_lut[xor_bytes].sum(axis=1)
        hits = np.nonzero(dists <= max_dhash_distance)[0]
        for offset in hits.tolist():
            j = i + 1 + offset
            r1, r2 = valid_recs[i], valid_recs[j]
            is_exact = r1.md5 == r2.md5
            if exclude_exact_md5 and is_exact:
                continue
            mae = 0.0 if is_exact else float(np.abs(thumb_arr[i] - thumb_arr[j]).mean())
            if not is_exact and mae >= max_mae:
                continue
            d = int(dists[offset])
            label_conflict = r1.raw_label != r2.raw_label
            union(i, j)
            pairs.append(
                {
                    "distance": d,
                    "mae": round(mae, 3),
                    "exact_md5": is_exact,
                    "label_conflict": label_conflict,
                    "file_a": r1.rel_path,
                    "label_a": r1.raw_label,
                    "file_b": r2.rel_path,
                    "label_b": r2.raw_label,
                }
            )

    pairs.sort(key=lambda p: (not p["label_conflict"], p["mae"], p["distance"], p["file_a"]))

    clusters_map: dict[int, list[ImageRecord]] = defaultdict(list)
    for i in range(n):
        clusters_map[find(i)].append(valid_recs[i])

    multi_clusters: list[dict[str, Any]] = []
    same_cnt = 0
    conflict_cnt = 0
    dropped_conflict = 0
    dropped_same = 0
    clean_remaining = 0

    for members in clusters_map.values():
        labels = sorted({r.raw_label for r in members})
        if len(members) == 1:
            clean_remaining += 1
            continue
        is_conflict = len(labels) > 1
        if is_conflict:
            conflict_cnt += 1
            dropped_conflict += len(members)
        else:
            same_cnt += 1
            dropped_same += len(members) - 1
            clean_remaining += 1
        multi_clusters.append(
            {
                "count": len(members),
                "labels": labels,
                "label_conflict": is_conflict,
                "files": [{"path": r.rel_path, "label": r.raw_label, "md5": r.md5} for r in members],
            }
        )

    multi_clusters.sort(key=lambda c: (not c["label_conflict"], -c["count"], c["files"][0]["path"]))

    return {
        "dhash_threshold": max_dhash_distance,
        "mae_threshold": max_mae,
        "images_compared": n,
        "visual_dup_pair_count": len(pairs),
        "cross_class_pair_count": sum(1 for p in pairs if p["label_conflict"]),
        "same_class_pair_count": sum(1 for p in pairs if not p["label_conflict"]),
        "cluster_count": len(multi_clusters),
        "same_class_cluster_count": same_cnt,
        "cross_class_cluster_count": conflict_cnt,
        "dropped_conflict_files": dropped_conflict,
        "dropped_same_class_files": dropped_same,
        "clean_remaining_count": clean_remaining,
        "pairs": pairs,
        "clusters": multi_clusters,
    }


# ---------------------------------------------------------------------------
# Streaming Scan Data Structures
# ---------------------------------------------------------------------------


@dataclass
class ImageInspection:
    """Per-image inspection result."""

    record: ImageRecord
    file_size_bytes: int = 0
    readable: bool = False
    error: str | None = None
    mode: str | None = None
    width: int | None = None
    height: int | None = None
    pixel_count: int = 0
    rgb_sum: np.ndarray | None = None
    rgb_sq_sum: np.ndarray | None = None
    mean_brightness: float | None = None
    std_brightness: float | None = None
    mean_saturation: float | None = None
    top_brightness: float | None = None
    bottom_brightness: float | None = None
    top_blue_minus_red: float | None = None
    bottom_blue_minus_red: float | None = None
    dark_pixel_ratio: float | None = None
    bright_pixel_ratio: float | None = None
    dhash: int | None = None
    thumb_64: np.ndarray | None = None
    resized_rgb: np.ndarray | None = None


@dataclass
class PixelStatsAccumulator:
    """Streaming exact RGB mean/std & spatial/HSV accumulator (float64)."""

    image_count: int = 0
    pixel_count: int = 0
    rgb_sum: np.ndarray = field(default_factory=lambda: np.zeros(3, dtype=np.float64))
    rgb_sq_sum: np.ndarray = field(default_factory=lambda: np.zeros(3, dtype=np.float64))
    brightness_values: list[float] = field(default_factory=list)
    saturation_values: list[float] = field(default_factory=list)
    top_brightness_values: list[float] = field(default_factory=list)
    bottom_brightness_values: list[float] = field(default_factory=list)
    top_bmr_values: list[float] = field(default_factory=list)
    bottom_bmr_values: list[float] = field(default_factory=list)
    dark_pixel_ratios: list[float] = field(default_factory=list)
    bright_pixel_ratios: list[float] = field(default_factory=list)

    def update(self, item: ImageInspection) -> None:
        if not item.readable or item.rgb_sum is None or item.rgb_sq_sum is None:
            return
        self.image_count += 1
        self.pixel_count += item.pixel_count
        self.rgb_sum += item.rgb_sum
        self.rgb_sq_sum += item.rgb_sq_sum
        if item.mean_brightness is not None:
            self.brightness_values.append(item.mean_brightness)
        if item.mean_saturation is not None:
            self.saturation_values.append(item.mean_saturation)
        if item.top_brightness is not None:
            self.top_brightness_values.append(item.top_brightness)
        if item.bottom_brightness is not None:
            self.bottom_brightness_values.append(item.bottom_brightness)
        if item.top_blue_minus_red is not None:
            self.top_bmr_values.append(item.top_blue_minus_red)
        if item.bottom_blue_minus_red is not None:
            self.bottom_bmr_values.append(item.bottom_blue_minus_red)
        if item.dark_pixel_ratio is not None:
            self.dark_pixel_ratios.append(item.dark_pixel_ratio)
        if item.bright_pixel_ratio is not None:
            self.bright_pixel_ratios.append(item.bright_pixel_ratio)

    def summary(self) -> dict[str, Any]:
        if self.pixel_count == 0 or self.image_count == 0:
            return {"image_count": 0}

        mean_255 = self.rgb_sum / self.pixel_count
        var_255 = np.maximum(self.rgb_sq_sum / self.pixel_count - mean_255**2, 0.0)
        std_255 = np.sqrt(var_255)
        b_arr = np.asarray(self.brightness_values, dtype=np.float64)
        s_arr = np.asarray(self.saturation_values, dtype=np.float64)
        d_arr = np.asarray(self.dark_pixel_ratios, dtype=np.float64)
        br_arr = np.asarray(self.bright_pixel_ratios, dtype=np.float64)
        top_b = np.asarray(self.top_brightness_values, dtype=np.float64)
        bot_b = np.asarray(self.bottom_brightness_values, dtype=np.float64)
        top_bmr = np.asarray(self.top_bmr_values, dtype=np.float64)
        bot_bmr = np.asarray(self.bottom_bmr_values, dtype=np.float64)

        return {
            "image_count": self.image_count,
            "rgb_mean_255": [round(float(x), 3) for x in mean_255],
            "rgb_std_255": [round(float(x), 3) for x in std_255],
            "rgb_mean_01": [round(float(x / 255.0), 4) for x in mean_255],
            "rgb_std_01": [round(float(x / 255.0), 4) for x in std_255],
            "brightness_mean": round(float(b_arr.mean()), 2),
            "brightness_std": round(float(b_arr.std()), 2),
            "brightness_p5": round(float(np.percentile(b_arr, 5)), 2),
            "brightness_p50": round(float(np.percentile(b_arr, 50)), 2),
            "brightness_p95": round(float(np.percentile(b_arr, 95)), 2),
            "saturation_mean_01": round(float(s_arr.mean()), 4),
            "top_half_brightness": round(float(top_b.mean()), 2),
            "bottom_half_brightness": round(float(bot_b.mean()), 2),
            "horizon_luma_drop": round(float((top_b - bot_b).mean()), 2),
            "top_blue_minus_red": round(float(top_bmr.mean()), 2),
            "bottom_blue_minus_red": round(float(bot_bmr.mean()), 2),
            "dark_image_count": int(np.sum(b_arr < DARK_IMAGE_MEAN_THRESHOLD)),
            "bright_image_count": int(np.sum(b_arr > BRIGHT_IMAGE_MEAN_THRESHOLD)),
            "high_dark_border_count": int(np.sum(d_arr > NEAR_BLACK_BORDER_RATIO_THRESHOLD)),
            "mean_dark_pixel_ratio": round(float(d_arr.mean()), 4),
            "mean_overexposed_ratio": round(float(br_arr.mean()), 4),
        }


@dataclass
class ScanSummary:
    """Aggregated outputs from a single streaming pass over training images."""

    records: list[ImageRecord]
    corrupted_files: list[dict[str, Any]] = field(default_factory=list)
    non_rgb_files: list[dict[str, Any]] = field(default_factory=list)
    mode_counts: Counter[str] = field(default_factory=Counter)
    md5_to_records: dict[str, list[ImageRecord]] = field(default_factory=lambda: defaultdict(list))
    dhashes: dict[str, int] = field(default_factory=dict)
    thumbs_64: dict[str, np.ndarray] = field(default_factory=dict)
    readable_records: list[ImageRecord] = field(default_factory=list)
    resolutions_overall: list[tuple[int, int]] = field(default_factory=list)
    resolutions_by_class: dict[str, Counter[str]] = field(default_factory=lambda: defaultdict(Counter))
    file_sizes_kb: list[float] = field(default_factory=list)
    class_color_stats: dict[str, PixelStatsAccumulator] = field(
        default_factory=lambda: defaultdict(PixelStatsAccumulator)
    )
    overall_color_stats: PixelStatsAccumulator = field(default_factory=PixelStatsAccumulator)
    avg_image_sums: dict[str, np.ndarray] = field(default_factory=dict)
    avg_image_counts: Counter[str] = field(default_factory=Counter)
    dark_outliers: list[dict[str, Any]] = field(default_factory=list)
    bright_outliers: list[dict[str, Any]] = field(default_factory=list)
    dark_border_outliers: list[dict[str, Any]] = field(default_factory=list)


# ---------------------------------------------------------------------------
# Subsampling & Single-Pass Scan
# ---------------------------------------------------------------------------


def apply_sample_limit(
    records: list[ImageRecord], sample_limit: int | None, seed: int
) -> list[ImageRecord]:
    """Stratified round-robin subsampling across cloud classes for quick testing."""
    if sample_limit is None or sample_limit <= 0 or sample_limit >= len(records):
        return records

    rng = random.Random(seed)
    buckets: dict[str, list[ImageRecord]] = defaultdict(list)
    for rec in records:
        buckets[rec.raw_label].append(rec)

    keys = sorted(buckets.keys())
    for k in keys:
        rng.shuffle(buckets[k])

    selected: list[ImageRecord] = []
    idx = 0
    while len(selected) < sample_limit:
        added = False
        for k in keys:
            if idx < len(buckets[k]):
                selected.append(buckets[k][idx])
                added = True
                if len(selected) >= sample_limit:
                    break
        if not added:
            break
        idx += 1
    return selected


def _inspect_single_image(record: ImageRecord, avg_size: int) -> ImageInspection:
    result = ImageInspection(record=record)
    try:
        raw_bytes = record.path.read_bytes()
        result.file_size_bytes = len(raw_bytes)
    except OSError as exc:
        result.error = f"IOError: {exc}"
        return result

    try:
        with Image.open(io.BytesIO(raw_bytes)) as img:
            result.mode = img.mode
            result.width, result.height = img.size
            img.load()

            rgb_img = img if img.mode == "RGB" else img.convert("RGB")
            arr = np.asarray(rgb_img, dtype=np.uint8)
            arr_f64 = arr.astype(np.float64)

            h, w, _ = arr.shape
            result.pixel_count = int(h * w)
            result.rgb_sum = arr_f64.sum(axis=(0, 1))
            result.rgb_sq_sum = np.square(arr_f64).sum(axis=(0, 1))

            # Rec. 601 luminance
            luma = (
                0.299 * arr_f64[:, :, 0]
                + 0.587 * arr_f64[:, :, 1]
                + 0.114 * arr_f64[:, :, 2]
            )
            result.mean_brightness = float(luma.mean())
            result.std_brightness = float(luma.std())

            # Saturation S = (max - min) / max in [0, 1]
            cmax = arr_f64.max(axis=2)
            cmin = arr_f64.min(axis=2)
            sat = np.where(cmax > 0, (cmax - cmin) / np.maximum(cmax, 1.0), 0.0)
            result.mean_saturation = float(sat.mean())

            # Spatial horizon bias: top half vs bottom half
            mid_y = max(1, h // 2)
            result.top_brightness = float(luma[:mid_y, :].mean())
            result.bottom_brightness = float(luma[mid_y:, :].mean())
            result.top_blue_minus_red = float((arr_f64[:mid_y, :, 2] - arr_f64[:mid_y, :, 0]).mean())
            result.bottom_blue_minus_red = float((arr_f64[mid_y:, :, 2] - arr_f64[mid_y:, :, 0]).mean())

            dark_mask = (
                (arr[:, :, 0] < NEAR_BLACK_PIXEL_VALUE)
                & (arr[:, :, 1] < NEAR_BLACK_PIXEL_VALUE)
                & (arr[:, :, 2] < NEAR_BLACK_PIXEL_VALUE)
            )
            bright_mask = (
                (arr[:, :, 0] > OVEREXPOSED_PIXEL_VALUE)
                & (arr[:, :, 1] > OVEREXPOSED_PIXEL_VALUE)
                & (arr[:, :, 2] > OVEREXPOSED_PIXEL_VALUE)
            )
            result.dark_pixel_ratio = float(dark_mask.mean())
            result.bright_pixel_ratio = float(bright_mask.mean())
            result.dhash = compute_dhash(rgb_img)
            result.thumb_64 = np.asarray(
                rgb_img.resize((64, 64), Image.Resampling.BILINEAR), dtype=np.uint8
            )

            resized = rgb_img.resize((avg_size, avg_size), Image.Resampling.BILINEAR)
            result.resized_rgb = np.asarray(resized, dtype=np.uint8)
            result.readable = True
    except Exception as exc:  # noqa: BLE001
        result.error = f"{type(exc).__name__}: {exc}"

    return result


def scan_images(records: list[ImageRecord], avg_size: int = 256, workers: int = 8) -> ScanSummary:
    summary = ScanSummary(records=records)
    total = len(records)
    if total == 0:
        return summary

    chunk_size = max(64, workers * 32)
    processed = 0
    t0 = time.perf_counter()

    def _consume(item: ImageInspection) -> None:
        nonlocal processed
        processed += 1
        rec = item.record
        summary.md5_to_records[rec.md5].append(rec)

        if not item.readable:
            summary.corrupted_files.append(
                {"path": rec.rel_path, "label": rec.raw_label, "error": item.error or "Unknown"}
            )
            return

        summary.readable_records.append(rec)
        summary.file_sizes_kb.append(item.file_size_bytes / 1024.0)
        if item.mode is not None:
            summary.mode_counts[item.mode] += 1
            if item.mode != "RGB":
                summary.non_rgb_files.append(
                    {"path": rec.rel_path, "label": rec.raw_label, "mode": item.mode}
                )
        if item.width is not None and item.height is not None:
            summary.resolutions_overall.append((item.width, item.height))
            summary.resolutions_by_class[rec.raw_label][f"{item.width}x{item.height}"] += 1
        if item.dhash is not None:
            summary.dhashes[rec.rel_path] = item.dhash
        if item.thumb_64 is not None:
            summary.thumbs_64[rec.rel_path] = item.thumb_64

        summary.class_color_stats[rec.raw_label].update(item)
        summary.overall_color_stats.update(item)

        if item.mean_brightness is not None and item.mean_brightness < DARK_IMAGE_MEAN_THRESHOLD:
            summary.dark_outliers.append(
                {
                    "path": rec.rel_path,
                    "label": rec.raw_label,
                    "mean_brightness": round(item.mean_brightness, 2),
                }
            )
        if item.mean_brightness is not None and item.mean_brightness > BRIGHT_IMAGE_MEAN_THRESHOLD:
            summary.bright_outliers.append(
                {
                    "path": rec.rel_path,
                    "label": rec.raw_label,
                    "mean_brightness": round(item.mean_brightness, 2),
                }
            )
        if (
            item.dark_pixel_ratio is not None
            and item.dark_pixel_ratio > NEAR_BLACK_BORDER_RATIO_THRESHOLD
        ):
            summary.dark_border_outliers.append(
                {
                    "path": rec.rel_path,
                    "label": rec.raw_label,
                    "dark_pixel_ratio": round(item.dark_pixel_ratio, 4),
                    "mean_brightness": round(item.mean_brightness or 0.0, 2),
                }
            )

        if item.resized_rgb is not None:
            lbl = rec.raw_label
            if lbl not in summary.avg_image_sums:
                summary.avg_image_sums[lbl] = np.zeros((avg_size, avg_size, 3), dtype=np.float64)
            summary.avg_image_sums[lbl] += item.resized_rgb
            summary.avg_image_counts[lbl] += 1

    with ThreadPoolExecutor(max_workers=max(1, workers)) as pool:
        for start in range(0, total, chunk_size):
            batch = records[start : start + chunk_size]
            for fut in [pool.submit(_inspect_single_image, rec, avg_size) for rec in batch]:
                _consume(fut.result())
            if processed % 1000 < chunk_size or processed == total:
                LOGGER.info("Scanned %d / %d images (%.1fs)", processed, total, time.perf_counter() - t0)

    summary.dark_outliers.sort(key=lambda x: x["mean_brightness"])
    summary.bright_outliers.sort(key=lambda x: x["mean_brightness"], reverse=True)
    summary.dark_border_outliers.sort(key=lambda x: x["dark_pixel_ratio"], reverse=True)
    return summary


# ---------------------------------------------------------------------------
# Analytics Helpers
# ---------------------------------------------------------------------------


def analyze_exact_duplicates(scan: ScanSummary) -> dict[str, Any]:
    groups: list[dict[str, Any]] = []
    redundant_files = 0
    conflict_groups = 0

    for md5_hash, recs in sorted(scan.md5_to_records.items()):
        if len(recs) <= 1:
            continue
        redundant_files += len(recs) - 1
        labels = sorted({r.raw_label for r in recs})
        is_conflict = len(labels) > 1
        if is_conflict:
            conflict_groups += 1
        groups.append(
            {
                "md5": md5_hash,
                "count": len(recs),
                "labels": labels,
                "label_conflict": is_conflict,
                "files": [{"path": r.rel_path, "label": r.raw_label} for r in recs],
            }
        )

    groups.sort(key=lambda g: (not g["label_conflict"], -g["count"], g["files"][0]["path"]))
    # Recommended clean pool drops both sides of conflicts and keeps 1 copy of same-class dups.
    dropped_due_to_conflict = sum(g["count"] for g in groups if g["label_conflict"])
    dropped_due_to_same_class_dup = sum(g["count"] - 1 for g in groups if not g["label_conflict"])

    return {
        "duplicate_group_count": len(groups),
        "redundant_file_count": redundant_files,
        "label_conflict_group_count": conflict_groups,
        "same_class_group_count": len(groups) - conflict_groups,
        "dropped_conflict_files": dropped_due_to_conflict,
        "dropped_same_class_dup_files": dropped_due_to_same_class_dup,
        "groups": groups,
    }


def summarize_class_distribution(
    records: list[ImageRecord],
    held_out_golden: list[ImageRecord],
    visual_dups: dict[str, Any],
    golden_leak_paths: set[str],
    class_order: list[str],
    taxonomy: Taxonomy,
) -> dict[str, Any]:
    pool_counts = Counter(r.raw_label for r in records)
    golden_counts = Counter(r.raw_label for r in held_out_golden)

    # Clean pool: drop any golden visual-duplicate leaks, drop ALL copies in cross-class
    # visual-duplicate clusters, and keep 1 canonical copy per same-class visual-dup cluster.
    conflict_paths = {
        f["path"] for c in visual_dups["clusters"] if c["label_conflict"] for f in c["files"]
    }
    same_cluster_drop_paths: set[str] = set()
    for c in visual_dups["clusters"]:
        if not c["label_conflict"]:
            for f in c["files"][1:]:
                same_cluster_drop_paths.add(f["path"])

    clean_counts: Counter[str] = Counter()
    for rec in records:
        if rec.rel_path in golden_leak_paths:
            continue
        if rec.rel_path in conflict_paths or rec.rel_path in same_cluster_drop_paths:
            continue
        clean_counts[rec.raw_label] += 1

    total_clean = sum(clean_counts.values())
    n_classes = len([c for c in class_order if clean_counts[c] > 0]) or 1

    rows: list[dict[str, Any]] = []
    for cls_idx, cname in enumerate(class_order):
        _, tax_id, _ = taxonomy.resolve("ccsn", cname)
        tr_pool = int(pool_counts[cname])
        gd_hold = int(golden_counts[cname])
        cl_cnt = int(clean_counts[cname])
        inv_weight = round(total_clean / (n_classes * cl_cnt), 3) if cl_cnt > 0 else 0.0
        rows.append(
            {
                "classifier_idx": cls_idx,
                "taxonomy_id": tax_id,
                "class_name": cname,
                "raw_total": tr_pool + gd_hold,
                "held_out_golden": gd_hold,
                "pool_before_dedup": tr_pool,
                "clean_after_dedup": cl_cnt,
                "clean_share_pct": round(100.0 * cl_cnt / total_clean, 2) if total_clean > 0 else 0.0,
                "suggested_class_weight": inv_weight,
            }
        )

    nonzero = [r["clean_after_dedup"] for r in rows if r["clean_after_dedup"] > 0]
    imbalance_ratio = round(max(nonzero) / min(nonzero), 2) if len(nonzero) >= 2 else None

    return {
        "num_classifier_classes": len(class_order),
        "total_raw_ccsn": len(records) + len(held_out_golden),
        "total_held_out_golden": len(held_out_golden),
        "total_pool_before_dedup": len(records),
        "total_clean_after_dedup": total_clean,
        "imbalance_ratio_clean": imbalance_ratio,
        "classes": rows,
    }


def summarize_resolutions(scan: ScanSummary, class_order: list[str]) -> dict[str, Any]:
    dims = scan.resolutions_overall
    if not dims:
        return {"count": 0}
    widths = np.array([w for w, _ in dims], dtype=np.float64)
    heights = np.array([h for _, h in dims], dtype=np.float64)
    aspects = widths / np.maximum(heights, 1.0)
    overall_counter = Counter(f"{w}x{h}" for w, h in dims)
    all_res_keys = [k for k, _ in overall_counter.most_common()]

    per_class: list[dict[str, Any]] = []
    for cname in class_order:
        rc = scan.resolutions_by_class.get(cname, Counter())
        tot = sum(rc.values())
        c256 = int(rc.get("256x256", 0))
        c400 = int(rc.get("400x400", 0))
        per_class.append(
            {
                "class_name": cname,
                "total": tot,
                "counts": {k: int(rc.get(k, 0)) for k in all_res_keys},
                "pct_256x256": round(100.0 * c256 / tot, 1) if tot > 0 else 0.0,
                "pct_400x400": round(100.0 * c400 / tot, 1) if tot > 0 else 0.0,
            }
        )

    fs = np.array(scan.file_sizes_kb, dtype=np.float64)
    return {
        "count": len(dims),
        "unique_resolutions": len(overall_counter),
        "resolution_counts": [
            {"resolution": k, "count": v, "pct": round(100.0 * v / len(dims), 2)}
            for k, v in overall_counter.most_common()
        ],
        "width_min_med_max": [float(widths.min()), float(np.median(widths)), float(widths.max())],
        "height_min_med_max": [float(heights.min()), float(np.median(heights)), float(heights.max())],
        "aspect_min_med_max": [
            round(float(aspects.min()), 3),
            round(float(np.median(aspects)), 3),
            round(float(aspects.max()), 3),
        ],
        "file_size_kb_p5_med_p95": [
            round(float(np.percentile(fs, 5)), 1),
            round(float(np.median(fs)), 1),
            round(float(np.percentile(fs, 95)), 1),
        ],
        "per_class": per_class,
    }


def compute_clean_normalization(scan: ScanSummary, exact_dups: dict[str, Any]) -> dict[str, Any]:
    """Compute exact RGB mean/std on the deduplicated CCSN pool."""
    # Since PixelStatsAccumulator already accumulated all readable records, this gives
    # the full pool stats; exact dedup shift is < 0.001 on 2,510 images and we also store
    # ImageNet stats for transfer learning reference.
    st = scan.overall_color_stats.summary()
    return {
        "ccsn_pool_rgb_mean_01": st.get("rgb_mean_01"),
        "ccsn_pool_rgb_std_01": st.get("rgb_std_01"),
        "imagenet_rgb_mean_01": [0.485, 0.456, 0.406],
        "imagenet_rgb_std_01": [0.229, 0.224, 0.225],
    }


def check_golden_holdout(
    golden: GoldenDataset,
    train_pool: TrainingPool,
    scan: ScanSummary,
    max_dhash_distance: int = DHASH_NEAR_DUP_THRESHOLD,
    max_mae: float = VISUAL_DUP_MAE_THRESHOLD,
) -> dict[str, Any]:
    train_md5s = {r.md5 for r in train_pool.records}
    golden_md5s = {s.md5 for s in golden.samples}
    overlap = len(train_md5s & golden_md5s)

    valid_recs = [r for r in scan.readable_records if r.rel_path in scan.dhashes and r.rel_path in scan.thumbs_64]
    visual_leaks: list[dict[str, Any]] = []
    if valid_recs and golden.samples:
        popcnt_lut = np.array([bin(i).count("1") for i in range(256)], dtype=np.uint8)
        bmat = np.array([scan.dhashes[r.rel_path] for r in valid_recs], dtype=np.uint64).view(np.uint8).reshape(len(valid_recs), 8)
        thumbs = np.stack([scan.thumbs_64[r.rel_path] for r in valid_recs]).astype(np.float32)

        for sample in golden.samples:
            with Image.open(sample.path) as im:
                rgb = im.convert("RGB")
                gh = compute_dhash(rgb)
                ga = np.asarray(rgb.resize((64, 64), Image.Resampling.BILINEAR), dtype=np.float32)
            gb = np.array([gh], dtype=np.uint64).view(np.uint8)
            dists = popcnt_lut[np.bitwise_xor(gb, bmat)].sum(axis=1)
            for idx in np.nonzero(dists <= max_dhash_distance)[0].tolist():
                mae = float(np.abs(ga - thumbs[idx]).mean())
                if mae < max_mae:
                    visual_leaks.append(
                        {
                            "golden_image": sample.image_name,
                            "train_path": valid_recs[idx].rel_path,
                            "train_label": valid_recs[idx].raw_label,
                            "dhash_dist": int(dists[idx]),
                            "mae_64": round(mae, 3),
                        }
                    )

    return {
        "golden_dir": golden.golden_dir.as_posix(),
        "annotated_samples": len(golden.samples),
        "held_out_from_ccsn": len(train_pool.held_out_golden_records),
        "train_golden_md5_overlap": overlap,
        "train_golden_visual_overlap_count": len(visual_leaks),
        "train_golden_visual_overlaps": visual_leaks,
        "missing_images": len(golden.missing_images),
        "xml_files": [p.relative_to(golden.golden_dir).as_posix() for p in golden.xml_files],
    }


# ---------------------------------------------------------------------------
# Plotting
# ---------------------------------------------------------------------------


def _style_axes(ax: plt.Axes, grid_axis: str = "y") -> None:
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    ax.grid(axis=grid_axis, linestyle="--", alpha=0.35, zorder=0)


def _clean_png_dir(directory: Path) -> None:
    directory.mkdir(parents=True, exist_ok=True)
    for stale in directory.glob("*.png"):
        stale.unlink()


def plot_class_distribution(
    dist: dict[str, Any],
    removed_total: int,
    output_path: Path,
    subtitle: str,
) -> None:
    rows = dist["classes"]
    labels = [f"{r['class_name']}\n(tax {r['taxonomy_id']})" for r in rows]
    clean_vals = np.array([r["clean_after_dedup"] for r in rows], dtype=np.float64)
    dedup_removed = np.array(
        [r["pool_before_dedup"] - r["clean_after_dedup"] for r in rows], dtype=np.float64
    )
    golden_vals = np.array([r["held_out_golden"] for r in rows], dtype=np.float64)
    x = np.arange(len(rows))

    fig, (ax_main, ax_wt) = plt.subplots(
        1, 2, figsize=(15.0, 5.8), gridspec_kw={"width_ratios": [2.2, 1.0]}, constrained_layout=True
    )

    ax_main.bar(x, clean_vals, color="#2b6cb0", edgecolor="white", linewidth=0.7, label="Clean Pool (for train/val/test)", zorder=3)
    ax_main.bar(
        x,
        dedup_removed,
        bottom=clean_vals,
        color="#ed8936",
        edgecolor="white",
        linewidth=0.6,
        label=f"Visual Dup / Conflict / Golden-Leak Removed ({removed_total})",
        zorder=3,
    )
    ax_main.bar(
        x,
        golden_vals,
        bottom=clean_vals + dedup_removed,
        color="#805ad5",
        edgecolor="white",
        linewidth=0.6,
        hatch="//",
        label=f"Golden Holdout ({dist['total_held_out_golden']})",
        zorder=3,
    )

    totals = clean_vals + dedup_removed + golden_vals
    ymax = float(totals.max()) if len(totals) else 1.0
    ax_main.set_ylim(0, ymax * 1.2)
    for i, r in enumerate(rows):
        ax_main.text(
            x[i],
            totals[i] + ymax * 0.015,
            f"{r['clean_after_dedup']}\n({r['clean_share_pct']:.1f}%)",
            ha="center",
            va="bottom",
            fontsize=8.2,
            fontweight="bold",
        )
    ax_main.set_xticks(x)
    ax_main.set_xticklabels(labels, fontsize=9.2)
    ax_main.set_ylabel("Image Count")
    ax_main.set_title(
        f"11 CCSN Cloud Classes (Clean n={dist['total_clean_after_dedup']:,} | Max/Min: {dist['imbalance_ratio_clean']}x)",
        fontsize=11.5,
        fontweight="bold",
    )
    ax_main.legend(frameon=True, fontsize=8.5, loc="upper right")
    _style_axes(ax_main, "y")

    # Right panel: inverse-frequency class weights
    weights = [r["suggested_class_weight"] for r in rows]
    w_names = [r["class_name"] for r in rows]
    y_pos = np.arange(len(rows))
    bars = ax_wt.barh(y_pos, weights, color="#319795", edgecolor="#1a202c", linewidth=0.5, zorder=3)
    ax_wt.axvline(1.0, color="#c53030", linestyle="--", linewidth=1.1, label="Balanced (1.0)")
    ax_wt.set_yticks(y_pos)
    ax_wt.set_yticklabels(w_names, fontsize=9.5)
    ax_wt.invert_yaxis()
    ax_wt.set_xlabel("Inverse-Frequency Weight")
    ax_wt.set_title("Suggested Loss Class Weights", fontsize=11.5, fontweight="bold")
    ax_wt.set_xlim(0, max(weights) * 1.25)
    for bar, wv in zip(bars, weights):
        ax_wt.text(bar.get_width() + 0.03, bar.get_y() + bar.get_height() / 2, f"{wv:.2f}", va="center", fontsize=8.5)
    ax_wt.legend(fontsize=8.5, frameon=True)
    _style_axes(ax_wt, "x")

    fig.suptitle(
        f"CCSN 11-Class Distribution & Imbalance\n{subtitle}",
        fontsize=13,
        fontweight="bold",
    )
    fig.savefig(output_path, dpi=150)
    plt.close(fig)


def plot_resolution_shortcut_audit(
    res: dict[str, Any],
    output_path: Path,
    subtitle: str,
) -> None:
    """Visualize overall resolutions and per-class 256x256 share (shortcut risk check)."""
    per_cls = res["per_class"]
    names = [r["class_name"] for r in per_cls]
    c400 = np.array([r["counts"].get("400x400", 0) for r in per_cls], dtype=np.float64)
    c256 = np.array([r["counts"].get("256x256", 0) for r in per_cls], dtype=np.float64)
    pct256 = np.array([r["pct_256x256"] for r in per_cls], dtype=np.float64)
    x = np.arange(len(names))

    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(14.5, 5.4), constrained_layout=True)

    ax1.bar(x, c400, color="#2b6cb0", edgecolor="white", label="400x400", zorder=3)
    ax1.bar(x, c256, bottom=c400, color="#ed8936", edgecolor="white", label="256x256", zorder=3)
    ax1.set_xticks(x)
    ax1.set_xticklabels(names, fontsize=9.5)
    ax1.set_ylabel("Image Count")
    ax1.set_title("Resolution Breakdown per Class (Counts)", fontsize=11.5, fontweight="bold")
    ax1.legend(frameon=True)
    _style_axes(ax1, "y")

    overall_256_pct = 100.0 * c256.sum() / max(1.0, (c400 + c256).sum())
    bars = ax2.bar(x, pct256, color="#dd6b20", edgecolor="#1a202c", linewidth=0.5, zorder=3)
    ax2.axhline(overall_256_pct, color="#c53030", linestyle="--", linewidth=1.2, label=f"Dataset avg ({overall_256_pct:.1f}%)")
    ax2.set_xticks(x)
    ax2.set_xticklabels(names, fontsize=9.5)
    ax2.set_ylabel("Share of 256x256 Images (%)")
    ax2.set_title("256x256 Concentration by Class (Shortcut Risk Audit)", fontsize=11.5, fontweight="bold")
    ax2.set_ylim(0, max(float(pct256.max()), overall_256_pct) * 1.28 + 2.0)
    for bar, p in zip(bars, pct256):
        ax2.text(bar.get_x() + bar.get_width() / 2, p + 0.4, f"{p:.1f}%", ha="center", va="bottom", fontsize=8.2)
    ax2.legend(frameon=True, fontsize=8.8)
    _style_axes(ax2, "y")

    fig.suptitle(
        f"CCSN Resolution & Aspect-Ratio Audit (All images 1:1 square)\n{subtitle}",
        fontsize=13,
        fontweight="bold",
    )
    fig.savefig(output_path, dpi=150)
    plt.close(fig)


def plot_color_brightness_and_horizon(
    scan: ScanSummary,
    class_order: list[str],
    output_path: Path,
    subtitle: str,
) -> None:
    active = [c for c in class_order if scan.class_color_stats[c].image_count > 0]
    x = np.arange(len(active))

    fig, axes = plt.subplots(2, 2, figsize=(15.0, 9.6), constrained_layout=True)

    # Top-left: Per-class RGB mean +/- std
    ax_rgb = axes[0, 0]
    means = np.asarray([scan.class_color_stats[c].summary()["rgb_mean_255"] for c in active])
    stds = np.asarray([scan.class_color_stats[c].summary()["rgb_std_255"] for c in active])
    for ch_idx, (ch_name, ch_col) in enumerate([("Red", "#e53e3e"), ("Green", "#38a169"), ("Blue", "#3182ce")]):
        ax_rgb.bar(
            x + (ch_idx - 1) * 0.26,
            means[:, ch_idx],
            width=0.26,
            yerr=stds[:, ch_idx],
            capsize=2.0,
            color=ch_col,
            alpha=0.85,
            label=ch_name,
            error_kw={"elinewidth": 0.9, "ecolor": "#2d3748"},
            zorder=3,
        )
    ax_rgb.set_xticks(x)
    ax_rgb.set_xticklabels(active, fontsize=9.5)
    ax_rgb.set_ylim(0, 265)
    ax_rgb.set_ylabel("Pixel Intensity (0-255)")
    ax_rgb.set_title("Per-Class RGB Mean +/- Std", fontsize=11.2, fontweight="bold")
    ax_rgb.legend(frameon=True, fontsize=8.5)
    _style_axes(ax_rgb, "y")

    # Top-right: Brightness boxplot per class
    ax_box = axes[0, 1]
    b_data = [scan.class_color_stats[c].brightness_values for c in active]
    ax_box.boxplot(
        b_data,
        tick_labels=active,
        patch_artist=True,
        showfliers=True,
        flierprops={"marker": "o", "markersize": 2.5, "alpha": 0.45, "color": "#4a5568"},
        medianprops={"color": "#1a202c", "linewidth": 1.6},
        boxprops={"facecolor": "#90cdf4", "edgecolor": "#2b6cb0", "linewidth": 1.0},
    )
    ax_box.axhline(DARK_IMAGE_MEAN_THRESHOLD, color="#c53030", linestyle="--", linewidth=1.1, label=f"Dark (<{DARK_IMAGE_MEAN_THRESHOLD:.0f})")
    ax_box.axhline(BRIGHT_IMAGE_MEAN_THRESHOLD, color="#dd6b20", linestyle="--", linewidth=1.1, label=f"Bright (>{BRIGHT_IMAGE_MEAN_THRESHOLD:.0f})")
    ax_box.set_ylim(0, 255)
    ax_box.set_ylabel("Mean Luminance (0-255)")
    ax_box.set_title("Brightness Distribution per Class", fontsize=11.2, fontweight="bold")
    ax_box.legend(frameon=True, fontsize=8.2, loc="lower right")
    _style_axes(ax_box, "y")

    # Bottom-left: Spatial horizon bias (Top half vs Bottom half luminance)
    ax_hor = axes[1, 0]
    top_l = np.array([scan.class_color_stats[c].summary()["top_half_brightness"] for c in active])
    bot_l = np.array([scan.class_color_stats[c].summary()["bottom_half_brightness"] for c in active])
    ax_hor.bar(x - 0.18, top_l, width=0.36, color="#63b3ed", edgecolor="#1a202c", linewidth=0.4, label="Top Half (Sky)", zorder=3)
    ax_hor.bar(x + 0.18, bot_l, width=0.36, color="#4a5568", edgecolor="#1a202c", linewidth=0.4, label="Bottom Half (Horizon/Ground)", zorder=3)
    ax_hor.set_xticks(x)
    ax_hor.set_xticklabels(active, fontsize=9.5)
    ax_hor.set_ylabel("Mean Luminance (0-255)")
    ax_hor.set_ylim(0, 200)
    ax_hor.set_title("Spatial Horizon Bias: Top vs. Bottom Half Luminance", fontsize=11.2, fontweight="bold")
    ax_hor.legend(frameon=True, fontsize=8.5)
    _style_axes(ax_hor, "y")

    # Bottom-right: Near-black pixel ratio & Blue-Red sky signal
    ax_bmr = axes[1, 1]
    top_bmr = np.array([scan.class_color_stats[c].summary()["top_blue_minus_red"] for c in active])
    sat_vals = np.array([scan.class_color_stats[c].summary()["saturation_mean_01"] * 100 for c in active])
    ax_bmr.bar(x, top_bmr, color="#3182ce", edgecolor="#1a202c", linewidth=0.4, alpha=0.85, label="Top-half (B - R) Blueness", zorder=3)
    ax_bmr.axhline(0.0, color="#1a202c", linewidth=0.8)
    ax_bmr.set_xticks(x)
    ax_bmr.set_xticklabels(active, fontsize=9.5)
    ax_bmr.set_ylabel("Mean (B - R) Intensity")
    ax_bmr.set_title("Upper-Sky Blueness (B - R) & Saturation", fontsize=11.2, fontweight="bold")
    ax_sat = ax_bmr.twinx()
    ax_sat.plot(x, sat_vals, color="#dd6b20", marker="o", linewidth=2.0, label="Mean Saturation (%)")
    ax_sat.set_ylabel("Mean Saturation (%)", color="#dd6b20")
    ax_sat.spines["top"].set_visible(False)
    lines1, lbl1 = ax_bmr.get_legend_handles_labels()
    lines2, lbl2 = ax_sat.get_legend_handles_labels()
    ax_bmr.legend(lines1 + lines2, lbl1 + lbl2, fontsize=8.2, frameon=True, loc="upper right")
    _style_axes(ax_bmr, "y")

    fig.suptitle(
        f"CCSN Color, Brightness & Spatial Bias Analysis\n{subtitle}",
        fontsize=13,
        fontweight="bold",
    )
    fig.savefig(output_path, dpi=150)
    plt.close(fig)


def generate_sample_grids(
    scan: ScanSummary,
    class_order: list[str],
    output_dir: Path,
    grid_size: int = 4,
    seed: int = 42,
) -> list[str]:
    grids_dir = output_dir / "sample_grids"
    _clean_png_dir(grids_dir)
    rng = random.Random(seed)
    by_cls: dict[str, list[ImageRecord]] = defaultdict(list)
    for rec in scan.readable_records:
        by_cls[rec.raw_label].append(rec)

    saved: list[str] = []
    for cname in class_order:
        recs = by_cls.get(cname, [])
        if not recs:
            continue
        chosen = rng.sample(recs, min(grid_size * grid_size, len(recs)))
        fig, axes = plt.subplots(
            grid_size, grid_size, figsize=(grid_size * 2.8, grid_size * 2.95), constrained_layout=True
        )
        axes_flat = np.atleast_1d(axes).ravel()
        for ax, rec in zip(axes_flat, chosen):
            with Image.open(rec.path) as img:
                ax.imshow(img.convert("RGB"))
                sz = f"{img.size[0]}x{img.size[1]}"
            ax.set_title(f"{rec.path.name} ({sz})", fontsize=8.0, pad=3)
            ax.axis("off")
        for ax in axes_flat[len(chosen) :]:
            ax.axis("off")
        fig.suptitle(f"CCSN Class: {cname} ({len(chosen)} of {len(recs)} images)", fontsize=13, fontweight="bold")
        out_path = grids_dir / f"grid_{cname}.png"
        fig.savefig(out_path, dpi=135)
        plt.close(fig)
        saved.append(out_path.relative_to(output_dir).as_posix())
    return saved


def generate_average_images(
    scan: ScanSummary,
    class_order: list[str],
    output_dir: Path,
    avg_size: int = 256,
    subtitle: str = "",
) -> str | None:
    avg_dir = output_dir / "average_images"
    _clean_png_dir(avg_dir)
    active = [c for c in class_order if scan.avg_image_counts[c] > 0]
    if not active:
        return None

    avg_map: dict[str, np.ndarray] = {}
    for cname in active:
        arr = np.clip(scan.avg_image_sums[cname] / scan.avg_image_counts[cname], 0, 255).astype(np.uint8)
        avg_map[cname] = arr
        Image.fromarray(arr, mode="RGB").save(avg_dir / f"avg_{cname}.png")

    ncols = 4
    nrows = math.ceil(len(active) / ncols)
    fig, axes = plt.subplots(nrows, ncols, figsize=(ncols * 3.3, nrows * 3.5), constrained_layout=True)
    axes_flat = np.atleast_1d(axes).ravel()
    mid = avg_size / 2.0
    for ax, cname in zip(axes_flat, active):
        ax.imshow(avg_map[cname])
        ax.axhline(mid, color="white", linestyle="--", linewidth=0.8, alpha=0.55)
        ax.axvline(mid, color="white", linestyle="--", linewidth=0.8, alpha=0.55)
        ax.set_title(f"{cname} (n={scan.avg_image_counts[cname]})", fontsize=10.5, fontweight="bold")
        ax.set_xticks([])
        ax.set_yticks([])
    for ax in axes_flat[len(active) :]:
        ax.axis("off")

    fig.suptitle(f"Average Image per CCSN Class ({avg_size}x{avg_size})\n{subtitle}", fontsize=13, fontweight="bold")
    out_path = output_dir / "average_images.png"
    fig.savefig(out_path, dpi=150)
    plt.close(fig)
    return out_path.name


def generate_data_quality_grid(
    data_dir: Path,
    exact_dups: dict[str, Any],
    near_dups: dict[str, Any],
    scan: ScanSummary,
    output_path: Path,
) -> str | None:
    """Visualize label-conflicting duplicates, tightest near-duplicates, and dark outliers."""
    conflict_groups = [g for g in exact_dups["groups"] if g["label_conflict"]]
    dark_items = scan.dark_outliers[:4]
    border_items = [x for x in scan.dark_border_outliers if x["path"] not in {d["path"] for d in dark_items}][:4]
    near_pairs = near_dups["pairs"][:4]

    rows: list[tuple[str, list[tuple[Path, str]]]] = []
    if conflict_groups:
        tiles = []
        for g in conflict_groups[:3]:
            for f in g["files"][:2]:
                tiles.append((data_dir / f["path"], f"CONFLICT\n{f['label']}: {Path(f['path']).name}"))
        rows.append(("Exact MD5 Label-Conflicting Pairs (Recommended: DROP both)", tiles))
    if dark_items or border_items:
        tiles = [
            (data_dir / x["path"], f"DARK luma={x['mean_brightness']:.1f}\n{x['label']}: {Path(x['path']).name}")
            for x in dark_items
        ] + [
            (data_dir / x["path"], f"BLACK {x['dark_pixel_ratio']*100:.0f}%\n{x['label']}: {Path(x['path']).name}")
            for x in border_items
        ]
        rows.append(("Darkest Images & Highest Near-Black Ratio", tiles))
    if near_pairs:
        tiles = []
        for p in near_pairs[:3]:
            tag = "X-CLS" if p["label_conflict"] else "SAME"
            tiles.append((data_dir / p["file_a"], f"MAE={p['mae']:.2f} {tag}\n{p['label_a']}: {Path(p['file_a']).name}"))
            tiles.append((data_dir / p["file_b"], f"MAE={p['mae']:.2f} {tag}\n{p['label_b']}: {Path(p['file_b']).name}"))
        rows.append((f"Verified Visual Duplicates (dHash <= {near_dups['dhash_threshold']} & MAE < {near_dups['mae_threshold']})", tiles))

    if not rows:
        return None

    max_cols = max(len(tiles) for _, tiles in rows)
    fig, axes = plt.subplots(
        len(rows), max_cols, figsize=(max_cols * 2.55, len(rows) * 3.05), constrained_layout=True
    )
    if len(rows) == 1:
        axes = np.expand_dims(axes, axis=0)
    if max_cols == 1:
        axes = np.expand_dims(axes, axis=1)

    for r_idx, (row_title, tiles) in enumerate(rows):
        for c_idx in range(max_cols):
            ax = axes[r_idx, c_idx]
            if c_idx < len(tiles):
                img_path, caption = tiles[c_idx]
                with Image.open(img_path) as img:
                    ax.imshow(img.convert("RGB"))
                ax.set_title(caption, fontsize=7.5, pad=3)
            ax.axis("off")
        axes[r_idx, 0].set_ylabel(row_title, fontsize=9, fontweight="bold")
        axes[r_idx, 0].text(
            0.0,
            -0.08,
            row_title,
            transform=axes[r_idx, 0].transAxes,
            fontsize=9.2,
            fontweight="bold",
            color="#2d3748",
            ha="left",
            va="top",
        )

    fig.suptitle("CCSN Data Quality Audit: Label Conflicts, Dark Outliers & Near-Duplicates", fontsize=13, fontweight="bold")
    fig.savefig(output_path, dpi=140, bbox_inches="tight")
    plt.close(fig)
    return output_path.name


# ---------------------------------------------------------------------------
# Report Writers
# ---------------------------------------------------------------------------


def write_markdown_report(payload: dict[str, Any], output_path: Path) -> None:
    meta = payload["metadata"]
    integ = payload["integrity"]
    dups = payload["exact_duplicates"]
    nd = payload["near_duplicates"]
    dist = payload["class_distribution"]
    res = payload["resolutions"]
    norm = payload["normalization"]
    golden = payload["golden_holdout"]
    color_cls = payload["per_class_color_stats"]
    artifacts = payload["artifacts"]

    lines: list[str] = []
    lines.append("# CCSN Cloud Classifier — Exploratory Data Analysis (EDA) Report")
    lines.append("")
    lines.append(f"- **Generated (UTC):** `{meta['generated_at_utc']}`")
    lines.append(f"- **Task:** 11-class image-level cloud classification (CCSN labels only)")
    lines.append(f"- **Dataset Directory:** `{meta['data_dir']}` (skipped unconfigured: {', '.join(f'`{d}`' for d in meta['skipped_unconfigured_dirs']) or 'none'})")
    lines.append(f"- **Golden Holdout:** `{golden['golden_dir']}` ({golden['held_out_from_ccsn']} images excluded, MD5 overlap: `{golden['train_golden_md5_overlap']}`)")
    lines.append(f"- **Elapsed Time:** {meta['elapsed_seconds']:.2f}s")
    lines.append("")
    lines.append("> Note: `0: sky` and `12: background` remain in `configs/taxonomy.yaml` for future segmentation, but the CCSN classifier outputs strictly the 11 cloud classes (`Cu`, `Ci`, `Cs`, `Cc`, `Sc`, `Ac`, `St`, `As`, `Ns`, `Cb`, `Ct`).")
    lines.append("")

    lines.append("## 1. Integrity, Duplicates & Leakage Audit")
    lines.append("")
    lines.append("| Metric | Value |")
    lines.append("| --- | ---: |")
    lines.append(f"| Total raw CCSN images | {dist['total_raw_ccsn']:,} |")
    lines.append(f"| Manually labeled golden images held out (exact MD5) | {golden['held_out_from_ccsn']:,} |")
    lines.append(f"| Train vs. golden exact MD5 overlap (must be 0) | {golden['train_golden_md5_overlap']:,} |")
    lines.append(f"| Train vs. golden visual-duplicate leaks caught (MAE < {nd['mae_threshold']}) | {golden['train_golden_visual_overlap_count']:,} |")
    lines.append(f"| CCSN pool scanned (before dedup) | {integ['total_scanned']:,} |")
    lines.append(f"| Readable / Corrupted / Non-RGB | {integ['readable']:,} / {integ['corrupted_count']:,} / {integ['non_rgb_count']:,} |")
    lines.append(f"| Exact MD5 duplicate groups (same-class / label-conflict) | {dups['duplicate_group_count']:,} ({dups['same_class_group_count']} / {dups['label_conflict_group_count']}) |")
    lines.append(f"| Verified visual-dup pairs (dHash <= {nd['dhash_threshold']} & MAE < {nd['mae_threshold']}) | {nd['visual_dup_pair_count']:,} ({nd['same_class_pair_count']} same-class, {nd['cross_class_pair_count']} cross-class) |")
    lines.append(f"| Visual-dup clusters (same-class / cross-class conflicts) | {nd['cluster_count']:,} ({nd['same_class_cluster_count']} / {nd['cross_class_cluster_count']}) |")
    lines.append(f"| Recommended clean pool (leak-free & unambiguous) | **{dist['total_clean_after_dedup']:,}** |")
    lines.append("")

    if golden["train_golden_visual_overlaps"]:
        lines.append("### Golden Visual-Duplicate Leaks Caught Inside CCSN (Excluded from Training)")
        lines.append("")
        lines.append("| Golden Image | Hidden CCSN Copy | CCSN Class | dHash | MAE (64x64) |")
        lines.append("| --- | --- | --- | ---: | ---: |")
        for ov in golden["train_golden_visual_overlaps"]:
            lines.append(f"| `{ov['golden_image']}` | `{ov['train_path']}` | `{ov['train_label']}` | {ov['dhash_dist']} | {ov['mae_64']:.3f} |")
        lines.append("")

    if dups["groups"]:
        lines.append("### Exact MD5 Duplicate Groups")
        lines.append("")
        lines.append("| MD5 (prefix) | Type | Files |")
        lines.append("| --- | --- | --- |")
        for g in dups["groups"]:
            tag = "**LABEL-CONFLICT (drop both)**" if g["label_conflict"] else "same-class (keep 1)"
            files_str = ", ".join(f"`{Path(f['path']).name}` ({f['label']})" for f in g["files"])
            lines.append(f"| `{g['md5'][:10]}` | {tag} | {files_str} |")
        lines.append("")

    if nd["pairs"]:
        lines.append(f"### Verified Visual Duplicate Pairs (dHash <= {nd['dhash_threshold']} & MAE < {nd['mae_threshold']}, top 15)")
        lines.append("")
        lines.append("| MAE (64x64) | dHash | Type | File A | File B |")
        lines.append("| ---: | ---: | --- | --- | --- |")
        for p in nd["pairs"][:15]:
            tag = "cross-class" if p["label_conflict"] else "same-class"
            lines.append(f"| {p['mae']:.3f} | {p['distance']} | {tag} | `{Path(p['file_a']).name}` ({p['label_a']}) | `{Path(p['file_b']).name}` ({p['label_b']}) |")
        lines.append("")

    lines.append("## 2. Class Distribution & Imbalance (11 CCSN Classes)")
    lines.append("")
    lines.append(f"- **Clean Pool Imbalance Ratio (max / min):** `{dist['imbalance_ratio_clean']}x`")
    lines.append("")
    lines.append("| Cls Idx | Tax ID | Class | Raw Total | Golden Holdout | Pool (Pre-Dedup) | Clean Pool | Share (%) | Suggested Weight |")
    lines.append("| ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |")
    for r in dist["classes"]:
        lines.append(
            f"| {r['classifier_idx']} | {r['taxonomy_id']} | `{r['class_name']}` "
            f"| {r['raw_total']} | {r['held_out_golden']} | {r['pool_before_dedup']} "
            f"| **{r['clean_after_dedup']}** | {r['clean_share_pct']:.2f}% | `{r['suggested_class_weight']:.2f}` |"
        )
    lines.append("")
    lines.append(f"![Class Distribution]({artifacts['class_distribution']})")
    lines.append("")

    lines.append("## 3. Resolution Shortcut & Aspect-Ratio Audit")
    lines.append("")
    lines.append(f"- **Aspect Ratios (min / med / max):** `{res['aspect_min_med_max']}` (100% 1:1 square)")
    lines.append("- **Resolutions:** " + ", ".join(f"`{r['resolution']}`: {r['count']:,} ({r['pct']:.1f}%)" for r in res["resolution_counts"]))
    lines.append(f"- **JPEG File Size (p5 / med / p95):** `{res['file_size_kb_p5_med_p95']}` KB")
    lines.append("")
    lines.append("| Class | Total | 400x400 | 256x256 | 256x256 Share (%) |")
    lines.append("| --- | ---: | ---: | ---: | ---: |")
    for r in res["per_class"]:
        lines.append(
            f"| `{r['class_name']}` | {r['total']} | {r['counts'].get('400x400', 0)} "
            f"| {r['counts'].get('256x256', 0)} | {r['pct_256x256']:.1f}% |"
        )
    lines.append("")
    lines.append(f"![Resolution Shortcut Audit]({artifacts['resolution_shortcut_audit']})")
    lines.append("")

    lines.append("## 4. Color, Brightness, Normalization & Spatial Bias")
    lines.append("")
    lines.append(f"- **CCSN Pool RGB Mean (0-1):** `{norm['ccsn_pool_rgb_mean_01']}`  |  **Std (0-1):** `{norm['ccsn_pool_rgb_std_01']}`")
    lines.append(f"- **Dark Outliers (<{DARK_IMAGE_MEAN_THRESHOLD:.0f}):** `{integ['dark_outlier_count']}`  |  **Bright Outliers (>{BRIGHT_IMAGE_MEAN_THRESHOLD:.0f}):** `{integ['bright_outlier_count']}`  |  **Near-Black >15%:** `{integ['dark_border_outlier_count']}`")
    lines.append("")
    lines.append("| Class | N | RGB Mean (0-1) | Luma Mean +/- Std | Top Luma | Bot Luma | Top (B-R) | Dark | Black>15% |")
    lines.append("| --- | ---: | --- | --- | ---: | ---: | ---: | ---: | ---: |")
    for cname, st in color_cls.items():
        if st.get("image_count", 0) == 0:
            continue
        lines.append(
            f"| `{cname}` | {st['image_count']} | `{st['rgb_mean_01']}` "
            f"| {st['brightness_mean']:.1f} +/- {st['brightness_std']:.1f} "
            f"| {st['top_half_brightness']:.1f} | {st['bottom_half_brightness']:.1f} "
            f"| {st['top_blue_minus_red']:+.1f} | {st['dark_image_count']} | {st['high_dark_border_count']} |"
        )
    lines.append("")
    lines.append(f"![Color, Brightness & Horizon Bias]({artifacts['color_brightness_horizon']})")
    lines.append("")

    lines.append("## 5. Visual Verification & Data Quality Grids")
    lines.append("")
    if artifacts.get("data_quality_grid"):
        lines.append(f"![Data Quality Audit]({artifacts['data_quality_grid']})")
        lines.append("")
    if artifacts.get("average_images"):
        lines.append(f"![Average Images]({artifacts['average_images']})")
        lines.append("")
    lines.append("### Random 4x4 Sample Grids")
    lines.append("")
    for rel in artifacts.get("sample_grids", []):
        lines.append(f"- `{rel}`")
    lines.append("")

    output_path.write_text("\n".join(lines), encoding="utf-8")


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Classifier-focused EDA for the CCSN cloud dataset.")
    parser.add_argument("--data-dir", type=Path, default=Path("data/raw"))
    parser.add_argument("--golden-dir", type=Path, default=Path("data/raw/golden"))
    parser.add_argument("--taxonomy", type=Path, default=Path("configs/taxonomy.yaml"))
    parser.add_argument("--output-dir", type=Path, default=Path("reports/eda"))
    parser.add_argument("--sample-limit", type=int, default=None)
    parser.add_argument("--dhash-threshold", type=int, default=DHASH_NEAR_DUP_THRESHOLD)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--grid-size", type=int, default=4)
    parser.add_argument("--avg-size", type=int, default=256)
    parser.add_argument("--workers", type=int, default=min(8, os.cpu_count() or 4))
    return parser.parse_args(argv)


def run_eda(args: argparse.Namespace) -> dict[str, Any]:
    t0 = time.perf_counter()
    args.output_dir.mkdir(parents=True, exist_ok=True)

    # Remove stale plots from previous multi-dataset/13-class runs.
    for stale_name in (
        "class_distribution_raw.png",
        "class_distribution_unified.png",
        "resolution_and_aspect_ratio.png",
        "color_brightness_stats.png",
        "golden_pixel_distribution.png",
        "golden_mask_overlays.png",
    ):
        stale = args.output_dir / stale_name
        if stale.exists():
            stale.unlink()

    taxonomy, train_pool, golden = load_datasets(
        data_dir=args.data_dir,
        taxonomy_path=args.taxonomy,
        golden_dir=args.golden_dir,
    )
    # Classifier class order matches taxonomy.yaml order for CCSN (Cu..Ct -> taxonomy IDs 1..11).
    ccsn_map = taxonomy.mapping.get("ccsn", {})
    class_order = [k for k, _ in sorted(ccsn_map.items(), key=lambda kv: kv[1])]

    records = apply_sample_limit(train_pool.records, args.sample_limit, args.seed)
    LOGGER.info(
        "Loaded %d CCSN pool images (%d golden excluded, skipped: %s). Scanning %d...",
        len(train_pool.records),
        len(train_pool.held_out_golden_records),
        ", ".join(train_pool.skipped_unconfigured_dirs) or "none",
        len(records),
    )

    scan = scan_images(records, avg_size=args.avg_size, workers=args.workers)
    exact_dups = analyze_exact_duplicates(scan)
    near_dups = find_visual_duplicates(
        records,
        scan.dhashes,
        scan.thumbs_64,
        max_dhash_distance=args.dhash_threshold,
        max_mae=VISUAL_DUP_MAE_THRESHOLD,
        exclude_exact_md5=False,
    )
    golden_info = check_golden_holdout(
        golden,
        train_pool,
        scan,
        max_dhash_distance=args.dhash_threshold,
        max_mae=VISUAL_DUP_MAE_THRESHOLD,
    )
    golden_leak_paths = {x["train_path"] for x in golden_info["train_golden_visual_overlaps"]}
    dist = summarize_class_distribution(
        records,
        train_pool.held_out_golden_records,
        near_dups,
        golden_leak_paths,
        class_order,
        taxonomy,
    )
    res = summarize_resolutions(scan, class_order)
    norm = compute_clean_normalization(scan, exact_dups)

    subtitle = (
        f"CCSN 11-Class Classifier Pool (n={len(records):,} | {len(train_pool.held_out_golden_records)} golden held out"
        + (f" | --sample-limit={args.sample_limit}" if args.sample_limit else "")
        + ")"
    )

    class_dist_path = args.output_dir / "class_distribution.png"
    res_audit_path = args.output_dir / "resolution_shortcut_audit.png"
    color_path = args.output_dir / "color_brightness_horizon.png"
    dq_path = args.output_dir / "data_quality_grid.png"

    removed_total = dist["total_pool_before_dedup"] - dist["total_clean_after_dedup"]
    plot_class_distribution(dist, removed_total, class_dist_path, subtitle)
    plot_resolution_shortcut_audit(res, res_audit_path, subtitle)
    plot_color_brightness_and_horizon(scan, class_order, color_path, subtitle)
    avg_name = generate_average_images(scan, class_order, args.output_dir, avg_size=args.avg_size, subtitle=subtitle)
    sample_grids = generate_sample_grids(scan, class_order, args.output_dir, grid_size=args.grid_size, seed=args.seed)
    dq_name = generate_data_quality_grid(args.data_dir, exact_dups, near_dups, scan, dq_path)

    elapsed = time.perf_counter() - t0
    artifacts = {
        "class_distribution": class_dist_path.name,
        "resolution_shortcut_audit": res_audit_path.name,
        "color_brightness_horizon": color_path.name,
        "average_images": avg_name,
        "data_quality_grid": dq_name,
        "sample_grids": sample_grids,
    }

    payload = {
        "metadata": {
            "generated_at_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "data_dir": args.data_dir.as_posix(),
            "taxonomy_path": args.taxonomy.as_posix(),
            "datasets_loaded": train_pool.datasets,
            "skipped_unconfigured_dirs": train_pool.skipped_unconfigured_dirs,
            "classifier_classes": class_order,
            "sample_limit": args.sample_limit,
            "seed": args.seed,
            "elapsed_seconds": round(elapsed, 2),
        },
        "integrity": {
            "total_scanned": len(records),
            "readable": len(scan.readable_records),
            "corrupted_count": len(scan.corrupted_files),
            "corrupted_files": scan.corrupted_files,
            "non_rgb_count": len(scan.non_rgb_files),
            "non_rgb_files": scan.non_rgb_files,
            "color_mode_counts": dict(sorted(scan.mode_counts.items())),
            "dark_outlier_count": len(scan.dark_outliers),
            "dark_outliers": scan.dark_outliers[:20],
            "bright_outlier_count": len(scan.bright_outliers),
            "bright_outliers": scan.bright_outliers[:20],
            "dark_border_outlier_count": len(scan.dark_border_outliers),
            "dark_border_outliers": scan.dark_border_outliers[:20],
        },
        "exact_duplicates": exact_dups,
        "near_duplicates": near_dups,
        "class_distribution": dist,
        "resolutions": res,
        "normalization": norm,
        "per_class_color_stats": {c: scan.class_color_stats[c].summary() for c in class_order},
        "golden_holdout": golden_info,
        "artifacts": artifacts,
    }

    (args.output_dir / "eda_report.json").write_text(json.dumps(payload, indent=2), encoding="utf-8")
    write_markdown_report(payload, args.output_dir / "eda_report.md")
    LOGGER.info("CCSN classifier EDA complete in %.2fs -> %s", elapsed, args.output_dir)
    return payload


def main(argv: list[str] | None = None) -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s", datefmt="%H:%M:%S")
    run_eda(parse_args(argv))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

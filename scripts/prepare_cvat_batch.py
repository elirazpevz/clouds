#!/usr/bin/env python3
"""Stage a stratified batch of clean CCSN images with sky/cloud pre-annotations for CVAT.

Workflow:
  1. Loads the clean, deduplicated 2,228-image CCSN pool from `reports/classifier/split_manifest.json`
     (re-verifying zero MD5 overlap with `data/raw/golden`).
  2. Selects an unseen stratified batch (default: 10 per class = 110 images) not yet included in
     `data/cvat_staging/batches_manifest.json`.
  3. Runs `models/sky_cloud_seg/best_model.pt` (with H-Flip TTA by default) to predict pixel-level
     `P(cloud)` maps.
  4. Thresholds to a binary cloud mask, encodes it as CVAT 1.1 pixel-level RLE `<mask>` labeled with
     each image's true CCSN cloud class (`1: Cu` .. `11: Ct`), leaving `0: sky` implicit.
  5. Verifies RLE round-trip and full XML reload via `load_golden_dataset`.
  6. Writes `images/`, `probs/`, `annotations.xml`, `preview_grid.png`, and `batch_metadata.json`,
     and updates `batches_manifest.json`.
"""

from __future__ import annotations

import argparse
import json
import logging
import math
import shutil
import sys
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import torch
from PIL import Image
from scipy import ndimage

from scripts.predict_sky_cloud import load_sky_cloud_model, predict_cloud_prob
from src.data import (
    DEFAULT_BATCHES_MANIFEST_NAME,
    DEFAULT_CLASS_COLORS,
    decode_cvat_rle,
    encode_cvat_rle,
    load_batches_manifest,
    load_clean_ccsn_pool,
    load_golden_dataset,
    load_taxonomy,
    save_batches_manifest,
    select_stratified_batch,
    write_cvat_annotations_xml,
)

LOGGER = logging.getLogger("prepare_cvat_batch")


def _hex_to_rgb(hex_color: str) -> np.ndarray:
    h = hex_color.lstrip("#")
    return np.array([int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)], dtype=np.float32)


def _filter_small_components(mask: np.ndarray, min_px: int) -> np.ndarray:
    if min_px <= 0 or not np.any(mask):
        return mask
    labeled, num_features = ndimage.label(mask)
    if num_features == 0:
        return mask
    sizes = np.bincount(labeled.ravel())
    keep = sizes >= min_px
    keep[0] = False
    return keep[labeled]


def _render_preview_grid(
    preview_items: list[dict[str, Any]],
    output_path: Path,
    batch_name: str,
    threshold: float,
) -> None:
    """Render a visual QA sheet: up to 2 samples per class (Orig | Class Mask | P(cloud))."""
    by_class: dict[int, list[dict[str, Any]]] = defaultdict(list)
    for it in preview_items:
        by_class[int(it["unified_id"])].append(it)

    chosen: list[dict[str, Any]] = []
    for cid in sorted(by_class.keys()):
        chosen.extend(by_class[cid][:2])

    if not chosen:
        return

    ncols = 2
    nrows = math.ceil(len(chosen) / ncols)
    fig, axes = plt.subplots(
        nrows, ncols, figsize=(ncols * 7.2, nrows * 2.55), constrained_layout=True
    )
    axes_flat = np.atleast_1d(axes).ravel()
    cmap = plt.get_cmap("coolwarm")

    for ax, it in zip(axes_flat, chosen):
        rgb = it["rgb"]
        prob = it["prob"]
        mask = it["mask"]
        color = _hex_to_rgb(DEFAULT_CLASS_COLORS.get(int(it["unified_id"]), "#ffa500"))

        overlay = rgb.astype(np.float32).copy()
        if np.any(mask):
            overlay[mask] = 0.45 * overlay[mask] + 0.55 * color
        overlay_u8 = np.clip(overlay, 0, 255).astype(np.uint8)

        heat = (cmap(prob)[:, :, :3] * 255.0).astype(np.uint8)
        div = np.full((rgb.shape[0], 4, 3), 255, dtype=np.uint8)
        panel = np.concatenate([rgb, div, overlay_u8, div, heat], axis=1)

        ax.imshow(panel)
        cover_pct = float(mask.mean()) * 100.0
        ax.set_title(
            f"{it['filename']} | {it['cvat_label']} ({it['source_split']}) | cloud={cover_pct:.1f}%  (Orig | Mask | P)",
            fontsize=8.3,
            fontweight="bold",
            pad=3,
        )
        ax.axis("off")

    for ax in axes_flat[len(chosen) :]:
        ax.axis("off")

    fig.suptitle(
        f"CVAT Pre-Annotation Preview — {batch_name} (thr={threshold:.2f}, implicit sky)",
        fontsize=12.5,
        fontweight="bold",
    )
    output_path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(output_path, dpi=140, bbox_inches="tight")
    plt.close(fig)


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(
        description="Run sky/cloud segmentation on a clean CCSN batch and stage CVAT RLE pre-annotations."
    )
    p.add_argument("--batch-name", type=str, default="batch_001")
    p.add_argument("--per-class", type=int, default=10, help="Images per class (0 for all remaining).")
    p.add_argument("--all-remaining", action="store_true", help="Select all remaining unseen CCSN images.")
    p.add_argument("--checkpoint", type=Path, default=Path("models/sky_cloud_seg/best_model.pt"))
    p.add_argument("--split-manifest", type=Path, default=Path("reports/classifier/split_manifest.json"))
    p.add_argument("--data-dir", type=Path, default=Path("data/raw"))
    p.add_argument("--golden-dir", type=Path, default=Path("data/raw/golden"))
    p.add_argument("--taxonomy", type=Path, default=Path("configs/taxonomy.yaml"))
    p.add_argument("--staging-dir", type=Path, default=Path("data/cvat_staging"))
    p.add_argument("--threshold", type=float, default=0.50)
    p.add_argument("--min-component-px", type=int, default=0)
    p.add_argument("--tta", action=argparse.BooleanOptionalAction, default=True)
    p.add_argument("--seed", type=int, default=42)
    p.add_argument("--overwrite", action="store_true")
    return p.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s", datefmt="%H:%M:%S")
    args = parse_args(argv)

    taxonomy = load_taxonomy(args.taxonomy)
    pool = load_clean_ccsn_pool(args.split_manifest, args.data_dir, args.golden_dir, taxonomy)
    LOGGER.info("Loaded clean CCSN pool: %d images (verified 0 overlap with golden).", len(pool))

    manifest_path = args.staging_dir / DEFAULT_BATCHES_MANIFEST_NAME
    manifest = load_batches_manifest(manifest_path)
    existing_batches: dict[str, Any] = manifest.setdefault("batches", {})

    if args.batch_name in existing_batches and not args.overwrite:
        raise FileExistsError(
            f"Batch '{args.batch_name}' already exists in {manifest_path}. "
            "Pass --overwrite to regenerate it, or choose a new --batch-name."
        )

    batch_dir = args.staging_dir / args.batch_name
    if batch_dir.exists():
        if not args.overwrite:
            raise FileExistsError(
                f"Staging directory {batch_dir} already exists. Pass --overwrite to replace it."
            )
        shutil.rmtree(batch_dir)

    used_md5s: set[str] = set()
    for bname, binfo in existing_batches.items():
        if bname == args.batch_name and args.overwrite:
            continue
        used_md5s.update(str(m) for m in binfo.get("md5s", []))

    per_class = None if (args.all_remaining or args.per_class <= 0) else int(args.per_class)
    selected = select_stratified_batch(
        pool=pool,
        already_used_md5s=used_md5s,
        per_class=per_class,
        seed=args.seed,
    )
    if not selected:
        LOGGER.warning("No unused images remain in the clean CCSN pool!")
        return 0

    # Ensure unique filenames within this batch
    filenames = [rec["filename"] for rec in selected]
    if len(filenames) != len(set(filenames)):
        dups = [k for k, v in Counter(filenames).items() if v > 1]
        raise ValueError(f"Duplicate filenames detected within batch: {dups[:10]}")

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    LOGGER.info(
        "Running %s on %d images using device=%s (tta=%s, threshold=%.2f, min_comp=%d)...",
        args.checkpoint.as_posix(),
        len(selected),
        device,
        args.tta,
        args.threshold,
        args.min_component_px,
    )
    model, ckpt = load_sky_cloud_model(args.checkpoint, device)

    images_dir = batch_dir / "images"
    probs_dir = batch_dir / "probs"
    images_dir.mkdir(parents=True, exist_ok=True)
    probs_dir.mkdir(parents=True, exist_ok=True)

    xml_items: list[dict[str, Any]] = []
    meta_items: list[dict[str, Any]] = []
    preview_items: list[dict[str, Any]] = []
    preview_class_counts: Counter[int] = Counter()
    expected_masks: dict[str, np.ndarray] = {}
    empty_mask_count = 0
    cloud_cover_values: list[float] = []
    per_class_covers: dict[str, list[float]] = defaultdict(list)
    per_class_counts: Counter[str] = Counter()
    per_split_counts: Counter[str] = Counter()

    for idx, rec in enumerate(selected):
        abs_path: Path = rec["abs_path"]
        rgb, prob = predict_cloud_prob(model, ckpt, abs_path, device, tta=args.tta)
        h, w = rgb.shape[:2]
        if (w, h) != (rec["width"], rec["height"]):
            LOGGER.warning(
                "Dimension mismatch for %s: manifest=(%d,%d) vs disk=(%d,%d); using disk size.",
                rec["filename"], rec["width"], rec["height"], w, h,
            )

        cloud_mask = prob >= args.threshold
        if args.min_component_px > 0:
            cloud_mask = _filter_small_components(cloud_mask, args.min_component_px)

        mask_rle = encode_cvat_rle(cloud_mask)
        if mask_rle is None:
            empty_mask_count += 1
        else:
            decoded_roi = decode_cvat_rle(mask_rle["rle"], mask_rle["width"], mask_rle["height"])
            t, l = mask_rle["top"], mask_rle["left"]
            mh, mw = mask_rle["height"], mask_rle["width"]
            expected_roi = cloud_mask[t : t + mh, l : l + mw]
            assert np.array_equal(decoded_roi, expected_roi), (
                f"RLE round-trip mismatch on {rec['filename']}"
            )

        # Store expected full 13-class decoded mask for XML reload verification
        expected_full = np.where(cloud_mask, int(rec["unified_id"]), 0).astype(np.uint8)
        expected_masks[rec["filename"]] = expected_full

        dst_img = images_dir / rec["filename"]
        shutil.copy2(abs_path, dst_img)

        prob_path = probs_dir / f"{Path(rec['filename']).stem}_cloud_prob.npy"
        np.save(prob_path, prob.astype(np.float16))

        cover = float(cloud_mask.mean())
        cloud_cover_values.append(cover)
        per_class_covers[rec["label"]].append(cover)
        per_class_counts[rec["label"]] += 1
        per_split_counts[rec["source_split"]] += 1

        xml_items.append(
            {
                "filename": rec["filename"],
                "width": w,
                "height": h,
                "cvat_label": rec["cvat_label"],
                "mask_rle": mask_rle,
            }
        )
        meta_items.append(
            {
                "frame_id": idx,
                "filename": rec["filename"],
                "source_rel_path": rec["path"],
                "label": rec["label"],
                "unified_id": int(rec["unified_id"]),
                "cvat_label": rec["cvat_label"],
                "source_split": rec["source_split"],
                "md5": rec["md5"],
                "width": w,
                "height": h,
                "has_mask": mask_rle is not None,
                "cloud_cover": round(cover, 4),
            }
        )

        cid = int(rec["unified_id"])
        if preview_class_counts[cid] < 2:
            preview_class_counts[cid] += 1
            preview_items.append(
                {
                    "filename": rec["filename"],
                    "unified_id": cid,
                    "cvat_label": rec["cvat_label"],
                    "source_split": rec["source_split"],
                    "rgb": rgb,
                    "prob": prob,
                    "mask": cloud_mask,
                }
            )

    task_name = f"ccsn_{args.batch_name}"
    xml_path = batch_dir / "annotations.xml"
    write_cvat_annotations_xml(xml_items, xml_path, taxonomy, task_name=task_name)

    # End-to-end XML verification using the project's canonical loader
    LOGGER.info("Verifying staged annotations.xml round-trip via load_golden_dataset...")
    reloaded = load_golden_dataset(golden_dir=batch_dir, taxonomy=taxonomy)
    if len(reloaded.samples) != len(selected):
        raise RuntimeError(
            f"XML reload count mismatch: expected {len(selected)}, got {len(reloaded.samples)}"
        )
    for sample in reloaded.samples:
        decoded = sample.decode_mask()
        exp = expected_masks[sample.image_name]
        if not np.array_equal(decoded, exp):
            raise RuntimeError(f"XML mask decode mismatch on {sample.image_name}")
    LOGGER.info("XML round-trip verified across all %d images (0 mismatches).", len(reloaded.samples))

    preview_path = batch_dir / "preview_grid.png"
    _render_preview_grid(preview_items, preview_path, args.batch_name, args.threshold)

    non_empty_mask_count = len(selected) - empty_mask_count
    created_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
    batch_meta: dict[str, Any] = {
        "batch_name": args.batch_name,
        "task_name_default": task_name,
        "created_at_utc": created_at,
        "seed": args.seed,
        "checkpoint": args.checkpoint.as_posix(),
        "threshold": args.threshold,
        "min_component_px": args.min_component_px,
        "tta": bool(args.tta),
        "image_count": len(selected),
        "non_empty_mask_count": non_empty_mask_count,
        "empty_mask_count": empty_mask_count,
        "mean_cloud_cover": round(float(np.mean(cloud_cover_values)), 4),
        "per_class_counts": dict(sorted(per_class_counts.items())),
        "per_class_mean_cloud_cover": {
            k: round(float(np.mean(v)), 4) for k, v in sorted(per_class_covers.items())
        },
        "per_split_counts": dict(sorted(per_split_counts.items())),
        "cvat": None,
        "items": meta_items,
    }
    meta_path = batch_dir / "batch_metadata.json"
    meta_path.write_text(json.dumps(batch_meta, indent=2), encoding="utf-8")

    existing_batches[args.batch_name] = {
        "created_at_utc": created_at,
        "image_count": len(selected),
        "non_empty_mask_count": non_empty_mask_count,
        "empty_mask_count": empty_mask_count,
        "per_class_counts": dict(sorted(per_class_counts.items())),
        "staging_dir": batch_dir.as_posix(),
        "md5s": [rec["md5"] for rec in selected],
        "cvat": None,
    }
    save_batches_manifest(manifest_path, manifest)

    remaining = len(pool) - sum(int(b["image_count"]) for b in existing_batches.values())
    LOGGER.info(
        "Staged %s: %d images (%d masks, %d empty), mean_cloud=%.1f%%, remaining clean pool=%d",
        batch_dir.as_posix(),
        len(selected),
        non_empty_mask_count,
        empty_mask_count,
        batch_meta["mean_cloud_cover"] * 100.0,
        remaining,
    )
    LOGGER.info("Preview grid saved to %s", preview_path.as_posix())
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

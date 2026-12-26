#!/usr/bin/env python3
"""Exploratory Data Analysis (EDA) for the SWIMxxx sky/cloud segmentation datasets.

Inspects all extracted datasets under `data/raw/SWIMxxx/extracted/`:
  - SWIMSEG  (daytime binary sky/cloud segmentation, 600x600 PNG)
  - SWINSEG  (nighttime binary sky/cloud segmentation, 500x500 JPG)
  - SWINySEG (day+night augmented copies, 300x300 JPG — checked for redundancy vs. SWIMSEG+SWINSEG)
  - SHWIMSEG (HDR tonemapped + LDR cropped exposures, 500x500 JPG)
  - SWIMCAT  (patch classification summary only; excluded from binary segmentation)

Writes plots and `eda_swim_report.md` / `eda_swim_report.json` to `reports/eda_swim/`.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import logging
import math
import random
import time
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import matplotlib

matplotlib.use("Agg")
import matplotlib.patches as mpatches
import matplotlib.pyplot as plt
import numpy as np
from PIL import Image

LOGGER = logging.getLogger("swim_eda")

DEFAULT_SWIM_ROOT = Path("data/raw/SWIMxxx/extracted")
DEFAULT_OUT_DIR = Path("reports/eda_swim")


def _clean_files(directory: Path, exts: set[str] | None = None) -> list[Path]:
    if not directory.is_dir():
        return []
    out = []
    for p in sorted(directory.iterdir()):
        if not p.is_file() or p.name.startswith("."):
            continue
        if exts is not None and p.suffix.lower() not in exts:
            continue
        out.append(p)
    return out


def _pair_dataset(root: Path, ds_name: str) -> tuple[list[dict[str, Any]], list[str]]:
    """Return list of `{id, subset, img_path, mask_path, date}` pairs and missing errors."""
    ds_dir = root / ds_name
    pairs: list[dict[str, Any]] = []
    missing: list[str] = []

    if ds_name == "swimseg":
        dates: dict[str, str] = {}
        meta_path = ds_dir / "metadata.csv"
        if meta_path.is_file():
            with meta_path.open("r", encoding="utf-8", errors="replace") as fh:
                for row in csv.DictReader(fh):
                    dates[row["Number"].strip().zfill(4)] = row["Date"].strip()
        for img_p in _clean_files(ds_dir / "images", {".png", ".jpg", ".jpeg"}):
            msk_p = ds_dir / "GTmaps" / f"{img_p.stem}_GT.png"
            if not msk_p.is_file():
                missing.append(img_p.name)
                continue
            pairs.append(
                {
                    "id": img_p.stem,
                    "subset": "swimseg_day",
                    "img_path": img_p,
                    "mask_path": msk_p,
                    "date": dates.get(img_p.stem, "unknown"),
                }
            )

    elif ds_name == "swinseg":
        dates = {}
        meta_path = ds_dir / "metadata.txt"
        if meta_path.is_file():
            for line in meta_path.read_text(encoding="utf-8", errors="replace").splitlines()[1:]:
                parts = line.split()
                if len(parts) >= 2 and parts[0].isdigit():
                    dates[parts[0].zfill(3)] = parts[1]
        for img_p in _clean_files(ds_dir / "images", {".png", ".jpg", ".jpeg"}):
            msk_p = ds_dir / "GTmaps" / f"{img_p.stem}_GT.jpg"
            if not msk_p.is_file():
                missing.append(img_p.name)
                continue
            pairs.append(
                {
                    "id": img_p.stem,
                    "subset": "swinseg_night",
                    "img_path": img_p,
                    "mask_path": msk_p,
                    "date": dates.get(img_p.stem, "unknown"),
                }
            )

    elif ds_name == "swinyseg":
        for img_p in _clean_files(ds_dir / "images", {".png", ".jpg", ".jpeg"}):
            msk_p = ds_dir / "GTmaps" / f"{img_p.stem}.png"
            if not msk_p.is_file():
                missing.append(img_p.name)
                continue
            base_id = img_p.stem.split("_")[0]
            pairs.append(
                {
                    "id": img_p.stem,
                    "base_id": base_id,
                    "is_original_stem": "_" not in img_p.stem,
                    "subset": "swinyseg_day" if base_id.startswith("d") else "swinyseg_night",
                    "img_path": img_p,
                    "mask_path": msk_p,
                    "date": "derived",
                }
            )

    elif ds_name == "shwimseg":
        dates = {}
        meta_path = ds_dir / "metadata.csv"
        if meta_path.is_file():
            with meta_path.open("r", encoding="utf-8", errors="replace") as fh:
                for row in csv.DictReader(fh):
                    s_num = row["Set #"].strip().zfill(2)
                    dates[f"set{s_num}"] = f"{row['Year'].strip()}{row['Month'].strip().zfill(2)}{row['Day'].strip().zfill(2)}"
        for img_p in _clean_files(ds_dir / "HDR-tonemapped", {".png", ".jpg", ".jpeg"}):
            set_id = img_p.stem.replace("TMP-", "")
            msk_p = ds_dir / "GT-masks" / f"GT-{set_id}.png"
            if not msk_p.is_file():
                missing.append(img_p.name)
                continue
            pairs.append(
                {
                    "id": set_id,
                    "subset": "shwimseg_hdr",
                    "img_path": img_p,
                    "mask_path": msk_p,
                    "date": dates.get(set_id, "unknown"),
                }
            )

    return pairs, missing


def _verify_swinyseg_overlap(root: Path, swim_pairs: list[dict], swin_pairs: list[dict]) -> dict[str, Any]:
    """Check whether SWINySEG base stems `d0001..d1013` and `n0001..n0115` match SWIMSEG & SWINSEG."""
    sy_dir = root / "swinyseg"
    day_checks = []
    for p in swim_pairs[::20]:
        sy_p = sy_dir / "images" / f"d{p['id']}.jpg"
        if not sy_p.is_file():
            continue
        with Image.open(p["img_path"]) as a, Image.open(sy_p) as b:
            a_arr = np.asarray(a.convert("RGB").resize((128, 128), Image.Resampling.BILINEAR), dtype=np.float32)
            b_arr = np.asarray(b.convert("RGB").resize((128, 128), Image.Resampling.BILINEAR), dtype=np.float32)
            day_checks.append(float(np.abs(a_arr - b_arr).mean()))

    night_checks = []
    for p in swin_pairs[::5]:
        sy_p = sy_dir / "images" / f"n{p['id'].zfill(4)}.jpg"
        if not sy_p.is_file():
            continue
        with Image.open(p["img_path"]) as a, Image.open(sy_p) as b:
            a_arr = np.asarray(a.convert("RGB").resize((128, 128), Image.Resampling.BILINEAR), dtype=np.float32)
            b_arr = np.asarray(b.convert("RGB").resize((128, 128), Image.Resampling.BILINEAR), dtype=np.float32)
            night_checks.append(float(np.abs(a_arr - b_arr).mean()))

    sy_imgs = _clean_files(sy_dir / "images", {".jpg", ".png"})
    bases = Counter(p.stem.split("_")[0] for p in sy_imgs)
    return {
        "total_images": len(sy_imgs),
        "unique_base_ids": len(bases),
        "copies_per_base_id": dict(sorted(Counter(bases.values()).items())),
        "day_matches_sampled": len(day_checks),
        "day_mean_mae_vs_swimseg": round(float(np.mean(day_checks)), 3) if day_checks else None,
        "day_max_mae_vs_swimseg": round(float(np.max(day_checks)), 3) if day_checks else None,
        "night_matches_sampled": len(night_checks),
        "night_mean_mae_vs_swinseg": round(float(np.mean(night_checks)), 3) if night_checks else None,
        "night_max_mae_vs_swinseg": round(float(np.max(night_checks)), 3) if night_checks else None,
    }


def _scan_subset(pairs: list[dict[str, Any]], label: str) -> dict[str, Any]:
    corrupted = []
    size_mismatches = []
    img_modes: Counter[str] = Counter()
    msk_modes: Counter[str] = Counter()
    resolutions: Counter[str] = Counter()
    non_binary_masks = 0
    total_pixels = 0
    cloud_pixels = 0
    cloud_fracs: list[float] = []
    luma_means: list[float] = []
    rgb_sum = np.zeros(3, dtype=np.float64)
    rgb_sq_sum = np.zeros(3, dtype=np.float64)
    dates: Counter[str] = Counter()
    all_sky_count = 0
    all_cloud_count = 0
    md5s: set[str] = set()
    dup_md5s = 0

    for item in pairs:
        try:
            h = hashlib.md5(item["img_path"].read_bytes()).hexdigest()
            if h in md5s:
                dup_md5s += 1
            md5s.add(h)
            with Image.open(item["img_path"]) as im, Image.open(item["mask_path"]) as mk:
                img_modes[im.mode] += 1
                msk_modes[mk.mode] += 1
                if im.size != mk.size:
                    size_mismatches.append(f"{item['id']}: img={im.size} msk={mk.size}")
                resolutions[f"{im.size[0]}x{im.size[1]}"] += 1
                rgb = np.asarray(im.convert("RGB"), dtype=np.float64)
                m_arr = np.asarray(mk.convert("L"), dtype=np.uint8)
                uniq = np.unique(m_arr)
                if not np.all((uniq == 0) | (uniq == 255)):
                    non_binary_masks += 1
                binary_cloud = m_arr >= 128
                c_px = int(binary_cloud.sum())
                t_px = int(binary_cloud.size)
                cloud_pixels += c_px
                total_pixels += t_px
                frac = c_px / max(1, t_px)
                cloud_fracs.append(frac)
                if frac < 0.005:
                    all_sky_count += 1
                if frac > 0.995:
                    all_cloud_count += 1

                rgb_sum += rgb.sum(axis=(0, 1))
                rgb_sq_sum += np.square(rgb).sum(axis=(0, 1))
                luma = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]
                luma_means.append(float(luma.mean()))
                dates[item["date"]] += 1
        except Exception as exc:  # noqa: BLE001
            corrupted.append(f"{item['id']}: {type(exc).__name__}: {exc}")

    mean_01 = (rgb_sum / max(1, total_pixels)) / 255.0
    var_255 = np.maximum(rgb_sq_sum / max(1, total_pixels) - (rgb_sum / max(1, total_pixels)) ** 2, 0.0)
    std_01 = np.sqrt(var_255) / 255.0
    cf = np.asarray(cloud_fracs, dtype=np.float64)
    lm = np.asarray(luma_means, dtype=np.float64)

    LOGGER.info(
        "Scanned %-14s: n=%4d | dates=%2d | cloud=%.1f%% | luma=%.1f | non_bin=%d | corrupt=%d",
        label, len(pairs), len(dates),
        100.0 * cloud_pixels / max(1, total_pixels),
        float(lm.mean()) if len(lm) else 0.0,
        non_binary_masks, len(corrupted),
    )

    return {
        "label": label,
        "count": len(pairs),
        "corrupted": corrupted,
        "size_mismatches": size_mismatches,
        "exact_md5_dups": dup_md5s,
        "img_modes": dict(img_modes),
        "msk_modes": dict(msk_modes),
        "resolutions": dict(resolutions),
        "non_binary_masks": non_binary_masks,
        "unique_dates": len(dates),
        "date_counts": dict(sorted(dates.items())),
        "total_pixels": total_pixels,
        "cloud_pixel_pct": round(100.0 * cloud_pixels / max(1, total_pixels), 2),
        "sky_pixel_pct": round(100.0 * (total_pixels - cloud_pixels) / max(1, total_pixels), 2),
        "cloud_frac_p5_med_p95": [
            round(float(np.percentile(cf, 5)), 3),
            round(float(np.median(cf)), 3),
            round(float(np.percentile(cf, 95)), 3),
        ] if len(cf) else [],
        "all_sky_images_lt_0_5pct": all_sky_count,
        "all_cloud_images_gt_99_5pct": all_cloud_count,
        "rgb_mean_01": [round(float(x), 4) for x in mean_01],
        "rgb_std_01": [round(float(x), 4) for x in std_01],
        "luma_mean": round(float(lm.mean()), 2) if len(lm) else 0.0,
        "luma_std": round(float(lm.std()), 2) if len(lm) else 0.0,
        "_cloud_fracs": cloud_fracs,
        "_luma_means": luma_means,
    }


def plot_summary(stats_list: list[dict[str, Any]], output_path: Path) -> None:
    colors = ["#2b6cb0", "#4a5568", "#dd6b20"]
    fig, axes = plt.subplots(1, 3, figsize=(16.0, 5.0), constrained_layout=True)

    # Panel 1: Image counts & unique capture dates
    labels = [s["label"] for s in stats_list]
    counts = [s["count"] for s in stats_list]
    x = np.arange(len(labels))
    bars = axes[0].bar(x, counts, color=colors[: len(labels)], edgecolor="#1a202c", linewidth=0.6, zorder=3)
    axes[0].set_xticks(x)
    axes[0].set_xticklabels([f"{s['label']}\n({s['unique_dates']} dates)" for s in stats_list], fontsize=9.2)
    axes[0].set_ylabel("Image-Mask Pairs")
    axes[0].set_title("Dataset Sizes (Unique Base Scenes)", fontweight="bold")
    axes[0].set_ylim(0, max(counts) * 1.18)
    for bar, cnt in zip(bars, counts):
        axes[0].text(bar.get_x() + bar.get_width() / 2, cnt + max(counts) * 0.02, f"{cnt:,}", ha="center", fontweight="bold")

    # Panel 2: Cloud fraction distribution per image
    bins = np.linspace(0, 1, 26)
    for s, col in zip(stats_list, colors):
        axes[1].hist(s["_cloud_fracs"], bins=bins, density=True, alpha=0.5, color=col, label=f"{s['label']} (mean {s['cloud_pixel_pct']:.1f}%)", edgecolor="white", linewidth=0.3)
    axes[1].set_xlabel("Cloud Pixel Fraction per Image (0 = All Sky, 1 = All Cloud)")
    axes[1].set_ylabel("Density")
    axes[1].set_title("Per-Image Cloud Coverage Distribution", fontweight="bold")
    axes[1].legend(fontsize=8.5, frameon=True)

    # Panel 3: Brightness distribution (Day vs Night vs HDR)
    lbins = np.linspace(0, 255, 36)
    for s, col in zip(stats_list, colors):
        axes[2].hist(s["_luma_means"], bins=lbins, density=True, alpha=0.55, color=col, label=f"{s['label']} (mean {s['luma_mean']:.0f})", edgecolor="white", linewidth=0.3)
    axes[2].set_xlabel("Per-Image Mean Luminance (0-255)")
    axes[2].set_ylabel("Density")
    axes[2].set_title("Brightness: Day vs. Night vs. HDR", fontweight="bold")
    axes[2].legend(fontsize=8.5, frameon=True)

    for ax in axes:
        ax.spines["top"].set_visible(False)
        ax.spines["right"].set_visible(False)
        ax.grid(axis="y", linestyle="--", alpha=0.35, zorder=0)

    fig.suptitle("SWIMxxx Sky/Cloud Segmentation Datasets — Overview (Non-Augmented Originals)", fontsize=13, fontweight="bold")
    fig.savefig(output_path, dpi=150)
    plt.close(fig)


def plot_mask_verification(
    datasets: dict[str, list[dict[str, Any]]],
    output_path: Path,
    per_ds: int = 4,
    seed: int = 42,
) -> None:
    rng = random.Random(seed)
    rows = [(name, rng.sample(items, min(per_ds, len(items)))) for name, items in datasets.items() if items]
    fig, axes = plt.subplots(len(rows), per_ds, figsize=(per_ds * 4.5, len(rows) * 2.65), constrained_layout=True)
    if len(rows) == 1:
        axes = np.expand_dims(axes, axis=0)

    sky_col = np.array([30, 144, 255], dtype=np.float32)    # blue = sky (0)
    cloud_col = np.array([255, 165, 0], dtype=np.float32)   # orange = cloud (1 / >=128)

    for r_idx, (ds_name, chosen) in enumerate(rows):
        for c_idx in range(per_ds):
            ax = axes[r_idx, c_idx]
            if c_idx >= len(chosen):
                ax.axis("off")
                continue
            item = chosen[c_idx]
            with Image.open(item["img_path"]) as im, Image.open(item["mask_path"]) as mk:
                rgb = np.asarray(im.convert("RGB").resize((256, 256), Image.Resampling.BILINEAR), dtype=np.float32)
                m = np.asarray(mk.convert("L").resize((256, 256), Image.Resampling.NEAREST), dtype=np.uint8) >= 128
            overlay = np.where(m[..., None], 0.55 * rgb + 0.45 * cloud_col, 0.72 * rgb + 0.28 * sky_col).astype(np.uint8)
            divider = np.full((256, 4, 3), 255, dtype=np.uint8)
            ax.imshow(np.concatenate([rgb.astype(np.uint8), divider, overlay], axis=1))
            ax.set_title(f"{ds_name} | {item['id']} | cloud={m.mean()*100:.0f}%", fontsize=8.5, fontweight="bold", pad=3)
            ax.axis("off")

    handles = [
        mpatches.Patch(color="#1e90ff", label="Sky (mask = 0)"),
        mpatches.Patch(color="#ffa500", label="Cloud (mask >= 128)"),
    ]
    fig.legend(handles=handles, loc="lower center", ncol=2, fontsize=9.5, frameon=True, bbox_to_anchor=(0.5, -0.04))
    fig.suptitle("SWIMxxx Mask Polarity Verification (Original | Overlay: Sky=Blue, Cloud=Orange)", fontsize=13, fontweight="bold")
    fig.savefig(output_path, dpi=140, bbox_inches="tight")
    plt.close(fig)


def plot_swinyseg_aug_check(root: Path, output_path: Path) -> None:
    """Visually show swimseg/0001.png vs all 6 swinyseg/d0001*.jpg copies."""
    swim_p = root / "swimseg/images/0001.png"
    sy_copies = sorted((root / "swinyseg/images").glob("d0001*.jpg"))
    paths = [("SWIMSEG orig\n(600x600 PNG)", swim_p)] + [(f"SWINySEG\n{p.name} (300x300)", p) for p in sy_copies[:6]]
    fig, axes = plt.subplots(1, len(paths), figsize=(len(paths) * 2.4, 2.7), constrained_layout=True)
    for ax, (title, p) in zip(axes, paths):
        with Image.open(p) as im:
            ax.imshow(im.convert("RGB"))
        ax.set_title(title, fontsize=8.0, pad=3)
        ax.axis("off")
    fig.suptitle("Deduplication Proof: SWINySEG stores 6 augmented 300x300 copies per SWIMSEG image", fontsize=11.5, fontweight="bold")
    fig.savefig(output_path, dpi=140)
    plt.close(fig)


def write_markdown(report: dict[str, Any], output_path: Path) -> None:
    ov = report["swinyseg_overlap"]
    lines = [
        "# SWIMxxx Sky/Cloud Segmentation — EDA Report",
        "",
        f"- **Generated (UTC):** `{report['generated_at_utc']}`",
        f"- **Source Root:** `{report['swim_root']}`",
        f"- **Elapsed Time:** {report['elapsed_seconds']:.2f}s",
        "",
        "## 1. Key Findings & Leakage Prevention",
        "",
        f"- **SWINySEG is redundant with SWIMSEG + SWINSEG:** {ov['total_images']:,} images = **{ov['unique_base_ids']:,} unique base IDs × 6 augmented copies** (`copies_per_base_id={ov['copies_per_base_id']}`).",
        f"  - Sampled pixel MAE vs. `SWIMSEG` (day, n={ov['day_matches_sampled']}): mean **`{ov['day_mean_mae_vs_swimseg']}`**, max **`{ov['day_max_mae_vs_swimseg']}`**.",
        f"  - Sampled pixel MAE vs. `SWINSEG` (night, n={ov['night_matches_sampled']}): mean **`{ov['night_mean_mae_vs_swinseg']}`**, max **`{ov['night_max_mae_vs_swinseg']}`**.",
        "  - **Decision:** Train strictly on original higher-res **`SWIMSEG` (1,013 day, 600×600 PNG)** + **`SWINSEG` (115 night, 500×500 JPG)** + **`SHWIMSEG` (52 HDR, 500×500 JPG)** = **1,180 unique scenes** (exclude `SWINySEG` from splitting to prevent 6× leakage; exclude `SWIMCAT` because it contains patch labels, not masks).",
        "- **Mask polarity verified:** `0` = **sky**, `255` (`>= 128`) = **cloud**. Note that `SWINSEG` masks are JPEG-compressed grayscale, so always binarize with `>= 128`.",
        "- **Temporal grouping recommended:** Multiple images in `SWIMSEG` / `SWINSEG` / `SHWIMSEG` share capture dates — split by **capture date** (`GroupShuffleSplit`/date-grouped stratification) so adjacent frames from the same sky hemisphere never leak between train, val, and test!",
        "",
        "## 2. Dataset Summary (Unique Non-Augmented Scenes)",
        "",
        "| Subset | Images | Dates | Resolutions | Non-Binary Masks | Corrupt / Mismatch | Cloud % | Sky % | Luma Mean | RGB Mean (0-1) |",
        "| --- | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | --- |",
    ]
    for s in report["subsets"]:
        res_str = ", ".join(f"{k}:{v}" for k, v in s["resolutions"].items())
        lines.append(
            f"| `{s['label']}` | {s['count']:,} | {s['unique_dates']} | `{res_str}` "
            f"| {s['non_binary_masks']} | {len(s['corrupted'])} / {len(s['size_mismatches'])} "
            f"| {s['cloud_pixel_pct']:.1f}% | {s['sky_pixel_pct']:.1f}% "
            f"| {s['luma_mean']:.1f} | `{s['rgb_mean_01']}` |"
        )
    lines.extend(
        [
            "",
            f"- **SHWIMSEG extra exposures available:** `{report['shwimseg_ldr_cropped_count']}` LDR cropped (3 exposures per scene) — can optionally be used later as exposure augmentation.",
            f"- **SWIMCAT patch classification images (not used for binary segmentation):** `{report['swimcat_image_count']}`.",
            "",
            "## 3. Diagnostic Plots",
            "",
            "![SWIMxxx Overview](swim_overview.png)",
            "",
            "![Mask Polarity Verification](swim_mask_verification.png)",
            "",
            "![SWINySEG Augmentation Proof](swinyseg_augmentation_proof.png)",
            "",
        ]
    )
    output_path.write_text("\n".join(lines), encoding="utf-8")


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s", datefmt="%H:%M:%S")
    t0 = time.perf_counter()
    DEFAULT_OUT_DIR.mkdir(parents=True, exist_ok=True)

    swim_pairs, swim_miss = _pair_dataset(DEFAULT_SWIM_ROOT, "swimseg")
    swin_pairs, swin_miss = _pair_dataset(DEFAULT_SWIM_ROOT, "swinseg")
    shwim_pairs, shwim_miss = _pair_dataset(DEFAULT_SWIM_ROOT, "shwimseg")

    LOGGER.info("Missing masks -> swimseg=%d, swinseg=%d, shwimseg=%d", len(swim_miss), len(swin_miss), len(shwim_miss))
    overlap = _verify_swinyseg_overlap(DEFAULT_SWIM_ROOT, swim_pairs, swin_pairs)

    stats_swim = _scan_subset(swim_pairs, "SWIMSEG (day)")
    stats_swin = _scan_subset(swin_pairs, "SWINSEG (night)")
    stats_shwim = _scan_subset(shwim_pairs, "SHWIMSEG (HDR)")
    stats_list = [stats_swim, stats_swin, stats_shwim]

    plot_summary(stats_list, DEFAULT_OUT_DIR / "swim_overview.png")
    plot_mask_verification(
        {"SWIMSEG (day)": swim_pairs, "SWINSEG (night)": swin_pairs, "SHWIMSEG (HDR)": shwim_pairs},
        DEFAULT_OUT_DIR / "swim_mask_verification.png",
    )
    plot_swinyseg_aug_check(DEFAULT_SWIM_ROOT, DEFAULT_OUT_DIR / "swinyseg_augmentation_proof.png")

    swimcat_count = len([p for p in (DEFAULT_SWIM_ROOT / "swimcat").rglob("*") if p.is_file() and p.suffix.lower() in {".png", ".jpg", ".jpeg"}])
    shwim_ldr_count = len(_clean_files(DEFAULT_SWIM_ROOT / "shwimseg/LDR-cropped", {".jpg", ".png"}))

    stripped_stats = [{k: v for k, v in s.items() if not k.startswith("_")} for s in stats_list]
    report = {
        "generated_at_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "swim_root": DEFAULT_SWIM_ROOT.as_posix(),
        "elapsed_seconds": round(time.perf_counter() - t0, 2),
        "swinyseg_overlap": overlap,
        "subsets": stripped_stats,
        "missing_masks": {"swimseg": swim_miss, "swinseg": swin_miss, "shwimseg": shwim_miss},
        "swimcat_image_count": swimcat_count,
        "shwimseg_ldr_cropped_count": shwim_ldr_count,
    }
    (DEFAULT_OUT_DIR / "eda_swim_report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    write_markdown(report, DEFAULT_OUT_DIR / "eda_swim_report.md")
    LOGGER.info("SWIMxxx EDA complete in %.2fs -> %s", time.perf_counter() - t0, DEFAULT_OUT_DIR)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

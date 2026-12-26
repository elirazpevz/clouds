#!/usr/bin/env python3
"""Train and evaluate a binary sky/cloud segmentation model (ConvNeXt-FPN) on SWIMSEG + SWINSEG.

Design choices driven directly by `scripts/eda_swim.py`:
  - Uses original higher-resolution `SWIMSEG` (1,013 day, 600x600 PNG) + `SWINSEG` (115 night,
    500x500 JPG) = 1,128 unique scenes. Excludes `SWINySEG` (6x augmented redundant copies)
    and `SHWIMSEG` (tonemapped HDR sun-flare artifacts labeled as cloud).
  - Binarizes JPEG-compressed `SWINSEG` masks cleanly at `>= 128` (`0=sky`, `1=cloud`).
  - Splits strictly by capture **Date** within day and night subsets (~70/15/15) so
    adjacent frames from the same sky session never leak across train/val/test.
  - Trains a clean multi-scale `ConvNeXt-FPN` encoder-decoder (`timm` pretrained backbone)
    with `0.5 * BCEWithLogits + 0.5 * SoftDice` loss for calibrated probabilities P(cloud)
    and crisp cloud boundaries.
  - Evaluates on:
      1) Held-out SWIMSEG (day) + SWINSEG (night) test set (IoU, Dice/F1, Pixel Acc, Brier)
      2) Real-world domain-transfer test on the 33 manually labeled golden CCSN masks
         (`0: sky -> 0`, `1..11 -> 1`, ignoring `12: background`).
  - Saves `best_model.pt`, `last_model.pt`, and `metadata.json` locally to `models/sky_cloud_seg/`.
"""

from __future__ import annotations

import argparse
import csv
import json
import logging
import math
import random
import sys
import time
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

import matplotlib

matplotlib.use("Agg")
import matplotlib.patches as mpatches
import matplotlib.pyplot as plt
import numpy as np
import timm
import torch
import torch.nn as nn
import torch.nn.functional as F
from PIL import Image
from torch.utils.data import DataLoader, Dataset
from torchvision.transforms import ColorJitter, InterpolationMode
from torchvision.transforms import functional as TF

from src.data import load_golden_dataset, load_taxonomy

LOGGER = logging.getLogger("sky_cloud_seg")


def seed_everything(seed: int) -> None:
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)
    torch.cuda.manual_seed_all(seed)


# ---------------------------------------------------------------------------
# Model: Clean Multi-Scale ConvNeXt-FPN Binary Segmentation Network
# ---------------------------------------------------------------------------


class ConvGNAct(nn.Module):
    def __init__(self, in_ch: int, out_ch: int, kernel_size: int = 3, padding: int = 1):
        super().__init__()
        groups = min(32, out_ch)
        self.block = nn.Sequential(
            nn.Conv2d(in_ch, out_ch, kernel_size=kernel_size, padding=padding, bias=False),
            nn.GroupNorm(groups, out_ch),
            nn.GELU(),
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.block(x)


class ConvNeXtFPN(nn.Module):
    """Lightweight FPN segmentation decoder over any `timm` `features_only=True` backbone."""

    def __init__(
        self,
        encoder_name: str = "convnext_small.fb_in22k_ft_in1k",
        pretrained: bool = True,
        fpn_dim: int = 192,
        dropout: float = 0.15,
        drop_path_rate: float = 0.2,
    ):
        super().__init__()
        self.encoder_name = encoder_name
        self.fpn_dim = fpn_dim
        self.encoder = timm.create_model(
            encoder_name,
            pretrained=pretrained,
            features_only=True,
            drop_path_rate=drop_path_rate,
        )
        in_channels: list[int] = list(self.encoder.feature_info.channels())
        self.laterals = nn.ModuleList([nn.Conv2d(c, fpn_dim, kernel_size=1) for c in in_channels])
        self.smooths = nn.ModuleList([ConvGNAct(fpn_dim, fpn_dim) for _ in in_channels])
        self.fuse = nn.Sequential(
            ConvGNAct(fpn_dim * len(in_channels), fpn_dim, kernel_size=3, padding=1),
            nn.Dropout2d(dropout),
            ConvGNAct(fpn_dim, fpn_dim // 2, kernel_size=3, padding=1),
            nn.Conv2d(fpn_dim // 2, 1, kernel_size=1),
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        h, w = x.shape[-2:]
        feats = self.encoder(x)
        # Top-down FPN pathway
        p_list: list[torch.Tensor] = [None] * len(feats)  # type: ignore[list-item]
        for i in range(len(feats) - 1, -1, -1):
            lat = self.laterals[i](feats[i])
            if i < len(feats) - 1:
                up = F.interpolate(p_list[i + 1], size=lat.shape[-2:], mode="bilinear", align_corners=False)
                lat = lat + up
            p_list[i] = self.smooths[i](lat)

        target_hw = p_list[0].shape[-2:]
        aligned = [p_list[0]] + [
            F.interpolate(p, size=target_hw, mode="bilinear", align_corners=False) for p in p_list[1:]
        ]
        logits = self.fuse(torch.cat(aligned, dim=1))
        return F.interpolate(logits, size=(h, w), mode="bilinear", align_corners=False)


# ---------------------------------------------------------------------------
# Date-Grouped Leak-Free Split Construction (SWIMSEG + SWINSEG)
# ---------------------------------------------------------------------------


def collect_swim_items(swim_root: Path) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []

    # 1. SWIMSEG (daytime, 600x600 PNG)
    swim_dir = swim_root / "swimseg"
    dates_day: dict[str, str] = {}
    with (swim_dir / "metadata.csv").open("r", encoding="utf-8", errors="replace") as fh:
        for row in csv.DictReader(fh):
            dates_day[row["Number"].strip().zfill(4)] = row["Date"].strip()
    for img_p in sorted((swim_dir / "images").glob("*.png")):
        msk_p = swim_dir / "GTmaps" / f"{img_p.stem}_GT.png"
        if msk_p.is_file():
            items.append(
                {
                    "id": f"day_{img_p.stem}",
                    "subset": "day",
                    "date": f"day_{dates_day.get(img_p.stem, 'unknown')}",
                    "img_path": img_p.as_posix(),
                    "mask_path": msk_p.as_posix(),
                }
            )

    # 2. SWINSEG (nighttime, 500x500 JPG)
    swin_dir = swim_root / "swinseg"
    dates_night: dict[str, str] = {}
    for line in (swin_dir / "metadata.txt").read_text(encoding="utf-8", errors="replace").splitlines()[1:]:
        parts = line.split()
        if len(parts) >= 2 and parts[0].isdigit():
            dates_night[parts[0].zfill(3)] = parts[1]
    for img_p in sorted((swin_dir / "images").glob("*.jpg")):
        msk_p = swin_dir / "GTmaps" / f"{img_p.stem}_GT.jpg"
        if msk_p.is_file():
            items.append(
                {
                    "id": f"night_{img_p.stem}",
                    "subset": "night",
                    "date": f"night_{dates_night.get(img_p.stem, 'unknown')}",
                    "img_path": img_p.as_posix(),
                    "mask_path": msk_p.as_posix(),
                }
            )
    return items


def _assign_dates_greedy(
    subset_items: list[dict[str, Any]],
    val_frac: float,
    test_frac: float,
    seed: int,
) -> dict[str, list[dict[str, Any]]]:
    """Assign entire capture-date groups to train/val/test matching target counts."""
    by_date: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for it in subset_items:
        by_date[it["date"]].append(it)

    rng = random.Random(seed)
    # Shuffle ties randomly, then place largest date groups cleanly toward targets
    groups = list(by_date.items())
    rng.shuffle(groups)
    groups.sort(key=lambda kv: -len(kv[1]))

    total = len(subset_items)
    targets = {
        "train": total * (1.0 - val_frac - test_frac),
        "val": total * val_frac,
        "test": total * test_frac,
    }
    splits: dict[str, list[dict[str, Any]]] = {"train": [], "val": [], "test": []}

    for _, members in groups:
        # Pick split with largest relative deficit `(target - current) / max(1, target)`
        best_sp = max(
            ("train", "val", "test"),
            key=lambda sp: (targets[sp] - len(splits[sp])) / max(1.0, targets[sp]),
        )
        splits[best_sp].extend(members)
    return splits


def build_date_grouped_split(
    swim_root: Path,
    val_frac: float = 0.15,
    test_frac: float = 0.15,
    seed: int = 42,
) -> tuple[dict[str, list[dict[str, Any]]], dict[str, Any]]:
    items = collect_swim_items(swim_root)
    day_items = [x for x in items if x["subset"] == "day"]
    night_items = [x for x in items if x["subset"] == "night"]

    day_sp = _assign_dates_greedy(day_items, val_frac, test_frac, seed)
    night_sp = _assign_dates_greedy(night_items, val_frac, test_frac, seed + 1)

    splits = {
        sp: sorted(day_sp[sp] + night_sp[sp], key=lambda x: x["id"])
        for sp in ("train", "val", "test")
    }

    # Verify zero date overlap across splits
    d_tr = {x["date"] for x in splits["train"]}
    d_va = {x["date"] for x in splits["val"]}
    d_te = {x["date"] for x in splits["test"]}
    assert d_tr.isdisjoint(d_va) and d_tr.isdisjoint(d_te) and d_va.isdisjoint(d_te), "Date leak!"

    manifest = {
        "seed": seed,
        "swim_root": swim_root.as_posix(),
        "counts": {
            "total": len(items),
            "train": len(splits["train"]),
            "val": len(splits["val"]),
            "test": len(splits["test"]),
            "train_day": len(day_sp["train"]),
            "val_day": len(day_sp["val"]),
            "test_day": len(day_sp["test"]),
            "train_night": len(night_sp["train"]),
            "val_night": len(night_sp["val"]),
            "test_night": len(night_sp["test"]),
        },
        "unique_dates": {
            "train": len(d_tr),
            "val": len(d_va),
            "test": len(d_te),
        },
        "splits": splits,
    }
    LOGGER.info(
        "Date-grouped split -> train=%d (d:%d n:%d) | val=%d (d:%d n:%d) | test=%d (d:%d n:%d) | 0 date overlap",
        manifest["counts"]["train"], manifest["counts"]["train_day"], manifest["counts"]["train_night"],
        manifest["counts"]["val"], manifest["counts"]["val_day"], manifest["counts"]["val_night"],
        manifest["counts"]["test"], manifest["counts"]["test_day"], manifest["counts"]["test_night"],
    )
    return splits, manifest


# ---------------------------------------------------------------------------
# Dataset & Joint Image-Mask Augmentations
# ---------------------------------------------------------------------------


class SkyCloudSegDataset(Dataset):
    """Joint image+binary-mask dataset with in-RAM caching (fast + Windows-safe)."""

    def __init__(
        self,
        items: list[dict[str, Any]],
        img_size: int,
        mean: tuple[float, ...],
        std: tuple[float, ...],
        is_train: bool = False,
    ):
        self.items = items
        self.img_size = img_size
        self.mean = mean
        self.std = std
        self.is_train = is_train
        self.color_jitter = ColorJitter(brightness=0.28, contrast=0.22, saturation=0.22, hue=0.03)

        self._imgs: list[Image.Image] = []
        self._msks: list[Image.Image] = []
        for it in items:
            with Image.open(it["img_path"]) as im, Image.open(it["mask_path"]) as mk:
                self._imgs.append(im.convert("RGB").resize((img_size, img_size), Image.Resampling.BILINEAR) if not is_train else im.convert("RGB").copy())
                m_bin = (np.asarray(mk.convert("L"), dtype=np.uint8) >= 128).astype(np.uint8) * 255
                m_pil = Image.fromarray(m_bin, mode="L")
                self._msks.append(m_pil.resize((img_size, img_size), Image.Resampling.NEAREST) if not is_train else m_pil)

    def __len__(self) -> int:
        return len(self.items)

    def _augment(self, img: Image.Image, msk: Image.Image) -> tuple[Image.Image, Image.Image]:
        # RandomResizedCrop (breaks fixed-FOV bias so it transfers to CCSN perspective photos!)
        w, h = img.size
        area = w * h
        for _ in range(10):
            target_area = random.uniform(0.55, 1.0) * area
            aspect = random.uniform(0.8, 1.25)
            cw = int(round(math.sqrt(target_area * aspect)))
            ch = int(round(math.sqrt(target_area / aspect)))
            if 0 < cw <= w and 0 < ch <= h:
                top = random.randint(0, h - ch)
                left = random.randint(0, w - cw)
                img = TF.resized_crop(img, top, left, ch, cw, (self.img_size, self.img_size), InterpolationMode.BILINEAR)
                msk = TF.resized_crop(msk, top, left, ch, cw, (self.img_size, self.img_size), InterpolationMode.NEAREST)
                break
        else:
            img = TF.resize(img, (self.img_size, self.img_size), InterpolationMode.BILINEAR)
            msk = TF.resize(msk, (self.img_size, self.img_size), InterpolationMode.NEAREST)

        if random.random() < 0.5:
            img = TF.hflip(img)
            msk = TF.hflip(msk)
        if random.random() < 0.25:
            img = TF.vflip(img)
            msk = TF.vflip(msk)
        if random.random() < 0.4:
            angle = random.uniform(-15.0, 15.0)
            img = TF.rotate(img, angle, interpolation=InterpolationMode.BILINEAR)
            msk = TF.rotate(msk, angle, interpolation=InterpolationMode.NEAREST)

        if random.random() < 0.8:
            img = self.color_jitter(img)

        return img, msk

    def __getitem__(self, idx: int):
        img, msk = self._imgs[idx], self._msks[idx]
        if self.is_train:
            img, msk = self._augment(img, msk)

        x = TF.normalize(TF.to_tensor(img), mean=self.mean, std=self.std)
        y = (torch.from_numpy(np.asarray(msk, dtype=np.uint8) >= 128).float()).unsqueeze(0)
        return x, y, self.items[idx]["subset"], self.items[idx]["id"]


# ---------------------------------------------------------------------------
# Loss & Metrics
# ---------------------------------------------------------------------------


def bce_dice_loss(logits: torch.Tensor, targets: torch.Tensor, eps: float = 1e-6) -> torch.Tensor:
    bce = F.binary_cross_entropy_with_logits(logits, targets)
    probs = torch.sigmoid(logits)
    inter = (probs * targets).sum(dim=(1, 2, 3))
    denom = probs.sum(dim=(1, 2, 3)) + targets.sum(dim=(1, 2, 3))
    dice = 1.0 - ((2.0 * inter + eps) / (denom + eps)).mean()
    return 0.5 * bce + 0.5 * dice


def _compute_metrics_from_counts(tp: int, fp: int, fn: int, tn: int, brier_sum: float, n_px: int) -> dict[str, float]:
    iou_cloud = tp / max(1, tp + fp + fn)
    iou_sky = tn / max(1, tn + fp + fn)
    miou = 0.5 * (iou_cloud + iou_sky)
    dice = (2.0 * tp) / max(1, 2 * tp + fp + fn)
    prec = tp / max(1, tp + fp)
    rec = tp / max(1, tp + fn)
    acc = (tp + tn) / max(1, tp + fp + fn + tn)
    return {
        "miou": round(miou, 4),
        "cloud_iou": round(iou_cloud, 4),
        "sky_iou": round(iou_sky, 4),
        "dice": round(dice, 4),
        "pixel_acc": round(acc, 4),
        "precision": round(prec, 4),
        "recall": round(rec, 4),
        "brier": round(brier_sum / max(1, n_px), 4),
    }


@torch.no_grad()
def evaluate_loader(
    model: nn.Module,
    loader: DataLoader,
    device: torch.device,
    use_bf16: bool,
    tta_hflip: bool = False,
    threshold: float = 0.5,
) -> dict[str, Any]:
    model.eval()
    total_loss = 0.0
    n_imgs = 0
    buckets: dict[str, list[float]] = defaultdict(lambda: [0, 0, 0, 0, 0.0, 0])  # tp,fp,fn,tn,brier,n_px
    samples_vis: list[dict[str, Any]] = []

    for x, y, subsets, ids in loader:
        x = x.to(device, non_blocking=True)
        y = y.to(device, non_blocking=True)
        with torch.amp.autocast(device_type=device.type, dtype=torch.bfloat16, enabled=use_bf16):
            logits = model(x)
            if tta_hflip:
                logits = 0.5 * (logits + torch.flip(model(torch.flip(x, dims=[3])), dims=[3]))
            loss = bce_dice_loss(logits.float(), y.float())
        total_loss += float(loss.item()) * x.size(0)
        n_imgs += x.size(0)

        probs = torch.sigmoid(logits.float()).cpu().numpy()
        y_np = y.cpu().numpy()

        for i in range(x.size(0)):
            p = probs[i, 0]
            t = y_np[i, 0] >= 0.5
            pred = p >= threshold
            tp = int(np.sum(pred & t))
            fp = int(np.sum(pred & ~t))
            fn = int(np.sum(~pred & t))
            tn = int(np.sum(~pred & ~t))
            br = float(np.sum((p - t.astype(np.float32)) ** 2))
            npx = int(t.size)
            for key in ("overall", subsets[i]):
                b = buckets[key]
                b[0] += tp; b[1] += fp; b[2] += fn; b[3] += tn; b[4] += br; b[5] += npx
            if len(samples_vis) < 16:
                samples_vis.append({"id": ids[i], "subset": subsets[i], "prob": p, "gt": t})

    return {
        "loss": round(total_loss / max(1, n_imgs), 4),
        "overall": _compute_metrics_from_counts(*buckets["overall"]),
        "day": _compute_metrics_from_counts(*buckets["day"]) if "day" in buckets else None,
        "night": _compute_metrics_from_counts(*buckets["night"]) if "night" in buckets else None,
        "_samples_vis": samples_vis,
    }


@torch.no_grad()
def evaluate_ccsn_golden_transfer(
    model: nn.Module,
    golden_dir: Path,
    taxonomy_path: Path,
    img_size: int,
    mean: tuple[float, ...],
    std: tuple[float, ...],
    device: torch.device,
    use_bf16: bool,
    output_vis_path: Path,
) -> dict[str, Any]:
    """Zero-shot transfer test on the 33 manually labeled CCSN golden masks.

    Mapping: `0: sky -> 0`, `1..11 (cloud classes) -> 1`, `12: background -> IGNORED`.
    """
    taxonomy = load_taxonomy(taxonomy_path)
    golden = load_golden_dataset(golden_dir=golden_dir, taxonomy=taxonomy)
    if not golden.samples:
        return {"count": 0}

    model.eval()
    tp = fp = fn = tn = n_px = 0
    brier_sum = 0.0
    per_img_ious = []
    vis_tiles = []

    for sample in golden.samples:
        rgb_pil = sample.load_rgb()
        orig_w, orig_h = rgb_pil.size
        mask_13 = sample.decode_mask()  # (H, W) uint8
        valid = mask_13 != 12            # ignore background (buildings/trees/horizon)
        gt_cloud = mask_13 >= 1          # 1..11 are cloud

        x_pil = rgb_pil.resize((img_size, img_size), Image.Resampling.BILINEAR)
        x = TF.normalize(TF.to_tensor(x_pil), mean=mean, std=std).unsqueeze(0).to(device)
        with torch.amp.autocast(device_type=device.type, dtype=torch.bfloat16, enabled=use_bf16):
            logits = model(x)
            logits = 0.5 * (logits + torch.flip(model(torch.flip(x, dims=[3])), dims=[3]))
        prob_small = torch.sigmoid(logits.float())[0, 0]
        prob = F.interpolate(
            prob_small[None, None], size=(orig_h, orig_w), mode="bilinear", align_corners=False
        )[0, 0].cpu().numpy()

        pv = prob[valid]
        gv = gt_cloud[valid]
        pred_v = pv >= 0.5
        i_tp = int(np.sum(pred_v & gv))
        i_fp = int(np.sum(pred_v & ~gv))
        i_fn = int(np.sum(~pred_v & gv))
        i_tn = int(np.sum(~pred_v & ~gv))
        tp += i_tp; fp += i_fp; fn += i_fn; tn += i_tn
        brier_sum += float(np.sum((pv - gv.astype(np.float32)) ** 2))
        n_px += int(gv.size)

        img_iou_c = i_tp / max(1, i_tp + i_fp + i_fn) if (i_tp + i_fn) > 0 else 1.0
        img_iou_s = i_tn / max(1, i_tn + i_fp + i_fn) if (i_tn + i_fp) > 0 else 1.0
        per_img_ious.append(0.5 * (img_iou_c + img_iou_s))

        if len(vis_tiles) < 12:
            vis_tiles.append((sample.image_name, np.asarray(rgb_pil, dtype=np.uint8), gt_cloud, valid, prob, 0.5 * (img_iou_c + img_iou_s)))

    # Render transfer verification figure: Original | GT (Sky/Cloud/Ign) | Predicted P(cloud)
    ncols = 3
    nrows = math.ceil(len(vis_tiles) / ncols)
    fig, axes = plt.subplots(nrows, ncols, figsize=(ncols * 5.8, nrows * 2.3), constrained_layout=True)
    axes_flat = np.atleast_1d(axes).ravel()
    for ax, (name, rgb, gt_c, valid, prob, img_miou) in zip(axes_flat, vis_tiles):
        gt_col = np.zeros_like(rgb)
        gt_col[valid & ~gt_c] = [30, 144, 255]   # sky blue
        gt_col[valid & gt_c] = [255, 165, 0]     # cloud orange
        gt_col[~valid] = [35, 35, 38]            # background ignored
        gt_ov = (0.45 * rgb + 0.55 * gt_col).astype(np.uint8)

        pr_col = (plt.get_cmap("coolwarm")(prob)[:, :, :3] * 255).astype(np.uint8)
        pr_ov = (0.45 * rgb + 0.55 * pr_col).astype(np.uint8)

        div = np.full((rgb.shape[0], 4, 3), 255, dtype=np.uint8)
        ax.imshow(np.concatenate([rgb, div, gt_ov, div, pr_ov], axis=1))
        ax.set_title(f"{name} | mIoU={img_miou*100:.1f}%  (Orig | GT | Pred)", fontsize=8.3, fontweight="bold", pad=3)
        ax.axis("off")
    for ax in axes_flat[len(vis_tiles) :]:
        ax.axis("off")
    fig.suptitle("Zero-Shot Transfer: SWIMSEG+SWINSEG Model on 33 Golden CCSN Masks (Background Ignored)", fontsize=12.5, fontweight="bold")
    fig.savefig(output_vis_path, dpi=140, bbox_inches="tight")
    plt.close(fig)

    metrics = _compute_metrics_from_counts(tp, fp, fn, tn, brier_sum, n_px)
    metrics["count"] = len(golden.samples)
    metrics["mean_per_image_miou"] = round(float(np.mean(per_img_ious)), 4)
    return metrics


# ---------------------------------------------------------------------------
# Plotting & Reports
# ---------------------------------------------------------------------------


def plot_curves(history: list[dict[str, Any]], output_path: Path, encoder_name: str) -> None:
    eps = [h["epoch"] for h in history]
    fig, axes = plt.subplots(1, 3, figsize=(15.5, 4.4), constrained_layout=True)

    axes[0].plot(eps, [h["train_loss"] for h in history], label="Train Loss", lw=2, color="#2b6cb0")
    axes[0].plot(eps, [h["val_loss"] for h in history], label="Val Loss", lw=2, color="#dd6b20")
    axes[0].set_title("BCE + SoftDice Loss", fontweight="bold")

    axes[1].plot(eps, [h["val_miou"] * 100 for h in history], label="Val mIoU (overall)", lw=2.2, color="#2f855a")
    axes[1].plot(eps, [h["val_day_miou"] * 100 for h in history], label="Val mIoU (day)", lw=1.5, ls="--", color="#3182ce")
    axes[1].plot(eps, [h["val_night_miou"] * 100 for h in history], label="Val mIoU (night)", lw=1.5, ls="--", color="#4a5568")
    axes[1].set_title("Validation mIoU (%)", fontweight="bold")

    axes[2].plot(eps, [h["val_dice"] * 100 for h in history], label="Val Dice/F1", lw=2, color="#805ad5")
    axes[2].plot(eps, [h["val_pixel_acc"] * 100 for h in history], label="Val Pixel Acc", lw=2, color="#2b6cb0")
    axes[2].set_title("Validation Dice & Pixel Acc (%)", fontweight="bold")

    for ax in axes:
        ax.set_xlabel("Epoch")
        ax.legend(fontsize=8.3, frameon=True)
        ax.grid(True, linestyle="--", alpha=0.35)
        ax.spines["top"].set_visible(False)
        ax.spines["right"].set_visible(False)

    fig.suptitle(f"Sky/Cloud Segmentation Training Curves — ConvNeXt-FPN ({encoder_name})", fontsize=13, fontweight="bold")
    fig.savefig(output_path, dpi=150)
    plt.close(fig)


def plot_swim_test_overlays(
    test_items: list[dict[str, Any]],
    vis_list: list[dict[str, Any]],
    output_path: Path,
    img_size: int = 256,
) -> None:
    id_to_path = {x["id"]: x["img_path"] for x in test_items}
    # Mix day and night samples for visual inspection
    day_v = [v for v in vis_list if v["subset"] == "day"][:4]
    night_v = [v for v in vis_list if v["subset"] == "night"][:4]
    chosen = day_v + night_v
    if not chosen:
        return
    nrows = len(chosen)
    fig, axes = plt.subplots(nrows, 4, figsize=(11.5, nrows * 2.55), constrained_layout=True)
    if nrows == 1:
        axes = np.expand_dims(axes, axis=0)
    for r, v in enumerate(chosen):
        with Image.open(id_to_path[v["id"]]) as im:
            rgb = np.asarray(im.convert("RGB").resize((img_size, img_size), Image.Resampling.BILINEAR), dtype=np.uint8)
        gt = v["gt"]
        prob = v["prob"]
        pred = prob >= 0.5
        if gt.shape != (img_size, img_size):
            gt = np.asarray(Image.fromarray(gt.astype(np.uint8) * 255).resize((img_size, img_size), Image.Resampling.NEAREST)) >= 128
            prob = np.asarray(Image.fromarray((prob * 255).astype(np.uint8)).resize((img_size, img_size), Image.Resampling.BILINEAR)) / 255.0
            pred = prob >= 0.5

        err = np.zeros_like(rgb)
        err[pred & gt] = [47, 133, 90]     # TP green
        err[~pred & ~gt] = [49, 130, 206]  # TN blue
        err[pred & ~gt] = [229, 62, 62]    # FP red
        err[~pred & gt] = [237, 137, 54]   # FN orange

        axes[r, 0].imshow(rgb); axes[r, 0].set_title(f"{v['id']} (Orig)", fontsize=8.5)
        axes[r, 1].imshow(gt, cmap="gray", vmin=0, vmax=1); axes[r, 1].set_title("GT (White=Cloud)", fontsize=8.5)
        axes[r, 2].imshow(prob, cmap="coolwarm", vmin=0, vmax=1); axes[r, 2].set_title("Pred P(cloud)", fontsize=8.5)
        axes[r, 3].imshow(err); axes[r, 3].set_title("Error (Red=FP, Org=FN)", fontsize=8.5)
        for c in range(4):
            axes[r, c].axis("off")

    fig.suptitle("Held-Out SWIMSEG (Day) & SWINSEG (Night) Test Predictions", fontsize=12.5, fontweight="bold")
    fig.savefig(output_path, dpi=140)
    plt.close(fig)


def write_report_md(report: dict[str, Any], output_path: Path) -> None:
    m = report["model"]
    sp = report["split_summary"]
    t_std = report["test_metrics_single_view"]
    t_tta = report["test_metrics_hflip_tta"]
    g = report["ccsn_golden_zero_shot_transfer"]

    lines = [
        "# Sky/Cloud Binary Segmentation — Evaluation Report",
        "",
        f"- **Generated (UTC):** `{report['generated_at_utc']}`",
        f"- **Architecture:** `ConvNeXtFPN` (`{m['encoder_name']}`, input `{m['img_size']}x{m['img_size']}`)",
        f"- **Saved Weights:** `{m['checkpoint_path']}`",
        f"- **Best Epoch:** `{m['best_epoch']}` (Val mIoU: `{m['best_val_miou']*100:.2f}%`, Val Dice: `{m['best_val_dice']*100:.2f}%`)",
        f"- **Training Time:** `{m['train_elapsed_seconds']:.1f}s` on `{m['device']}`",
        "",
        "## 1. Date-Grouped Leak-Free Split (SWIMSEG + SWINSEG)",
        "",
        "| Split | Total | SWIMSEG (Day) | SWINSEG (Night) | Capture Dates |",
        "| --- | ---: | ---: | ---: | ---: |",
        f"| Train | {sp['train']} | {sp['train_day']} | {sp['train_night']} | {report['unique_dates']['train']} |",
        f"| Val | {sp['val']} | {sp['val_day']} | {sp['val_night']} | {report['unique_dates']['val']} |",
        f"| Test | {sp['test']} | {sp['test_day']} | {sp['test_night']} | {report['unique_dates']['test']} |",
        "",
        "## 2. Held-Out SWIM Test Performance",
        "",
        "| Evaluation | Subset | mIoU | Cloud IoU | Sky IoU | Dice/F1 | Pixel Acc | Brier |",
        "| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |",
        f"| Single-view | Overall | {t_std['overall']['miou']*100:.2f}% | {t_std['overall']['cloud_iou']*100:.2f}% | {t_std['overall']['sky_iou']*100:.2f}% | {t_std['overall']['dice']*100:.2f}% | {t_std['overall']['pixel_acc']*100:.2f}% | {t_std['overall']['brier']:.4f} |",
        f"| **H-Flip TTA** | **Overall** | **{t_tta['overall']['miou']*100:.2f}%** | **{t_tta['overall']['cloud_iou']*100:.2f}%** | **{t_tta['overall']['sky_iou']*100:.2f}%** | **{t_tta['overall']['dice']*100:.2f}%** | **{t_tta['overall']['pixel_acc']*100:.2f}%** | **{t_tta['overall']['brier']:.4f}** |",
    ]
    if t_tta.get("day"):
        d = t_tta["day"]
        lines.append(f"| H-Flip TTA | Day (SWIMSEG) | {d['miou']*100:.2f}% | {d['cloud_iou']*100:.2f}% | {d['sky_iou']*100:.2f}% | {d['dice']*100:.2f}% | {d['pixel_acc']*100:.2f}% | {d['brier']:.4f} |")
    if t_tta.get("night"):
        n = t_tta["night"]
        lines.append(f"| H-Flip TTA | Night (SWINSEG) | {n['miou']*100:.2f}% | {n['cloud_iou']*100:.2f}% | {n['sky_iou']*100:.2f}% | {n['dice']*100:.2f}% | {n['pixel_acc']*100:.2f}% | {n['brier']:.4f} |")

    if g.get("count", 0) > 0:
        lines.extend(
            [
                "",
                "## 3. Zero-Shot Domain Transfer to 33 Golden CCSN Masks (`background` ignored)",
                "",
                "| Metric | Score |",
                "| --- | ---: |",
                f"| Global mIoU | **{g['miou']*100:.2f}%** |",
                f"| Mean per-image mIoU | {g['mean_per_image_miou']*100:.2f}% |",
                f"| Cloud IoU | {g['cloud_iou']*100:.2f}% |",
                f"| Sky IoU | {g['sky_iou']*100:.2f}% |",
                f"| Cloud Dice / F1 | {g['dice']*100:.2f}% |",
                f"| Pixel Accuracy | {g['pixel_acc']*100:.2f}% |",
                f"| Precision / Recall (cloud) | {g['precision']*100:.2f}% / {g['recall']*100:.2f}% |",
                f"| Brier score (calibration) | {g['brier']:.4f} |",
            ]
        )

    lines.extend(
        [
            "",
            "## 4. Diagnostic Plots",
            "",
            "![Training Curves](training_curves.png)",
            "",
            "![SWIM Test Overlays](swim_test_overlays.png)",
            "",
            "![CCSN Golden Transfer](ccsn_golden_transfer.png)",
            "",
        ]
    )
    output_path.write_text("\n".join(lines), encoding="utf-8")


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Train binary sky/cloud segmentation (ConvNeXt-FPN) on SWIMSEG + SWINSEG.")
    p.add_argument("--swim-root", type=Path, default=Path("data/raw/SWIMxxx/extracted"))
    p.add_argument("--golden-dir", type=Path, default=Path("data/raw/golden"))
    p.add_argument("--taxonomy", type=Path, default=Path("configs/taxonomy.yaml"))
    p.add_argument("--model-dir", type=Path, default=Path("models/sky_cloud_seg"))
    p.add_argument("--report-dir", type=Path, default=Path("reports/sky_cloud_seg"))
    p.add_argument("--encoder", type=str, default="convnext_small.fb_in22k_ft_in1k")
    p.add_argument("--fpn-dim", type=int, default=192)
    p.add_argument("--img-size", type=int, default=384)
    p.add_argument("--epochs", type=int, default=35)
    p.add_argument("--warmup-epochs", type=int, default=3)
    p.add_argument("--patience", type=int, default=10)
    p.add_argument("--batch-size", type=int, default=16)
    p.add_argument("--lr", type=float, default=1e-4, help="Encoder LR.")
    p.add_argument("--decoder-lr", type=float, default=5e-4, help="FPN decoder LR.")
    p.add_argument("--weight-decay", type=float, default=0.05)
    p.add_argument("--seed", type=int, default=42)
    return p.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s", datefmt="%H:%M:%S")
    args = parse_args(argv)
    seed_everything(args.seed)

    args.model_dir.mkdir(parents=True, exist_ok=True)
    args.report_dir.mkdir(parents=True, exist_ok=True)

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    use_bf16 = device.type == "cuda" and torch.cuda.is_bf16_supported()
    LOGGER.info("Device: %s (bf16 AMP: %s)", torch.cuda.get_device_name(0) if device.type == "cuda" else "CPU", use_bf16)

    splits, manifest = build_date_grouped_split(args.swim_root, seed=args.seed)
    (args.report_dir / "split_manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")

    model = ConvNeXtFPN(encoder_name=args.encoder, pretrained=True, fpn_dim=args.fpn_dim)
    data_cfg = timm.data.resolve_model_data_config(model.encoder)
    norm_mean = tuple(float(x) for x in data_cfg["mean"])
    norm_std = tuple(float(x) for x in data_cfg["std"])
    model.to(device)

    LOGGER.info("Caching SWIMSEG + SWINSEG images in RAM (img_size=%d)...", args.img_size)
    train_ds = SkyCloudSegDataset(splits["train"], args.img_size, norm_mean, norm_std, is_train=True)
    val_ds = SkyCloudSegDataset(splits["val"], args.img_size, norm_mean, norm_std, is_train=False)
    test_ds = SkyCloudSegDataset(splits["test"], args.img_size, norm_mean, norm_std, is_train=False)

    train_loader = DataLoader(train_ds, batch_size=args.batch_size, shuffle=True, num_workers=0, pin_memory=device.type == "cuda")
    val_loader = DataLoader(val_ds, batch_size=args.batch_size, shuffle=False, num_workers=0, pin_memory=device.type == "cuda")
    test_loader = DataLoader(test_ds, batch_size=args.batch_size, shuffle=False, num_workers=0, pin_memory=device.type == "cuda")

    enc_params = list(model.encoder.parameters())
    dec_params = [p for n, p in model.named_parameters() if not n.startswith("encoder.")]
    optimizer = torch.optim.AdamW(
        [
            {"params": enc_params, "lr": args.lr, "weight_decay": args.weight_decay},
            {"params": dec_params, "lr": args.decoder_lr, "weight_decay": args.weight_decay},
        ]
    )
    base_lrs = [args.lr, args.decoder_lr]

    best_path = args.model_dir / "best_model.pt"
    last_path = args.model_dir / "last_model.pt"
    best_val_miou = -1.0
    best_val_dice = 0.0
    best_epoch = 0
    no_imp = 0
    history: list[dict[str, Any]] = []
    t0 = time.perf_counter()

    for epoch in range(1, args.epochs + 1):
        if epoch - 1 < args.warmup_epochs:
            mult = epoch / max(1, args.warmup_epochs)
        else:
            prog = (epoch - 1 - args.warmup_epochs) / max(1, args.epochs - args.warmup_epochs)
            mult = 0.01 + 0.99 * 0.5 * (1.0 + math.cos(math.pi * prog))
        for pg, blr in zip(optimizer.param_groups, base_lrs):
            pg["lr"] = blr * mult

        ep_t0 = time.perf_counter()
        model.train()
        tr_loss_sum = 0.0
        n_tr = 0
        for x, y, _, _ in train_loader:
            x = x.to(device, non_blocking=True)
            y = y.to(device, non_blocking=True)
            optimizer.zero_grad(set_to_none=True)
            with torch.amp.autocast(device_type=device.type, dtype=torch.bfloat16, enabled=use_bf16):
                logits = model(x)
                loss = bce_dice_loss(logits.float(), y.float())
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            optimizer.step()
            tr_loss_sum += float(loss.item()) * x.size(0)
            n_tr += x.size(0)

        tr_loss = tr_loss_sum / max(1, n_tr)
        val_res = evaluate_loader(model, val_loader, device, use_bf16, tta_hflip=False)
        val_miou = val_res["overall"]["miou"]
        val_dice = val_res["overall"]["dice"]

        row = {
            "epoch": epoch,
            "lr_encoder": optimizer.param_groups[0]["lr"],
            "train_loss": round(tr_loss, 4),
            "val_loss": val_res["loss"],
            "val_miou": val_miou,
            "val_day_miou": val_res["day"]["miou"] if val_res["day"] else 0.0,
            "val_night_miou": val_res["night"]["miou"] if val_res["night"] else 0.0,
            "val_dice": val_dice,
            "val_pixel_acc": val_res["overall"]["pixel_acc"],
            "epoch_seconds": round(time.perf_counter() - ep_t0, 1),
        }
        history.append(row)

        improved = val_miou > best_val_miou + 1e-5
        if improved:
            best_val_miou = val_miou
            best_val_dice = val_dice
            best_epoch = epoch
            no_imp = 0
        else:
            no_imp += 1

        ckpt = {
            "architecture": "ConvNeXtFPN",
            "encoder_name": args.encoder,
            "fpn_dim": args.fpn_dim,
            "img_size": args.img_size,
            "classes": ["sky", "cloud"],
            "normalization_mean": list(norm_mean),
            "normalization_std": list(norm_std),
            "model_state_dict": model.state_dict(),
            "epoch": epoch,
            "best_epoch": best_epoch,
            "best_val_miou": float(best_val_miou),
            "best_val_dice": float(best_val_dice),
        }
        torch.save(ckpt, last_path)
        if improved:
            torch.save(ckpt, best_path)

        LOGGER.info(
            "Epoch %02d/%02d (%.1fs) | tr_loss=%.4f | val_loss=%.4f mIoU=%.2f%% (day=%.2f%% night=%.2f%%) dice=%.2f%% %s",
            epoch, args.epochs, row["epoch_seconds"], tr_loss, val_res["loss"],
            val_miou * 100, row["val_day_miou"] * 100, row["val_night_miou"] * 100,
            val_dice * 100, "★ BEST" if improved else "",
        )
        if no_imp >= args.patience:
            LOGGER.info("Early stopping after %d epochs without val mIoU improvement.", args.patience)
            break

    elapsed = time.perf_counter() - t0
    best_ckpt = torch.load(best_path, map_location=device, weights_only=False)
    model.load_state_dict(best_ckpt["model_state_dict"])

    test_std = evaluate_loader(model, test_loader, device, use_bf16, tta_hflip=False)
    test_tta = evaluate_loader(model, test_loader, device, use_bf16, tta_hflip=True)
    LOGGER.info(
        "TEST (H-Flip TTA): mIoU=%.2f%% (day=%.2f%% night=%.2f%%) | dice=%.2f%% | acc=%.2f%% | brier=%.4f",
        test_tta["overall"]["miou"] * 100,
        (test_tta["day"]["miou"] if test_tta["day"] else 0.0) * 100,
        (test_tta["night"]["miou"] if test_tta["night"] else 0.0) * 100,
        test_tta["overall"]["dice"] * 100,
        test_tta["overall"]["pixel_acc"] * 100,
        test_tta["overall"]["brier"],
    )

    golden_transfer = evaluate_ccsn_golden_transfer(
        model, args.golden_dir, args.taxonomy, args.img_size, norm_mean, norm_std, device, use_bf16,
        args.report_dir / "ccsn_golden_transfer.png",
    )
    LOGGER.info(
        "ZERO-SHOT TRANSFER ON 33 GOLDEN CCSN MASKS: mIoU=%.2f%% | cloud_IoU=%.2f%% | sky_IoU=%.2f%% | dice=%.2f%% | acc=%.2f%%",
        golden_transfer.get("miou", 0.0) * 100,
        golden_transfer.get("cloud_iou", 0.0) * 100,
        golden_transfer.get("sky_iou", 0.0) * 100,
        golden_transfer.get("dice", 0.0) * 100,
        golden_transfer.get("pixel_acc", 0.0) * 100,
    )

    plot_curves(history, args.report_dir / "training_curves.png", args.encoder)
    plot_swim_test_overlays(splits["test"], test_tta["_samples_vis"], args.report_dir / "swim_test_overlays.png")

    def _strip(d: dict[str, Any]) -> dict[str, Any]:
        return {k: v for k, v in d.items() if not k.startswith("_")}

    device_name = torch.cuda.get_device_name(0) if device.type == "cuda" else "CPU"
    report = {
        "generated_at_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "model": {
            "architecture": "ConvNeXtFPN",
            "encoder_name": args.encoder,
            "fpn_dim": args.fpn_dim,
            "img_size": args.img_size,
            "checkpoint_path": best_path.as_posix(),
            "last_checkpoint_path": last_path.as_posix(),
            "best_epoch": best_epoch,
            "best_val_miou": round(float(best_val_miou), 4),
            "best_val_dice": round(float(best_val_dice), 4),
            "train_elapsed_seconds": round(elapsed, 2),
            "device": device_name,
        },
        "split_summary": manifest["counts"],
        "unique_dates": manifest["unique_dates"],
        "history": history,
        "test_metrics_single_view": _strip(test_std),
        "test_metrics_hflip_tta": _strip(test_tta),
        "ccsn_golden_zero_shot_transfer": golden_transfer,
    }
    (args.report_dir / "evaluation_report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    (args.model_dir / "metadata.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    write_report_md(report, args.report_dir / "evaluation_report.md")
    LOGGER.info("Saved sky/cloud weights to %s and reports to %s", best_path, args.report_dir)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

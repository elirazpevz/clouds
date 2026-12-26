#!/usr/bin/env python3
"""Train and evaluate an 11-class CCSN cloud classifier with leak-free deduplication.

Features:
  - Uses `src/data/datasets.py` as the single source of truth (CCSN only, GCD skipped,
    33 manually segmented golden images held out by exact MD5).
  - Additionally removes hidden visual-duplicate leaks against the golden set and
    cross-class visual-duplicate conflicts (dHash <= 6 & 64x64 pixel MAE < 5.0), and
    deduplicates same-class visual duplicates (keeping 400x400 over 256x256).
  - Uses stratified 70/15/15 train/val/test split saved to `reports/classifier/split_manifest.json`.
  - Mitigates CCSN's 256x256-vs-400x400 resolution shortcut by training at native 256x256
    with RandomResizedCrop, mild blur, HorizontalFlip, and subtle lighting jitter.
  - Fine-tunes a pretrained `timm` backbone with bf16 AMP on CUDA, differential LR,
    warmup + cosine schedule, sqrt-damped class weights, and label smoothing.
  - Saves `best_model.pt`, `last_model.pt`, and `metadata.json` locally under
    `models/ccsn_classifier/` (plus full evaluation plots and reports in `reports/classifier/`).
"""

from __future__ import annotations

import argparse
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
import matplotlib.pyplot as plt
import numpy as np
import timm
import torch
import torch.nn as nn
from PIL import Image
from sklearn.metrics import (
    accuracy_score,
    classification_report,
    confusion_matrix,
    f1_score,
    precision_recall_fscore_support,
)
from sklearn.model_selection import StratifiedShuffleSplit
from timm.data import Mixup
from timm.loss import SoftTargetCrossEntropy
from timm.utils import ModelEmaV2
from torch.utils.data import DataLoader, Dataset
from torchvision import transforms

from src.data import GoldenDataset, ImageRecord, load_datasets

LOGGER = logging.getLogger("ccsn_train")

DHASH_THRESHOLD = 6
VISUAL_DUP_MAE_THRESHOLD = 5.0


# ---------------------------------------------------------------------------
# Reproducibility
# ---------------------------------------------------------------------------


def seed_everything(seed: int) -> None:
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)
    torch.cuda.manual_seed_all(seed)


# ---------------------------------------------------------------------------
# Visual Hashing & Leak-Free Split Construction
# ---------------------------------------------------------------------------


def _dhash_and_thumb64(path: Path) -> tuple[int, np.ndarray, tuple[int, int]]:
    with Image.open(path) as im:
        rgb = im.convert("RGB")
        size = rgb.size
        gray = np.asarray(rgb.convert("L").resize((9, 8), Image.Resampling.BILINEAR), dtype=np.int16)
        bits = (gray[:, 1:] > gray[:, :-1]).ravel()
        h = 0
        for b in bits:
            h = (h << 1) | int(b)
        thumb = np.asarray(rgb.resize((64, 64), Image.Resampling.BILINEAR), dtype=np.float32)
        return h, thumb, size


def build_clean_split(
    train_records: list[ImageRecord],
    golden: GoldenDataset,
    class_names: list[str],
    seed: int = 42,
    val_frac: float = 0.15,
    test_frac: float = 0.15,
    dhash_threshold: int = DHASH_THRESHOLD,
    mae_threshold: float = VISUAL_DUP_MAE_THRESHOLD,
) -> tuple[dict[str, list[dict[str, Any]]], dict[str, Any]]:
    """Build a strictly clean, deduplicated, leak-free stratified split."""
    LOGGER.info("Hashing %d CCSN + %d golden images for leak-free split...", len(train_records), len(golden.samples))
    popcnt = np.array([bin(i).count("1") for i in range(256)], dtype=np.uint8)

    # Hash golden images
    g_hashes = []
    g_thumbs = []
    g_names = []
    for s in golden.samples:
        h, th, _ = _dhash_and_thumb64(s.path)
        g_hashes.append(h)
        g_thumbs.append(th)
        g_names.append(s.image_name)

    g_bmat = np.array(g_hashes, dtype=np.uint64).view(np.uint8).reshape(len(g_hashes), 8) if g_hashes else None
    g_arr = np.stack(g_thumbs) if g_thumbs else None

    # Filter out any CCSN image that visually duplicates a golden sample
    golden_visual_leaks: list[dict[str, Any]] = []
    kept_after_golden: list[ImageRecord] = []
    kept_hashes: list[int] = []
    kept_thumbs: list[np.ndarray] = []
    kept_sizes: list[tuple[int, int]] = []

    for rec in train_records:
        h, th, sz = _dhash_and_thumb64(rec.path)
        is_golden_leak = False
        if g_bmat is not None and g_arr is not None:
            hb = np.array([h], dtype=np.uint64).view(np.uint8)
            dists = popcnt[np.bitwise_xor(hb, g_bmat)].sum(axis=1)
            for idx in np.nonzero(dists <= dhash_threshold)[0].tolist():
                mae = float(np.abs(th - g_arr[idx]).mean())
                if mae < mae_threshold:
                    golden_visual_leaks.append(
                        {
                            "path": rec.rel_path,
                            "label": rec.raw_label,
                            "matches_golden": g_names[idx],
                            "mae_64": round(mae, 3),
                        }
                    )
                    is_golden_leak = True
                    break
        if not is_golden_leak:
            kept_after_golden.append(rec)
            kept_hashes.append(h)
            kept_thumbs.append(th)
            kept_sizes.append(sz)

    # Cluster visual duplicates among remaining CCSN images
    n = len(kept_after_golden)
    bmat = np.array(kept_hashes, dtype=np.uint64).view(np.uint8).reshape(n, 8)
    thumbs = np.stack(kept_thumbs)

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
        dists = popcnt[np.bitwise_xor(bmat[i], bmat[i + 1 :])].sum(axis=1)
        for off in np.nonzero(dists <= dhash_threshold)[0].tolist():
            j = i + 1 + off
            if (
                kept_after_golden[i].md5 == kept_after_golden[j].md5
                or float(np.abs(thumbs[i] - thumbs[j]).mean()) < mae_threshold
            ):
                union(i, j)

    clusters: dict[int, list[int]] = defaultdict(list)
    for i in range(n):
        clusters[find(i)].append(i)

    class_to_idx = {c: idx for idx, c in enumerate(class_names)}
    clean_items: list[dict[str, Any]] = []
    dropped_conflicts: list[dict[str, Any]] = []
    dropped_same_class_dups: list[dict[str, Any]] = []

    for members in clusters.values():
        labels = sorted({kept_after_golden[i].raw_label for i in members})
        if len(labels) > 1:
            dropped_conflicts.append(
                {
                    "labels": labels,
                    "files": [
                        {"path": kept_after_golden[i].rel_path, "label": kept_after_golden[i].raw_label}
                        for i in members
                    ],
                }
            )
            continue

        # Sort so highest resolution (e.g. 400x400 before 256x256) and deterministic path win
        members_sorted = sorted(
            members,
            key=lambda i: (-kept_sizes[i][0] * kept_sizes[i][1], kept_after_golden[i].rel_path),
        )
        canonical_idx = members_sorted[0]
        rec = kept_after_golden[canonical_idx]
        w, h = kept_sizes[canonical_idx]
        clean_items.append(
            {
                "path": rec.rel_path,
                "abs_path": rec.path.as_posix(),
                "label": rec.raw_label,
                "class_idx": class_to_idx[rec.raw_label],
                "md5": rec.md5,
                "width": w,
                "height": h,
            }
        )
        for dup_idx in members_sorted[1:]:
            drec = kept_after_golden[dup_idx]
            dropped_same_class_dups.append(
                {"path": drec.rel_path, "label": drec.raw_label, "kept_path": rec.rel_path}
            )

    clean_items.sort(key=lambda x: x["path"])
    y = np.array([item["class_idx"] for item in clean_items])

    holdout_frac = val_frac + test_frac
    sss1 = StratifiedShuffleSplit(n_splits=1, test_size=holdout_frac, random_state=seed)
    train_idx, temp_idx = next(sss1.split(np.zeros(len(clean_items)), y))

    rel_test = test_frac / holdout_frac
    y_temp = y[temp_idx]
    sss2 = StratifiedShuffleSplit(n_splits=1, test_size=rel_test, random_state=seed)
    val_sub, test_sub = next(sss2.split(np.zeros(len(temp_idx)), y_temp))
    val_idx = temp_idx[val_sub]
    test_idx = temp_idx[test_sub]

    splits = {
        "train": [clean_items[int(i)] for i in sorted(train_idx)],
        "val": [clean_items[int(i)] for i in sorted(val_idx)],
        "test": [clean_items[int(i)] for i in sorted(test_idx)],
    }

    # Final safety assertions: zero MD5 overlap across splits and golden
    md5_train = {x["md5"] for x in splits["train"]}
    md5_val = {x["md5"] for x in splits["val"]}
    md5_test = {x["md5"] for x in splits["test"]}
    md5_gold = {s.md5 for s in golden.samples}
    assert md5_train.isdisjoint(md5_val), "MD5 leak between train and val!"
    assert md5_train.isdisjoint(md5_test), "MD5 leak between train and test!"
    assert md5_val.isdisjoint(md5_test), "MD5 leak between val and test!"
    assert (md5_train | md5_val | md5_test).isdisjoint(md5_gold), "MD5 leak with golden set!"

    manifest = {
        "seed": seed,
        "dhash_threshold": dhash_threshold,
        "mae_threshold": mae_threshold,
        "class_names": class_names,
        "counts": {
            "raw_ccsn_pool_before_dedup": len(train_records),
            "dropped_golden_visual_leaks": len(golden_visual_leaks),
            "dropped_conflict_clusters": len(dropped_conflicts),
            "dropped_conflict_images": sum(len(c["files"]) for c in dropped_conflicts),
            "dropped_same_class_duplicates": len(dropped_same_class_dups),
            "clean_total": len(clean_items),
            "train": len(splits["train"]),
            "val": len(splits["val"]),
            "test": len(splits["test"]),
        },
        "per_class_counts": {
            c: {
                sp: int(sum(1 for x in splits[sp] if x["label"] == c))
                for sp in ("train", "val", "test")
            }
            for c in class_names
        },
        "golden_visual_leaks_removed": golden_visual_leaks,
        "dropped_conflict_clusters": dropped_conflicts,
        "dropped_same_class_duplicates": dropped_same_class_dups,
        "splits": {
            sp: [{k: v for k, v in item.items() if k != "abs_path"} for item in items]
            for sp, items in splits.items()
        },
    }
    LOGGER.info(
        "Clean split ready -> train=%d, val=%d, test=%d (dropped: %d golden leaks, %d conflict imgs, %d same-cls dups)",
        len(splits["train"]),
        len(splits["val"]),
        len(splits["test"]),
        len(golden_visual_leaks),
        manifest["counts"]["dropped_conflict_images"],
        len(dropped_same_class_dups),
    )
    return splits, manifest


# ---------------------------------------------------------------------------
# Dataset & Transforms
# ---------------------------------------------------------------------------


class CCSNDataset(Dataset):
    """CCSN image dataset with optional in-RAM RGB caching (fast + zero spawn overhead)."""

    def __init__(
        self,
        items: list[dict[str, Any]],
        transform: transforms.Compose,
        data_dir: Path,
        cache_in_ram: bool = True,
    ):
        self.items = items
        self.transform = transform
        self.data_dir = data_dir
        self._cache: list[Image.Image] | None = None
        if cache_in_ram:
            cached: list[Image.Image] = []
            for item in items:
                path = Path(item.get("abs_path") or (self.data_dir / item["path"]))
                with Image.open(path) as img:
                    cached.append(img.convert("RGB").copy())
            self._cache = cached

    def __len__(self) -> int:
        return len(self.items)

    def __getitem__(self, idx: int):
        item = self.items[idx]
        if self._cache is not None:
            rgb = self._cache[idx]
        else:
            path = Path(item.get("abs_path") or (self.data_dir / item["path"]))
            with Image.open(path) as img:
                rgb = img.convert("RGB")
        tensor = self.transform(rgb)
        return tensor, int(item["class_idx"]), item["path"]


def build_transforms(img_size: int, mean: tuple[float, ...], std: tuple[float, ...]):
    train_tf = transforms.Compose(
        [
            transforms.RandomResizedCrop(
                (img_size, img_size),
                scale=(0.72, 1.0),
                ratio=(0.85, 1.15),
                interpolation=transforms.InterpolationMode.BICUBIC,
            ),
            transforms.RandomHorizontalFlip(p=0.5),
            transforms.ColorJitter(brightness=0.15, contrast=0.15, saturation=0.10, hue=0.02),
            transforms.RandomApply([transforms.GaussianBlur(kernel_size=3, sigma=(0.1, 0.8))], p=0.15),
            transforms.ToTensor(),
            transforms.Normalize(mean=mean, std=std),
            transforms.RandomErasing(p=0.10, scale=(0.02, 0.08), value="random"),
        ]
    )
    eval_tf = transforms.Compose(
        [
            transforms.Resize((img_size, img_size), interpolation=transforms.InterpolationMode.BICUBIC),
            transforms.ToTensor(),
            transforms.Normalize(mean=mean, std=std),
        ]
    )
    return train_tf, eval_tf


# ---------------------------------------------------------------------------
# Training & Evaluation Loops
# ---------------------------------------------------------------------------


def build_optimizer(
    model: nn.Module,
    backbone_lr: float,
    head_lr: float,
    weight_decay: float,
) -> torch.optim.Optimizer:
    classifier_params = []
    backbone_params = []
    head_ids = {id(p) for p in model.get_classifier().parameters()} if hasattr(model, "get_classifier") else set()
    for name, param in model.named_parameters():
        if not param.requires_grad:
            continue
        if id(param) in head_ids or name.startswith(("head.", "fc.", "classifier.")):
            classifier_params.append(param)
        else:
            backbone_params.append(param)

    param_groups = []
    if backbone_params:
        param_groups.append({"params": backbone_params, "lr": backbone_lr, "weight_decay": weight_decay})
    if classifier_params:
        param_groups.append({"params": classifier_params, "lr": head_lr, "weight_decay": weight_decay})
    return torch.optim.AdamW(param_groups)


def get_cosine_lr_factor(epoch: int, total_epochs: int, warmup_epochs: int, min_factor: float = 0.01) -> float:
    if epoch < warmup_epochs:
        return float(epoch + 1) / float(max(1, warmup_epochs))
    progress = float(epoch - warmup_epochs) / float(max(1, total_epochs - warmup_epochs))
    cosine = 0.5 * (1.0 + math.cos(math.pi * progress))
    return min_factor + (1.0 - min_factor) * cosine


def train_one_epoch(
    model: nn.Module,
    loader: DataLoader,
    criterion: nn.Module,
    optimizer: torch.optim.Optimizer,
    device: torch.device,
    use_bf16: bool,
    mixup_fn: Mixup | None = None,
    model_ema: ModelEmaV2 | None = None,
) -> tuple[float, float, float]:
    model.train()
    total_loss = 0.0
    all_preds: list[int] = []
    all_targets: list[int] = []

    for x, y, _ in loader:
        x = x.to(device, non_blocking=True)
        y_orig = y.to(device, non_blocking=True)
        y_target = y_orig
        if mixup_fn is not None:
            if x.size(0) % 2 == 1:
                x = x[:-1]
                y_orig = y_orig[:-1]
            if x.size(0) < 2:
                continue
            x, y_target = mixup_fn(x, y_orig)

        optimizer.zero_grad(set_to_none=True)

        with torch.amp.autocast(device_type=device.type, dtype=torch.bfloat16, enabled=use_bf16):
            logits = model(x)
            loss = criterion(logits, y_target)

        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), max_norm=1.0)
        optimizer.step()
        if model_ema is not None:
            model_ema.update(model)

        total_loss += float(loss.item()) * x.size(0)
        all_preds.extend(logits.argmax(dim=-1).cpu().tolist())
        all_targets.extend(y_orig.cpu().tolist())

    n = len(all_targets)
    avg_loss = total_loss / max(1, n)
    acc = accuracy_score(all_targets, all_preds)
    macro_f1 = f1_score(all_targets, all_preds, average="macro", zero_division=0)
    return avg_loss, float(acc), float(macro_f1)


@torch.no_grad()
def evaluate(
    model: nn.Module,
    loader: DataLoader,
    criterion: nn.Module,
    device: torch.device,
    use_bf16: bool,
    tta_hflip: bool = False,
) -> dict[str, Any]:
    model.eval()
    total_loss = 0.0
    all_probs: list[np.ndarray] = []
    all_targets: list[int] = []
    all_paths: list[str] = []

    for x, y, paths in loader:
        x = x.to(device, non_blocking=True)
        y = y.to(device, non_blocking=True)
        with torch.amp.autocast(device_type=device.type, dtype=torch.bfloat16, enabled=use_bf16):
            logits = model(x)
            if tta_hflip:
                logits_flip = model(torch.flip(x, dims=[3]))
                logits = 0.5 * (logits + logits_flip)
            loss = criterion(logits, y)

        probs = torch.softmax(logits.float(), dim=-1).cpu().numpy()
        total_loss += float(loss.item()) * x.size(0)
        all_probs.append(probs)
        all_targets.extend(y.cpu().tolist())
        all_paths.extend(paths)

    probs_arr = np.concatenate(all_probs, axis=0)
    targets_arr = np.asarray(all_targets, dtype=np.int64)
    preds_arr = probs_arr.argmax(axis=1)

    # Top-3 accuracy
    top3_idx = np.argsort(-probs_arr, axis=1)[:, :3]
    top3_acc = float(np.mean([t in top3_idx[i] for i, t in enumerate(targets_arr)]))

    return {
        "loss": total_loss / max(1, len(targets_arr)),
        "accuracy": float(accuracy_score(targets_arr, preds_arr)),
        "top3_accuracy": top3_acc,
        "macro_f1": float(f1_score(targets_arr, preds_arr, average="macro", zero_division=0)),
        "weighted_f1": float(f1_score(targets_arr, preds_arr, average="weighted", zero_division=0)),
        "probs": probs_arr,
        "preds": preds_arr,
        "targets": targets_arr,
        "paths": all_paths,
    }


# ---------------------------------------------------------------------------
# Visualization & Reporting
# ---------------------------------------------------------------------------


def plot_training_curves(history: list[dict[str, Any]], output_path: Path, model_name: str) -> None:
    epochs = [h["epoch"] for h in history]
    fig, axes = plt.subplots(1, 3, figsize=(15.5, 4.6), constrained_layout=True)

    axes[0].plot(epochs, [h["train_loss"] for h in history], label="Train Loss", linewidth=2.0, color="#2b6cb0")
    axes[0].plot(epochs, [h["val_loss"] for h in history], label="Val Loss", linewidth=2.0, color="#dd6b20")
    axes[0].set_title("Cross-Entropy Loss", fontweight="bold")
    axes[0].set_xlabel("Epoch")
    axes[0].set_ylabel("Loss")
    axes[0].legend()
    axes[0].grid(True, linestyle="--", alpha=0.35)

    axes[1].plot(epochs, [h["train_acc"] * 100 for h in history], label="Train Acc", linewidth=2.0, color="#2b6cb0")
    axes[1].plot(epochs, [h["val_acc"] * 100 for h in history], label="Val Acc", linewidth=2.0, color="#dd6b20")
    axes[1].set_title("Top-1 Accuracy (%)", fontweight="bold")
    axes[1].set_xlabel("Epoch")
    axes[1].set_ylabel("Accuracy (%)")
    axes[1].legend()
    axes[1].grid(True, linestyle="--", alpha=0.35)

    axes[2].plot(epochs, [h["train_macro_f1"] * 100 for h in history], label="Train Macro-F1", linewidth=2.0, color="#2b6cb0")
    axes[2].plot(epochs, [h["val_macro_f1"] * 100 for h in history], label="Val Macro-F1", linewidth=2.0, color="#2f855a")
    best_ep = max(history, key=lambda h: h["val_macro_f1"])
    axes[2].axvline(best_ep["epoch"], color="#c53030", linestyle=":", label=f"Best ep {best_ep['epoch']} ({best_ep['val_macro_f1']*100:.1f}%)")
    axes[2].set_title("Macro-F1 (%)", fontweight="bold")
    axes[2].set_xlabel("Epoch")
    axes[2].set_ylabel("Macro-F1 (%)")
    axes[2].legend()
    axes[2].grid(True, linestyle="--", alpha=0.35)

    for ax in axes:
        ax.spines["top"].set_visible(False)
        ax.spines["right"].set_visible(False)

    fig.suptitle(f"CCSN 11-Class Classifier Training Curves — {model_name}", fontsize=13, fontweight="bold")
    fig.savefig(output_path, dpi=150)
    plt.close(fig)


def plot_confusion_matrices(
    targets: np.ndarray,
    preds: np.ndarray,
    class_names: list[str],
    output_path: Path,
    title_suffix: str,
) -> None:
    cm = confusion_matrix(targets, preds, labels=list(range(len(class_names))))
    cm_norm = cm.astype(np.float64) / np.maximum(cm.sum(axis=1, keepdims=True), 1.0)

    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(15.5, 6.8), constrained_layout=True)
    for ax, mat, fmt, title in [
        (ax1, cm, "d", "Counts"),
        (ax2, cm_norm, ".2f", "Row-Normalized (Recall)"),
    ]:
        im = ax.imshow(mat, cmap="Blues", vmin=0, vmax=cm.max() if fmt == "d" else 1.0)
        fig.colorbar(im, ax=ax, fraction=0.046, pad=0.04)
        ax.set_xticks(range(len(class_names)))
        ax.set_yticks(range(len(class_names)))
        ax.set_xticklabels(class_names, rotation=35, ha="right", fontsize=9.5)
        ax.set_yticklabels(class_names, fontsize=9.5)
        ax.set_xlabel("Predicted Class")
        ax.set_ylabel("True Class")
        ax.set_title(title, fontsize=11.5, fontweight="bold")
        thresh = (cm.max() if fmt == "d" else 1.0) * 0.5
        for i in range(mat.shape[0]):
            for j in range(mat.shape[1]):
                val = mat[i, j]
                txt = f"{val:{fmt}}" if (fmt == "d" and val > 0) or (fmt != "d" and val >= 0.01) else ""
                if txt:
                    ax.text(
                        j, i, txt,
                        ha="center", va="center",
                        fontsize=8.0,
                        color="white" if val > thresh else "#1a202c",
                    )

    fig.suptitle(f"CCSN 11-Class Test Confusion Matrix — {title_suffix}", fontsize=13, fontweight="bold")
    fig.savefig(output_path, dpi=150)
    plt.close(fig)


def plot_per_class_metrics(
    targets: np.ndarray,
    preds: np.ndarray,
    class_names: list[str],
    output_path: Path,
    title_suffix: str,
) -> None:
    prec, rec, f1, sup = precision_recall_fscore_support(
        targets, preds, labels=list(range(len(class_names))), zero_division=0
    )
    x = np.arange(len(class_names))
    fig, ax = plt.subplots(figsize=(13.5, 5.4), constrained_layout=True)
    ax.bar(x - 0.25, prec * 100, width=0.25, label="Precision", color="#3182ce", zorder=3)
    ax.bar(x, rec * 100, width=0.25, label="Recall", color="#dd6b20", zorder=3)
    ax.bar(x + 0.25, f1 * 100, width=0.25, label="F1-Score", color="#2f855a", zorder=3)
    ax.set_xticks(x)
    ax.set_xticklabels([f"{c}\n(n={int(n)})" for c, n in zip(class_names, sup)], fontsize=9.2)
    ax.set_ylim(0, 108)
    ax.set_ylabel("Score (%)")
    ax.set_title(f"Per-Class Test Metrics — {title_suffix}", fontsize=12.5, fontweight="bold")
    ax.legend(frameon=True, loc="lower right")
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    ax.grid(axis="y", linestyle="--", alpha=0.35, zorder=0)
    for i, fv in enumerate(f1):
        ax.text(x[i] + 0.25, fv * 100 + 1.2, f"{fv*100:.0f}", ha="center", va="bottom", fontsize=7.8, fontweight="bold")
    fig.savefig(output_path, dpi=150)
    plt.close(fig)


def plot_misclassified_grid(
    data_dir: Path,
    eval_res: dict[str, Any],
    class_names: list[str],
    output_path: Path,
    max_items: int = 16,
) -> str | None:
    wrong = []
    for path, t, p, probs in zip(
        eval_res["paths"], eval_res["targets"], eval_res["preds"], eval_res["probs"]
    ):
        if t != p:
            wrong.append((float(probs[p]), float(probs[t]), path, int(t), int(p)))
    if not wrong:
        return None
    wrong.sort(reverse=True)
    chosen = wrong[:max_items]

    ncols = 4
    nrows = math.ceil(len(chosen) / ncols)
    fig, axes = plt.subplots(nrows, ncols, figsize=(ncols * 3.1, nrows * 3.25), constrained_layout=True)
    axes_flat = np.atleast_1d(axes).ravel()
    for ax, (p_pred, p_true, rel_path, t, p) in zip(axes_flat, chosen):
        with Image.open(data_dir / rel_path) as img:
            ax.imshow(img.convert("RGB"))
        ax.set_title(
            f"True: {class_names[t]} ({p_true*100:.0f}%)\nPred: {class_names[p]} ({p_pred*100:.0f}%) | {Path(rel_path).name}",
            fontsize=8.0,
            color="#c53030",
            pad=3,
        )
        ax.axis("off")
    for ax in axes_flat[len(chosen) :]:
        ax.axis("off")

    fig.suptitle(
        f"Highest-Confidence Test Misclassifications (showing {len(chosen)} of {len(wrong)} errors)",
        fontsize=12.5,
        fontweight="bold",
    )
    fig.savefig(output_path, dpi=140)
    plt.close(fig)
    return output_path.name


def write_eval_markdown(
    report: dict[str, Any],
    output_path: Path,
) -> None:
    m = report["model"]
    sp = report["split_summary"]
    std = report["test_metrics_single_view"]
    tta = report["test_metrics_hflip_tta"]
    cls_rows = report["per_class_test_metrics_tta"]

    lines = [
        "# CCSN 11-Class Cloud Classifier — Evaluation Report",
        "",
        f"- **Generated (UTC):** `{report['generated_at_utc']}`",
        f"- **Model Architecture:** `{m['model_name']}` (Image size: `{m['img_size']}x{m['img_size']}`)",
        f"- **Saved Weights:** `{m['checkpoint_path']}`",
        f"- **Best Epoch:** `{m['best_epoch']}` (Val Acc: `{m['best_val_acc']*100:.2f}%`, Val Macro-F1: `{m['best_val_macro_f1']*100:.2f}%`)",
        f"- **Training Time:** `{m['train_elapsed_seconds']:.1f}s` on `{m['device']}`",
        f"- **Output Classes (11 CCSN cloud types only):** {', '.join(f'`{c}`' for c in m['class_names'])}",
        "",
        "## 1. Clean Leak-Free Split Summary",
        "",
        "| Split / Exclusion | Count |",
        "| --- | ---: |",
        f"| Raw CCSN pool (before dedup, 33 golden MD5 already excluded) | {sp['raw_ccsn_pool_before_dedup']:,} |",
        f"| Hidden golden visual-duplicate leaks removed | {sp['dropped_golden_visual_leaks']:,} |",
        f"| Cross-class visual-duplicate conflict images removed | {sp['dropped_conflict_images']:,} ({sp['dropped_conflict_clusters']} clusters) |",
        f"| Redundant same-class duplicate images removed | {sp['dropped_same_class_duplicates']:,} |",
        f"| **Train / Val / Test (clean, leak-free)** | **{sp['train']:,} / {sp['val']:,} / {sp['test']:,}** |",
        "",
        "## 2. Held-Out Test Set Performance",
        "",
        "| Evaluation Mode | Top-1 Acc | Top-3 Acc | Macro-F1 | Weighted-F1 | Loss |",
        "| --- | ---: | ---: | ---: | ---: | ---: |",
        f"| Single-view | {std['accuracy']*100:.2f}% | {std['top3_accuracy']*100:.2f}% | {std['macro_f1']*100:.2f}% | {std['weighted_f1']*100:.2f}% | {std['loss']:.4f} |",
        f"| **H-Flip TTA** | **{tta['accuracy']*100:.2f}%** | **{tta['top3_accuracy']*100:.2f}%** | **{tta['macro_f1']*100:.2f}%** | **{tta['weighted_f1']*100:.2f}%** | {tta['loss']:.4f} |",
        "",
        "### Per-Class Test Metrics (H-Flip TTA)",
        "",
        "| Class | Tax ID | Support | Precision | Recall | F1-Score |",
        "| --- | ---: | ---: | ---: | ---: | ---: |",
    ]
    for r in cls_rows:
        lines.append(
            f"| `{r['class']}` | {r['taxonomy_id']} | {r['support']} "
            f"| {r['precision']*100:.2f}% | {r['recall']*100:.2f}% | {r['f1']*100:.2f}% |"
        )
    lines.extend(
        [
            "",
            "## 3. Diagnostic Plots",
            "",
            "![Training Curves](training_curves.png)",
            "",
            "![Confusion Matrix](confusion_matrix_test.png)",
            "",
            "![Per-Class Metrics](per_class_metrics_test.png)",
            "",
        ]
    )
    if report["artifacts"].get("misclassified_grid"):
        lines.append(f"![Misclassified Test Samples]({report['artifacts']['misclassified_grid']})")
        lines.append("")
    output_path.write_text("\n".join(lines), encoding="utf-8")


# ---------------------------------------------------------------------------
# Main Pipeline
# ---------------------------------------------------------------------------


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Train and evaluate an 11-class CCSN cloud classifier.")
    parser.add_argument("--data-dir", type=Path, default=Path("data/raw"))
    parser.add_argument("--golden-dir", type=Path, default=Path("data/raw/golden"))
    parser.add_argument("--taxonomy", type=Path, default=Path("configs/taxonomy.yaml"))
    parser.add_argument("--model-dir", type=Path, default=Path("models/ccsn_classifier"))
    parser.add_argument("--report-dir", type=Path, default=Path("reports/classifier"))
    parser.add_argument("--model", type=str, default="convnext_small.fb_in22k_ft_in1k")
    parser.add_argument("--img-size", type=int, default=256)
    parser.add_argument("--epochs", type=int, default=30)
    parser.add_argument("--warmup-epochs", type=int, default=3)
    parser.add_argument("--patience", type=int, default=8)
    parser.add_argument("--batch-size", type=int, default=32)
    parser.add_argument("--lr", type=float, default=1e-4, help="Backbone learning rate.")
    parser.add_argument("--head-lr", type=float, default=5e-4, help="Classifier head learning rate.")
    parser.add_argument("--weight-decay", type=float, default=0.05)
    parser.add_argument("--drop-path", type=float, default=0.35)
    parser.add_argument("--drop-rate", type=float, default=0.2, help="Classifier head dropout rate.")
    parser.add_argument("--label-smoothing", type=float, default=0.1)
    parser.add_argument("--mixup", type=float, default=0.0, help="Mixup alpha (0 disables Mixup).")
    parser.add_argument("--cutmix", type=float, default=0.0, help="CutMix alpha (0 disables CutMix).")
    parser.add_argument("--mixup-prob", type=float, default=0.6)
    parser.add_argument("--use-ema", action="store_true", help="Track exponential moving average of model weights.")
    parser.add_argument("--ema-decay", type=float, default=0.996)
    parser.add_argument("--split-manifest", type=Path, default=None, help="Reuse an existing split_manifest.json.")
    parser.add_argument("--no-cache", action="store_true", help="Disable in-RAM RGB image caching.")
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--num-workers", type=int, default=0)
    parser.add_argument("--no-class-weights", action="store_true")
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s", datefmt="%H:%M:%S")
    args = parse_args(argv)
    seed_everything(args.seed)

    args.model_dir.mkdir(parents=True, exist_ok=True)
    args.report_dir.mkdir(parents=True, exist_ok=True)

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    use_bf16 = device.type == "cuda" and torch.cuda.is_bf16_supported()
    LOGGER.info("Device: %s (bf16 AMP: %s)", torch.cuda.get_device_name(0) if device.type == "cuda" else "CPU", use_bf16)

    # 1. Load datasets via shared single-source-of-truth loader
    taxonomy, train_pool, golden = load_datasets(
        data_dir=args.data_dir,
        taxonomy_path=args.taxonomy,
        golden_dir=args.golden_dir,
    )
    ccsn_map = taxonomy.mapping["ccsn"]
    class_names = [k for k, _ in sorted(ccsn_map.items(), key=lambda kv: kv[1])]
    class_to_idx = {c: i for i, c in enumerate(class_names)}
    idx_to_tax_id = {i: int(ccsn_map[c]) for i, c in enumerate(class_names)}

    # 2. Reuse locked clean split manifest if provided, otherwise build & save it
    manifest_path = args.report_dir / "split_manifest.json"
    if args.split_manifest is not None and args.split_manifest.is_file():
        LOGGER.info("Reusing locked split manifest: %s", args.split_manifest)
        manifest = json.loads(args.split_manifest.read_text(encoding="utf-8"))
        splits = manifest["splits"]
        if args.split_manifest.resolve() != manifest_path.resolve():
            manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    else:
        splits, manifest = build_clean_split(
            train_pool.records,
            golden,
            class_names=class_names,
            seed=args.seed,
        )
        manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")

    # 3. Build model and resolve pretrained normalization
    LOGGER.info(
        "Creating timm model: %s (num_classes=%d, drop_path=%.2f, drop_rate=%.2f)",
        args.model, len(class_names), args.drop_path, args.drop_rate,
    )
    model = timm.create_model(
        args.model,
        pretrained=True,
        num_classes=len(class_names),
        drop_path_rate=args.drop_path,
        drop_rate=args.drop_rate,
    )
    data_cfg = timm.data.resolve_model_data_config(model)
    norm_mean = tuple(float(x) for x in data_cfg["mean"])
    norm_std = tuple(float(x) for x in data_cfg["std"])
    model.to(device)

    model_ema = ModelEmaV2(model, decay=args.ema_decay, device=device) if args.use_ema else None
    if model_ema is not None:
        LOGGER.info("Model EMA enabled (decay=%.4f)", args.ema_decay)

    cache_in_ram = not args.no_cache
    train_tf, eval_tf = build_transforms(args.img_size, norm_mean, norm_std)
    LOGGER.info("Loading train/val/test datasets (cache_in_ram=%s, num_workers=%d)...", cache_in_ram, args.num_workers)
    train_ds = CCSNDataset(splits["train"], train_tf, args.data_dir, cache_in_ram=cache_in_ram)
    val_ds = CCSNDataset(splits["val"], eval_tf, args.data_dir, cache_in_ram=cache_in_ram)
    test_ds = CCSNDataset(splits["test"], eval_tf, args.data_dir, cache_in_ram=cache_in_ram)

    pin = device.type == "cuda"
    train_loader = DataLoader(
        train_ds, batch_size=args.batch_size, shuffle=True,
        num_workers=args.num_workers, pin_memory=pin, drop_last=(args.mixup > 0 or args.cutmix > 0),
        persistent_workers=args.num_workers > 0,
    )
    val_loader = DataLoader(
        val_ds, batch_size=args.batch_size, shuffle=False,
        num_workers=args.num_workers, pin_memory=pin,
        persistent_workers=args.num_workers > 0,
    )
    test_loader = DataLoader(
        test_ds, batch_size=args.batch_size, shuffle=False,
        num_workers=0, pin_memory=pin,
    )

    # Sqrt-damped inverse-frequency class weights for gentle imbalance handling
    train_counts = Counter(x["class_idx"] for x in splits["train"])
    n_train = len(splits["train"])
    if args.no_class_weights:
        class_weights = None
    else:
        raw_w = np.array(
            [n_train / (len(class_names) * max(1, train_counts[i])) for i in range(len(class_names))],
            dtype=np.float32,
        )
        sqrt_w = np.sqrt(raw_w)
        sqrt_w = sqrt_w / sqrt_w.mean()
        class_weights = torch.tensor(sqrt_w, dtype=torch.float32, device=device)
        LOGGER.info("Using sqrt-damped class weights: %s", {c: round(float(w), 3) for c, w in zip(class_names, sqrt_w)})

    use_mixup = args.mixup > 0.0 or args.cutmix > 0.0
    mixup_fn = None
    if use_mixup:
        mixup_fn = Mixup(
            mixup_alpha=args.mixup,
            cutmix_alpha=args.cutmix,
            prob=args.mixup_prob,
            switch_prob=0.5,
            mode="batch",
            label_smoothing=args.label_smoothing,
            num_classes=len(class_names),
        )
        LOGGER.info("Mixup/CutMix enabled: mixup=%.2f, cutmix=%.2f, prob=%.2f", args.mixup, args.cutmix, args.mixup_prob)
        train_criterion: nn.Module = SoftTargetCrossEntropy()
    else:
        train_criterion = nn.CrossEntropyLoss(weight=class_weights, label_smoothing=args.label_smoothing)
    eval_criterion = nn.CrossEntropyLoss()

    optimizer = build_optimizer(model, backbone_lr=args.lr, head_lr=args.head_lr, weight_decay=args.weight_decay)
    base_lrs = [pg["lr"] for pg in optimizer.param_groups]

    # 4. Training loop with best-val-macro-F1 checkpointing
    best_path = args.model_dir / "best_model.pt"
    last_path = args.model_dir / "last_model.pt"
    history: list[dict[str, Any]] = []
    best_val_f1 = -1.0
    best_val_acc = 0.0
    best_epoch = 0
    epochs_no_improve = 0
    train_t0 = time.perf_counter()

    for epoch in range(1, args.epochs + 1):
        lr_mult = get_cosine_lr_factor(epoch - 1, args.epochs, args.warmup_epochs)
        for pg, blr in zip(optimizer.param_groups, base_lrs):
            pg["lr"] = blr * lr_mult

        ep_t0 = time.perf_counter()
        tr_loss, tr_acc, tr_f1 = train_one_epoch(
            model, train_loader, train_criterion, optimizer, device, use_bf16,
            mixup_fn=mixup_fn, model_ema=model_ema,
        )
        eval_model = model_ema.module if model_ema is not None else model
        val_res = evaluate(eval_model, val_loader, eval_criterion, device, use_bf16, tta_hflip=False)
        ep_sec = time.perf_counter() - ep_t0

        row = {
            "epoch": epoch,
            "lr_backbone": optimizer.param_groups[0]["lr"],
            "train_loss": round(tr_loss, 4),
            "train_acc": round(tr_acc, 4),
            "train_macro_f1": round(tr_f1, 4),
            "val_loss": round(val_res["loss"], 4),
            "val_acc": round(val_res["accuracy"], 4),
            "val_macro_f1": round(val_res["macro_f1"], 4),
            "epoch_seconds": round(ep_sec, 1),
        }
        history.append(row)

        improved = val_res["macro_f1"] > best_val_f1 + 1e-5
        if improved:
            best_val_f1 = val_res["macro_f1"]
            best_val_acc = val_res["accuracy"]
            best_epoch = epoch
            epochs_no_improve = 0
        else:
            epochs_no_improve += 1

        ckpt_payload = {
            "model_name": args.model,
            "img_size": args.img_size,
            "class_names": class_names,
            "class_to_idx": class_to_idx,
            "idx_to_taxonomy_id": idx_to_tax_id,
            "normalization_mean": list(norm_mean),
            "normalization_std": list(norm_std),
            "model_state_dict": eval_model.state_dict(),
            "epoch": epoch,
            "best_epoch": best_epoch,
            "best_val_macro_f1": float(best_val_f1),
            "best_val_acc": float(best_val_acc),
            "train_args": {k: str(v) if isinstance(v, Path) else v for k, v in vars(args).items()},
        }
        torch.save(ckpt_payload, last_path)
        if improved:
            torch.save(ckpt_payload, best_path)

        LOGGER.info(
            "Epoch %02d/%02d (%.1fs) | lr=%.2e | tr_loss=%.4f acc=%.2f%% f1=%.2f%% | val_loss=%.4f acc=%.2f%% f1=%.2f%% %s",
            epoch, args.epochs, ep_sec, row["lr_backbone"],
            tr_loss, tr_acc * 100, tr_f1 * 100,
            val_res["loss"], val_res["accuracy"] * 100, val_res["macro_f1"] * 100,
            "★ BEST" if improved else "",
        )

        if epochs_no_improve >= args.patience:
            LOGGER.info("Early stopping triggered after %d epochs without val Macro-F1 improvement.", args.patience)
            break

    train_elapsed = time.perf_counter() - train_t0
    LOGGER.info("Finished training in %.1fs. Best epoch=%d (val Macro-F1=%.2f%%, Acc=%.2f%%)", train_elapsed, best_epoch, best_val_f1 * 100, best_val_acc * 100)

    # 5. Load best local checkpoint and evaluate on untouched held-out test set
    best_ckpt = torch.load(best_path, map_location=device, weights_only=False)
    model.load_state_dict(best_ckpt["model_state_dict"])

    test_std = evaluate(model, test_loader, eval_criterion, device, use_bf16, tta_hflip=False)
    test_tta = evaluate(model, test_loader, eval_criterion, device, use_bf16, tta_hflip=True)

    LOGGER.info(
        "TEST (single-view): acc=%.2f%% | top3=%.2f%% | macro_f1=%.2f%% | weighted_f1=%.2f%%",
        test_std["accuracy"] * 100, test_std["top3_accuracy"] * 100,
        test_std["macro_f1"] * 100, test_std["weighted_f1"] * 100,
    )
    LOGGER.info(
        "TEST (h-flip TTA):  acc=%.2f%% | top3=%.2f%% | macro_f1=%.2f%% | weighted_f1=%.2f%%",
        test_tta["accuracy"] * 100, test_tta["top3_accuracy"] * 100,
        test_tta["macro_f1"] * 100, test_tta["weighted_f1"] * 100,
    )
    print("\nClassification Report (Test Set, H-Flip TTA):")
    print(classification_report(test_tta["targets"], test_tta["preds"], target_names=class_names, digits=4, zero_division=0))

    # 6. Save diagnostic plots & reports
    curves_path = args.report_dir / "training_curves.png"
    cm_path = args.report_dir / "confusion_matrix_test.png"
    pc_path = args.report_dir / "per_class_metrics_test.png"
    err_path = args.report_dir / "misclassified_test_grid.png"

    plot_training_curves(history, curves_path, args.model)
    plot_confusion_matrices(test_tta["targets"], test_tta["preds"], class_names, cm_path, f"{args.model} (H-Flip TTA)")
    plot_per_class_metrics(test_tta["targets"], test_tta["preds"], class_names, pc_path, f"{args.model} (H-Flip TTA)")
    err_name = plot_misclassified_grid(args.data_dir, test_tta, class_names, err_path, max_items=16)

    prec, rec, f1, sup = precision_recall_fscore_support(
        test_tta["targets"], test_tta["preds"], labels=list(range(len(class_names))), zero_division=0
    )
    per_class_rows = [
        {
            "class": c,
            "classifier_idx": i,
            "taxonomy_id": idx_to_tax_id[i],
            "support": int(sup[i]),
            "precision": round(float(prec[i]), 4),
            "recall": round(float(rec[i]), 4),
            "f1": round(float(f1[i]), 4),
        }
        for i, c in enumerate(class_names)
    ]

    def _strip_arrays(d: dict[str, Any]) -> dict[str, Any]:
        return {k: round(float(v), 4) for k, v in d.items() if k not in {"probs", "preds", "targets", "paths"}}

    device_name = torch.cuda.get_device_name(0) if device.type == "cuda" else "CPU"
    report = {
        "generated_at_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "model": {
            "model_name": args.model,
            "img_size": args.img_size,
            "checkpoint_path": best_path.as_posix(),
            "last_checkpoint_path": last_path.as_posix(),
            "class_names": class_names,
            "class_to_idx": class_to_idx,
            "idx_to_taxonomy_id": idx_to_tax_id,
            "normalization_mean": list(norm_mean),
            "normalization_std": list(norm_std),
            "best_epoch": best_epoch,
            "best_val_acc": round(float(best_val_acc), 4),
            "best_val_macro_f1": round(float(best_val_f1), 4),
            "train_elapsed_seconds": round(train_elapsed, 2),
            "device": device_name,
        },
        "split_summary": manifest["counts"],
        "history": history,
        "test_metrics_single_view": _strip_arrays(test_std),
        "test_metrics_hflip_tta": _strip_arrays(test_tta),
        "per_class_test_metrics_tta": per_class_rows,
        "artifacts": {
            "split_manifest": manifest_path.name,
            "training_curves": curves_path.name,
            "confusion_matrix": cm_path.name,
            "per_class_metrics": pc_path.name,
            "misclassified_grid": err_name,
        },
    }

    (args.report_dir / "evaluation_report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    (args.model_dir / "metadata.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    write_eval_markdown(report, args.report_dir / "evaluation_report.md")
    LOGGER.info("Saved weights to %s and reports to %s", best_path, args.report_dir)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

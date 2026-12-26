#!/usr/bin/env python3
"""Fine-tune a 3-class (`0: sky`, `1: cloud`, `2: background`) ConvNeXt-FPN helper model.

Warm-starts from `models/sky_cloud_seg/best_model.pt` and trains on:
  - Frames 0..47 from live CVAT Task #3 (`ccsn_batch_001`) — strictly NO frames 48..109
    and NO `data/raw/golden/golden1` images.
  - Replay of clean `SWIMSEG + SWINSEG` train split (`reports/sky_cloud_seg/split_manifest.json`)
    to preserve sharp cloud-boundary generalization.

Evaluates strictly read-only on the 33 untouched `data/raw/golden/golden1` masks so we can
measure the real-world jump over the 63.15% zero-shot binary baseline.
"""

from __future__ import annotations

import argparse
import json
import logging
import math
import random
import sys
import time
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

import numpy as np
import timm
import torch
import torch.nn as nn
import torch.nn.functional as F
from PIL import Image
from torch.utils.data import DataLoader, Dataset
from torchvision.transforms import ColorJitter, InterpolationMode
from torchvision.transforms import functional as TF

from scripts.train_sky_cloud_seg import ConvGNAct
from src.data import load_golden_dataset, load_taxonomy

LOGGER = logging.getLogger("sky_cloud_bg_seg")


def seed_everything(seed: int) -> None:
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)
    torch.cuda.manual_seed_all(seed)


# ---------------------------------------------------------------------------
# Model: 3-Class ConvNeXt-FPN (`0: sky`, `1: cloud`, `2: background`)
# ---------------------------------------------------------------------------


class ConvNeXtFPN3Class(nn.Module):
    def __init__(
        self,
        encoder_name: str = "convnext_small.fb_in22k_ft_in1k",
        pretrained: bool = False,
        fpn_dim: int = 192,
        num_classes: int = 3,
        dropout: float = 0.15,
        drop_path_rate: float = 0.2,
    ):
        super().__init__()
        self.encoder_name = encoder_name
        self.fpn_dim = fpn_dim
        self.num_classes = num_classes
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
            nn.Conv2d(fpn_dim // 2, num_classes, kernel_size=1),
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        h, w = x.shape[-2:]
        feats = self.encoder(x)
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


def warm_start_from_binary(model: ConvNeXtFPN3Class, binary_ckpt_path: Path) -> dict[str, Any]:
    ckpt = torch.load(binary_ckpt_path, map_location="cpu", weights_only=False)
    src_sd = ckpt["model_state_dict"]
    dst_sd = model.state_dict()

    copied = 0
    for k, v in src_sd.items():
        if k in dst_sd and dst_sd[k].shape == v.shape:
            dst_sd[k].copy_(v)
            copied += 1

    # Initialize final 3-class conv head (`fuse.3`) smoothly from binary logit head
    old_w = src_sd["fuse.3.weight"]  # (1, C, 1, 1)
    old_b = src_sd["fuse.3.bias"]    # (1,)
    new_w = model.fuse[3].weight.data
    new_b = model.fuse[3].bias.data
    new_w[0].copy_(-0.5 * old_w[0])  # sky
    new_w[1].copy_(+0.5 * old_w[0])  # cloud
    nn.init.normal_(new_w[2], mean=0.0, std=0.02)  # background
    new_b[0] = -0.5 * old_b[0]
    new_b[1] = +0.5 * old_b[0]
    new_b[2] = -1.0  # slight prior against background until seen

    LOGGER.info("Warm-started %d tensors + 3-class head from %s", copied, binary_ckpt_path)
    return ckpt


# ---------------------------------------------------------------------------
# Data Loading
# ---------------------------------------------------------------------------


def pull_cvat_frames_0_47(
    host: str,
    username: str,
    password: str,
    task_id: int,
    staging_images_dir: Path,
    max_frame: int = 47,
) -> list[tuple[Image.Image, Image.Image, str]]:
    """Pull frames 0..max_frame (inclusive) from live CVAT Task #3 into 3-class masks."""
    from cvat_sdk import make_client
    from cvat_sdk.masks import decode_mask

    samples: list[tuple[Image.Image, Image.Image, str]] = []
    with make_client(host, credentials=(username, password)) as client:
        task = client.tasks.retrieve(task_id)
        frames = task.get_frames_info()
        labels = {l.id: l.name for l in task.get_labels()}
        ann = task.get_annotations()

        by_frame: dict[int, list[Any]] = defaultdict(list)
        for s in ann.shapes:
            if 0 <= s.frame <= max_frame:
                by_frame[s.frame].append(s)

        for f in range(min(max_frame + 1, len(frames))):
            fname = frames[f].name
            w, h = frames[f].width, frames[f].height
            img_path = staging_images_dir / fname
            if not img_path.is_file():
                raise FileNotFoundError(f"Missing staged image: {img_path}")
            with Image.open(img_path) as im:
                rgb = im.convert("RGB").copy()

            # 0 = sky (implicit default), 1 = cloud (1..11), 2 = background (12)
            mask = np.zeros((h, w), dtype=np.uint8)
            shapes = sorted(by_frame.get(f, ()), key=lambda s: (s.z_order, s.id))
            for s in shapes:
                if str(s.type).lower() != "mask":
                    continue
                lname = labels[s.label_id]
                cid = int(lname.split(":")[0].strip())
                dm = decode_mask(s.points, image_width=w, image_height=h)
                if cid == 12:
                    mask[dm] = 2
                elif cid == 0:
                    mask[dm] = 0
                else:
                    mask[dm] = 1
            samples.append((rgb, Image.fromarray(mask, mode="L"), fname))

    LOGGER.info("Pulled %d manually labeled CCSN frames (0..%d) from CVAT task #%d.", len(samples), max_frame, task_id)
    return samples


def load_swim_train_items(split_manifest_path: Path) -> list[tuple[Image.Image, Image.Image, str]]:
    manifest = json.loads(split_manifest_path.read_text(encoding="utf-8"))
    out: list[tuple[Image.Image, Image.Image, str]] = []
    for it in manifest["splits"]["train"]:
        img_p = Path(it["img_path"])
        msk_p = Path(it["mask_path"])
        if img_p.is_file() and msk_p.is_file():
            with Image.open(img_p) as im, Image.open(msk_p) as mk:
                rgb = im.convert("RGB").copy()
                # SWIM binary mask: 0=sky, 1=cloud (never background)
                m = (np.asarray(mk.convert("L"), dtype=np.uint8) >= 128).astype(np.uint8)
                out.append((rgb, Image.fromarray(m, mode="L"), it["id"]))
    LOGGER.info("Loaded %d SWIMSEG+SWINSEG replay train images.", len(out))
    return out


class BalancedSeg3Dataset(Dataset):
    """Epoch-balanced mix of CCSN 3-class frames (no vflip!) and SWIM replay frames."""

    def __init__(
        self,
        ccsn_samples: list[tuple[Image.Image, Image.Image, str]],
        swim_samples: list[tuple[Image.Image, Image.Image, str]],
        img_size: int,
        mean: tuple[float, ...],
        std: tuple[float, ...],
        ccsn_repeat: int = 10,
        swim_per_epoch: int = 320,
    ):
        self.ccsn = ccsn_samples
        self.swim = swim_samples
        self.img_size = img_size
        self.mean = mean
        self.std = std
        self.ccsn_repeat = ccsn_repeat
        self.swim_per_epoch = min(swim_per_epoch, len(swim_samples))
        self.jitter = ColorJitter(brightness=0.25, contrast=0.20, saturation=0.20, hue=0.03)
        self._epoch_items: list[tuple[bool, int]] = []
        self.reshuffle()

    def reshuffle(self) -> None:
        items: list[tuple[bool, int]] = []
        for _ in range(self.ccsn_repeat):
            for i in range(len(self.ccsn)):
                items.append((True, i))
        swim_idxs = random.sample(range(len(self.swim)), self.swim_per_epoch)
        for i in swim_idxs:
            items.append((False, i))
        random.shuffle(items)
        self._epoch_items = items

    def __len__(self) -> int:
        return len(self._epoch_items)

    def _augment(self, img: Image.Image, msk: Image.Image, is_ccsn: bool) -> tuple[Image.Image, Image.Image]:
        w, h = img.size
        area = w * h
        for _ in range(10):
            target_area = random.uniform(0.65, 1.0) * area
            aspect = random.uniform(0.85, 1.18)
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
        # Never vflip CCSN so ground/trees stay at bottom!
        if (not is_ccsn) and random.random() < 0.25:
            img = TF.vflip(img)
            msk = TF.vflip(msk)
        if random.random() < 0.3:
            angle = random.uniform(-10.0, 10.0)
            img = TF.rotate(img, angle, interpolation=InterpolationMode.BILINEAR)
            msk = TF.rotate(msk, angle, interpolation=InterpolationMode.NEAREST)
        if random.random() < 0.8:
            img = self.jitter(img)
        return img, msk

    def __getitem__(self, idx: int):
        is_ccsn, src_idx = self._epoch_items[idx]
        img, msk, _ = self.ccsn[src_idx] if is_ccsn else self.swim[src_idx]
        img, msk = self._augment(img, msk, is_ccsn)
        x = TF.normalize(TF.to_tensor(img), mean=self.mean, std=self.std)
        y = torch.from_numpy(np.asarray(msk, dtype=np.int64))
        return x, y


# ---------------------------------------------------------------------------
# Loss & Golden Holdout Evaluation
# ---------------------------------------------------------------------------


def ce_dice_loss_3class(logits: torch.Tensor, targets: torch.Tensor, class_weights: torch.Tensor, eps: float = 1e-6) -> torch.Tensor:
    ce = F.cross_entropy(logits, targets, weight=class_weights)
    probs = torch.softmax(logits, dim=1)
    one_hot = F.one_hot(targets, num_classes=3).permute(0, 3, 1, 2).float()
    inter = (probs * one_hot).sum(dim=(0, 2, 3))
    denom = probs.sum(dim=(0, 2, 3)) + one_hot.sum(dim=(0, 2, 3))
    present = one_hot.sum(dim=(0, 2, 3)) > 0
    dice_per_c = 1.0 - (2.0 * inter + eps) / (denom + eps)
    dice = dice_per_c[present].mean()
    return 0.5 * ce + 0.5 * dice


@torch.no_grad()
def evaluate_golden(
    model: ConvNeXtFPN3Class,
    golden_dir: Path,
    taxonomy_path: Path,
    img_size: int,
    mean: tuple[float, ...],
    std: tuple[float, ...],
    device: torch.device,
    use_bf16: bool,
) -> dict[str, Any]:
    """Strictly read-only evaluation on the 33 untouched golden CCSN masks."""
    taxonomy = load_taxonomy(taxonomy_path)
    golden = load_golden_dataset(golden_dir=golden_dir, taxonomy=taxonomy)
    model.eval()

    conf = np.zeros((3, 3), dtype=np.int64)
    for sample in golden.samples:
        rgb_pil = sample.load_rgb()
        orig_w, orig_h = rgb_pil.size
        m13 = sample.decode_mask()
        gt3 = np.where(m13 == 12, 2, np.where(m13 == 0, 0, 1)).astype(np.int64)

        x = TF.normalize(
            TF.to_tensor(rgb_pil.resize((img_size, img_size), Image.Resampling.BILINEAR)),
            mean=mean,
            std=std,
        ).unsqueeze(0).to(device)
        with torch.amp.autocast(device_type=device.type, dtype=torch.bfloat16, enabled=use_bf16):
            logits = model(x)
            logits = 0.5 * (logits + torch.flip(model(torch.flip(x, dims=[3])), dims=[3]))
        probs = torch.softmax(logits.float(), dim=1)
        probs = F.interpolate(probs, size=(orig_h, orig_w), mode="bilinear", align_corners=False)
        pred3 = probs[0].argmax(dim=0).cpu().numpy()

        for g_c in range(3):
            for p_c in range(3):
                conf[g_c, p_c] += int(np.sum((gt3 == g_c) & (pred3 == p_c)))

    ious = []
    for c in range(3):
        tp = conf[c, c]
        fp = conf[:, c].sum() - tp
        fn = conf[c, :].sum() - tp
        ious.append(float(tp / max(1, tp + fp + fn)))

    # Binary sky/cloud mIoU ignoring background (comparable to 63.15% baseline)
    valid_tp = conf[1, 1]
    valid_fp = conf[0, 1]
    valid_fn = conf[1, 0]
    valid_tn = conf[0, 0]
    iou_c_ign = float(valid_tp / max(1, valid_tp + valid_fp + valid_fn))
    iou_s_ign = float(valid_tn / max(1, valid_tn + valid_fp + valid_fn))

    return {
        "count": len(golden.samples),
        "miou_3class": round(float(np.mean(ious)), 4),
        "sky_iou": round(ious[0], 4),
        "cloud_iou": round(ious[1], 4),
        "background_iou": round(ious[2], 4),
        "miou_sky_cloud_bg_ignored": round(0.5 * (iou_c_ign + iou_s_ign), 4),
        "pixel_acc_3class": round(float(np.trace(conf) / max(1, conf.sum())), 4),
    }


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s", datefmt="%H:%M:%S")
    p = argparse.ArgumentParser()
    p.add_argument("--binary-ckpt", type=Path, default=Path("models/sky_cloud_seg/best_model.pt"))
    p.add_argument("--swim-manifest", type=Path, default=Path("reports/sky_cloud_seg/split_manifest.json"))
    p.add_argument("--staging-images", type=Path, default=Path("data/cvat_staging/batch_001/images"))
    p.add_argument("--golden-dir", type=Path, default=Path("data/raw/golden"))
    p.add_argument("--taxonomy", type=Path, default=Path("configs/taxonomy.yaml"))
    p.add_argument("--model-dir", type=Path, default=Path("models/sky_cloud_bg_seg"))
    p.add_argument("--report-dir", type=Path, default=Path("reports/sky_cloud_bg_seg"))
    p.add_argument("--host", type=str, default="http://localhost:8080")
    p.add_argument("--username", type=str, default="admin")
    p.add_argument("--password", type=str, default="Aa123456")
    p.add_argument("--task-id", type=int, default=3)
    p.add_argument("--epochs", type=int, default=12)
    p.add_argument("--batch-size", type=int, default=8)
    p.add_argument("--grad-accum", type=int, default=2)
    p.add_argument("--lr", type=float, default=6e-5)
    p.add_argument("--decoder-lr", type=float, default=3e-4)
    p.add_argument("--seed", type=int, default=42)
    args = p.parse_args()

    seed_everything(args.seed)
    args.model_dir.mkdir(parents=True, exist_ok=True)
    args.report_dir.mkdir(parents=True, exist_ok=True)

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    use_bf16 = device.type == "cuda" and torch.cuda.is_bf16_supported()
    LOGGER.info("Device: %s (bf16=%s)", torch.cuda.get_device_name(0) if device.type == "cuda" else "CPU", use_bf16)

    ccsn_samples = pull_cvat_frames_0_47(
        args.host, args.username, args.password, args.task_id, args.staging_images, max_frame=47
    )
    swim_samples = load_swim_train_items(args.swim_manifest)

    # Peek binary checkpoint metadata
    meta_ckpt = torch.load(args.binary_ckpt, map_location="cpu", weights_only=False)
    img_size = int(meta_ckpt["img_size"])
    norm_mean = tuple(float(x) for x in meta_ckpt["normalization_mean"])
    norm_std = tuple(float(x) for x in meta_ckpt["normalization_std"])

    model = ConvNeXtFPN3Class(
        encoder_name=meta_ckpt["encoder_name"],
        pretrained=False,
        fpn_dim=int(meta_ckpt["fpn_dim"]),
        num_classes=3,
    )
    warm_start_from_binary(model, args.binary_ckpt)
    model.to(device)

    dataset = BalancedSeg3Dataset(
        ccsn_samples, swim_samples, img_size=img_size, mean=norm_mean, std=norm_std,
        ccsn_repeat=10, swim_per_epoch=240,
    )
    loader = DataLoader(dataset, batch_size=args.batch_size, shuffle=True, num_workers=0, pin_memory=device.type == "cuda")

    enc_params = list(model.encoder.parameters())
    dec_params = [p for n, p in model.named_parameters() if not n.startswith("encoder.")]
    optimizer = torch.optim.AdamW(
        [
            {"params": enc_params, "lr": args.lr, "weight_decay": 0.05},
            {"params": dec_params, "lr": args.decoder_lr, "weight_decay": 0.05},
        ]
    )
    base_lrs = [args.lr, args.decoder_lr]
    class_weights = torch.tensor([1.0, 1.0, 1.35], device=device)

    t0 = time.perf_counter()
    warmup = 2
    history = []
    for epoch in range(1, args.epochs + 1):
        dataset.reshuffle()
        if epoch - 1 < warmup:
            mult = epoch / max(1, warmup)
        else:
            prog = (epoch - 1 - warmup) / max(1, args.epochs - warmup)
            mult = 0.05 + 0.95 * 0.5 * (1.0 + math.cos(math.pi * prog))
        for pg, blr in zip(optimizer.param_groups, base_lrs):
            pg["lr"] = blr * mult

        ep_t0 = time.perf_counter()
        model.train()
        loss_sum = 0.0
        n_imgs = 0
        optimizer.zero_grad(set_to_none=True)
        for step, (x, y) in enumerate(loader, start=1):
            x = x.to(device, non_blocking=True)
            y = y.to(device, non_blocking=True)
            with torch.amp.autocast(device_type=device.type, dtype=torch.bfloat16, enabled=use_bf16):
                logits = model(x)
                loss = ce_dice_loss_3class(logits.float(), y, class_weights)
            (loss / args.grad_accum).backward()
            if step % args.grad_accum == 0 or step == len(loader):
                torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
                optimizer.step()
                optimizer.zero_grad(set_to_none=True)
            loss_sum += float(loss.item()) * x.size(0)
            n_imgs += x.size(0)
        tr_loss = loss_sum / max(1, n_imgs)
        dt = time.perf_counter() - ep_t0
        LOGGER.info("Epoch %02d/%02d (%.1fs) | lr=%.2e | loss=%.4f", epoch, args.epochs, dt, optimizer.param_groups[0]["lr"], tr_loss)
        history.append({"epoch": epoch, "loss": round(tr_loss, 4), "seconds": round(dt, 1)})

    elapsed = time.perf_counter() - t0
    golden_metrics = evaluate_golden(
        model, args.golden_dir, args.taxonomy, img_size, norm_mean, norm_std, device, use_bf16
    )
    LOGGER.info(
        "GOLDEN 33 HOLDOUT -> 3-class mIoU=%.2f%% (sky=%.2f%% cloud=%.2f%% bg=%.2f%%) | sky/cloud(bg ign)=%.2f%% | acc=%.2f%%",
        golden_metrics["miou_3class"] * 100,
        golden_metrics["sky_iou"] * 100,
        golden_metrics["cloud_iou"] * 100,
        golden_metrics["background_iou"] * 100,
        golden_metrics["miou_sky_cloud_bg_ignored"] * 100,
        golden_metrics["pixel_acc_3class"] * 100,
    )

    best_path = args.model_dir / "best_model.pt"
    ckpt = {
        "architecture": "ConvNeXtFPN3Class",
        "encoder_name": meta_ckpt["encoder_name"],
        "fpn_dim": int(meta_ckpt["fpn_dim"]),
        "img_size": img_size,
        "classes": ["sky", "cloud", "background"],
        "normalization_mean": list(norm_mean),
        "normalization_std": list(norm_std),
        "model_state_dict": model.state_dict(),
        "epochs": args.epochs,
        "trained_on_cvat_frames": "0..47",
    }
    torch.save(ckpt, best_path)

    report = {
        "generated_at_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "elapsed_seconds": round(elapsed, 1),
        "ccsn_train_frames": len(ccsn_samples),
        "swim_replay_pool": len(swim_samples),
        "history": history,
        "golden_holdout_metrics": golden_metrics,
        "checkpoint": best_path.as_posix(),
    }
    (args.report_dir / "evaluation_report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    LOGGER.info("Saved 3-class model to %s and report to %s", best_path, args.report_dir)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

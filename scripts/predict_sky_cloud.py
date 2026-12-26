#!/usr/bin/env python3
"""Offline inference for the locally saved binary sky/cloud segmentation model.

Outputs pixel-level cloud probability maps `P(cloud)` (so `P(sky) = 1 - P(cloud)`),
binary cloud masks, and optional side-by-side overlay visualizations.

Example:
    .venv/Scripts/python.exe scripts/predict_sky_cloud.py data/examples/Cumulus_drydenite_Dryden_Ontario_Canada.jpg --out-dir reports/sky_cloud_preds --tta
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

import numpy as np
import torch
import torch.nn.functional as F
from PIL import Image
from torchvision.transforms import functional as TF

from scripts.train_sky_cloud_seg import ConvNeXtFPN

IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".bmp", ".tif", ".tiff", ".webp"}


def load_sky_cloud_model(checkpoint_path: Path, device: torch.device):
    ckpt = torch.load(checkpoint_path, map_location=device, weights_only=False)
    model = ConvNeXtFPN(
        encoder_name=ckpt["encoder_name"],
        pretrained=False,
        fpn_dim=int(ckpt["fpn_dim"]),
    )
    model.load_state_dict(ckpt["model_state_dict"])
    model.to(device)
    model.eval()
    return model, ckpt


@torch.no_grad()
def predict_cloud_prob(
    model: ConvNeXtFPN,
    ckpt: dict,
    image_path: Path,
    device: torch.device,
    tta: bool = True,
) -> tuple[np.ndarray, np.ndarray]:
    """Return `(rgb_uint8, cloud_prob_float32)` at the image's original resolution."""
    with Image.open(image_path) as im:
        rgb_pil = im.convert("RGB")
    orig_w, orig_h = rgb_pil.size
    img_size = int(ckpt["img_size"])
    mean = tuple(ckpt["normalization_mean"])
    std = tuple(ckpt["normalization_std"])

    x = TF.normalize(
        TF.to_tensor(rgb_pil.resize((img_size, img_size), Image.Resampling.BILINEAR)),
        mean=mean,
        std=std,
    ).unsqueeze(0).to(device)
    logits = model(x)
    if tta:
        logits = 0.5 * (logits + torch.flip(model(torch.flip(x, dims=[3])), dims=[3]))
    prob_small = torch.sigmoid(logits)[0, 0]
    prob = F.interpolate(
        prob_small[None, None], size=(orig_h, orig_w), mode="bilinear", align_corners=False
    )[0, 0].cpu().numpy()
    return np.asarray(rgb_pil, dtype=np.uint8), prob


def main() -> int:
    parser = argparse.ArgumentParser(description="Predict pixel-level sky/cloud probability maps.")
    parser.add_argument("inputs", nargs="+", type=Path)
    parser.add_argument("--checkpoint", type=Path, default=Path("models/sky_cloud_seg/best_model.pt"))
    parser.add_argument("--out-dir", type=Path, default=Path("reports/sky_cloud_preds"))
    parser.add_argument("--threshold", type=float, default=0.5)
    parser.add_argument("--tta", action="store_true")
    parser.add_argument("--save-prob-npy", action="store_true")
    args = parser.parse_args()

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    model, ckpt = load_sky_cloud_model(args.checkpoint, device)
    args.out_dir.mkdir(parents=True, exist_ok=True)

    paths: list[Path] = []
    for item in args.inputs:
        if item.is_file():
            paths.append(item)
        elif item.is_dir():
            paths.extend(sorted(p for p in item.rglob("*") if p.is_file() and p.suffix.lower() in IMAGE_EXTENSIONS))
        else:
            raise FileNotFoundError(f"Not found: {item}")

    sky_col = np.array([30, 144, 255], dtype=np.float32)
    cloud_col = np.array([255, 165, 0], dtype=np.float32)

    for p in paths:
        rgb, prob = predict_cloud_prob(model, ckpt, p, device, tta=args.tta)
        mask = prob >= args.threshold
        overlay = np.where(mask[..., None], 0.55 * rgb + 0.45 * cloud_col, 0.72 * rgb + 0.28 * sky_col).astype(np.uint8)
        divider = np.full((rgb.shape[0], 4, 3), 255, dtype=np.uint8)
        Image.fromarray(np.concatenate([rgb, divider, overlay], axis=1)).save(args.out_dir / f"{p.stem}_overlay.png")
        Image.fromarray((mask.astype(np.uint8) * 255), mode="L").save(args.out_dir / f"{p.stem}_mask.png")
        if args.save_prob_npy:
            np.save(args.out_dir / f"{p.stem}_cloud_prob.npy", prob.astype(np.float32))
        print(f"{p.as_posix()} -> cloud_cover={mask.mean()*100:.1f}% (saved to {args.out_dir.as_posix()})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

#!/usr/bin/env python3
"""Run inference with the locally saved 11-class CCSN cloud classifier.

Example:
    .venv/Scripts/python.exe scripts/predict_classifier.py path/to/image.jpg
    .venv/Scripts/python.exe scripts/predict_classifier.py path/to/folder --top-k 3 --tta
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import timm
import torch
from PIL import Image
from torchvision import transforms

IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".bmp", ".tif", ".tiff", ".webp"}


def load_classifier(checkpoint_path: Path, device: torch.device):
    ckpt = torch.load(checkpoint_path, map_location=device, weights_only=False)
    model_name = ckpt["model_name"]
    class_names = ckpt["class_names"]
    model = timm.create_model(model_name, pretrained=False, num_classes=len(class_names))
    model.load_state_dict(ckpt["model_state_dict"])
    model.to(device)
    model.eval()

    img_size = int(ckpt["img_size"])
    mean = ckpt["normalization_mean"]
    std = ckpt["normalization_std"]
    eval_tf = transforms.Compose(
        [
            transforms.Resize((img_size, img_size), interpolation=transforms.InterpolationMode.BICUBIC),
            transforms.ToTensor(),
            transforms.Normalize(mean=mean, std=std),
        ]
    )
    return model, ckpt, eval_tf


@torch.no_grad()
def predict_paths(
    model: torch.nn.Module,
    ckpt: dict,
    eval_tf: transforms.Compose,
    paths: list[Path],
    device: torch.device,
    top_k: int = 3,
    tta: bool = False,
) -> list[dict]:
    class_names: list[str] = ckpt["class_names"]
    idx_to_tax: dict[int, int] = ckpt.get("idx_to_taxonomy_id", {})
    results: list[dict] = []

    for path in paths:
        with Image.open(path) as img:
            rgb = img.convert("RGB")
        x = eval_tf(rgb).unsqueeze(0).to(device)
        logits = model(x)
        if tta:
            x_flip = torch.flip(x, dims=[3])
            logits = 0.5 * (logits + model(x_flip))
        probs = torch.softmax(logits, dim=-1).squeeze(0).cpu()
        k = min(top_k, len(class_names))
        top_probs, top_idxs = torch.topk(probs, k=k)
        preds = [
            {
                "class": class_names[int(i)],
                "taxonomy_id": int(idx_to_tax.get(int(i), int(i))),
                "probability": round(float(p), 4),
            }
            for p, i in zip(top_probs, top_idxs)
        ]
        results.append(
            {
                "path": path.as_posix(),
                "predicted_class": preds[0]["class"],
                "confidence": preds[0]["probability"],
                "top_k": preds,
            }
        )
    return results


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Predict CCSN cloud class from saved local weights.")
    parser.add_argument("inputs", nargs="+", type=Path, help="Image file(s) or directory(ies).")
    parser.add_argument(
        "--checkpoint",
        type=Path,
        default=Path("models/ccsn_classifier/best_model.pt"),
        help="Path to locally saved classifier checkpoint.",
    )
    parser.add_argument("--top-k", type=int, default=3)
    parser.add_argument("--tta", action="store_true", help="Enable horizontal-flip test-time augmentation.")
    parser.add_argument("--json", action="store_true", help="Print predictions as JSON.")
    parser.add_argument("--device", type=str, default="auto", choices=["auto", "cuda", "cpu"])
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    device = torch.device(
        ("cuda" if torch.cuda.is_available() else "cpu") if args.device == "auto" else args.device
    )

    paths: list[Path] = []
    for item in args.inputs:
        if item.is_file():
            paths.append(item)
        elif item.is_dir():
            paths.extend(sorted(p for p in item.rglob("*") if p.is_file() and p.suffix.lower() in IMAGE_EXTENSIONS))
        else:
            raise FileNotFoundError(f"Input not found: {item}")

    model, ckpt, eval_tf = load_classifier(args.checkpoint, device)
    results = predict_paths(model, ckpt, eval_tf, paths, device, top_k=args.top_k, tta=args.tta)

    if args.json:
        print(json.dumps(results, indent=2))
    else:
        for r in results:
            top_str = ", ".join(f"{t['class']}: {t['probability']*100:.1f}%" for t in r["top_k"])
            print(f"{r['path']}  ->  {r['predicted_class']} ({r['confidence']*100:.1f}%)  [{top_str}]")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

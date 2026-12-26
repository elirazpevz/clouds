"""Self-contained model definitions and CPU-safe checkpoint loader for HF ZeroGPU."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any

import timm
import torch
import torch.nn as nn
import torch.nn.functional as F
from huggingface_hub import hf_hub_download
from torchvision import transforms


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


class ConvNeXtFPN3Class(nn.Module):
    """Lightweight FPN segmentation decoder predicting `0: sky`, `1: cloud`, `2: background`."""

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


def _resolve_checkpoint(repo_rel_path: str, local_fallback: Path) -> Path:
    repo_id = os.environ.get("HF_MODEL_REPO", "").strip()
    if repo_id:
        token = os.environ.get("HF_TOKEN") or None
        downloaded = hf_hub_download(repo_id=repo_id, filename=repo_rel_path, token=token)
        return Path(downloaded)
    if local_fallback.is_file():
        return local_fallback
    raise FileNotFoundError(
        f"Checkpoint not found. Set HF_MODEL_REPO containing '{repo_rel_path}' "
        f"or place local file at '{local_fallback}'."
    )


def load_models_cpu() -> dict[str, Any]:
    """Load both models on CPU ONLY (required for Hugging Face ZeroGPU fork safety)."""
    repo_root = Path(__file__).resolve().parent.parent.parent
    seg_path = _resolve_checkpoint(
        "sky_cloud_bg_seg/best_model.pt",
        repo_root / "models" / "sky_cloud_bg_seg" / "best_model.pt",
    )
    cls_path = _resolve_checkpoint(
        "ccsn_classifier/best_model.pt",
        repo_root / "models" / "ccsn_classifier" / "best_model.pt",
    )

    seg_ckpt = torch.load(seg_path, map_location="cpu", weights_only=False)
    seg_model = ConvNeXtFPN3Class(
        encoder_name=seg_ckpt["encoder_name"],
        pretrained=False,
        fpn_dim=int(seg_ckpt["fpn_dim"]),
        num_classes=len(seg_ckpt.get("classes", ["sky", "cloud", "background"])),
    )
    seg_model.load_state_dict(seg_ckpt["model_state_dict"])
    seg_model.eval()

    cls_ckpt = torch.load(cls_path, map_location="cpu", weights_only=False)
    class_names = list(cls_ckpt["class_names"])
    cls_model = timm.create_model(
        cls_ckpt["model_name"], pretrained=False, num_classes=len(class_names)
    )
    cls_model.load_state_dict(cls_ckpt["model_state_dict"])
    cls_model.eval()

    cls_img_size = int(cls_ckpt["img_size"])
    cls_tf = transforms.Compose(
        [
            transforms.Resize((cls_img_size, cls_img_size), interpolation=transforms.InterpolationMode.BICUBIC),
            transforms.ToTensor(),
            transforms.Normalize(
                mean=cls_ckpt["normalization_mean"],
                std=cls_ckpt["normalization_std"],
            ),
        ]
    )
    seg_img_size = int(seg_ckpt["img_size"])
    seg_tf = transforms.Compose(
        [
            transforms.Resize((seg_img_size, seg_img_size), interpolation=transforms.InterpolationMode.BILINEAR),
            transforms.ToTensor(),
            transforms.Normalize(
                mean=seg_ckpt["normalization_mean"],
                std=seg_ckpt["normalization_std"],
            ),
        ]
    )

    raw_map = cls_ckpt.get("idx_to_taxonomy_id", {})
    idx_to_tax = {int(k): int(v) for k, v in raw_map.items()}

    return {
        "seg_model": seg_model,
        "cls_model": cls_model,
        "seg_tf": seg_tf,
        "cls_tf": cls_tf,
        "seg_img_size": seg_img_size,
        "cls_img_size": cls_img_size,
        "class_names": class_names,
        "idx_to_tax": idx_to_tax,
    }

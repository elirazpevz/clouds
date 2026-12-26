"""Pluggable cloud segmentation + classification engine using local PyTorch weights.

Today (`hybrid_seg_cls_v1`), this combines:
  1. `models/sky_cloud_seg/best_model.pt` — pixel-level binary sky/cloud probability (H-Flip TTA)
  2. `models/ccsn_classifier/best_model.pt` — 11-class CCSN genus classifier applied globally
     and on substantial connected cloud components so multi-cloud scenes can label distinct
     cloud regions independently.

When the future 13-class pixel-level segmentation model is trained, swap its checkpoint
inside `CloudInferenceEngine.analyze_image` with zero API or frontend changes.
"""

from __future__ import annotations

import logging
import threading
from pathlib import Path
from typing import Any

import numpy as np
import torch
from PIL import Image
from scipy import ndimage

from scripts.predict_classifier import load_classifier
from scripts.predict_sky_cloud import load_sky_cloud_model, predict_cloud_prob
from src.data import load_taxonomy

from .cloud_catalog import CLOUD_CATALOG

LOGGER = logging.getLogger("aurelia.inference")


class CloudInferenceEngine:
    """Thread-safe local PyTorch inference engine for sky photo analysis."""

    def __init__(
        self,
        seg_checkpoint: Path = Path("models/sky_cloud_seg/best_model.pt"),
        cls_checkpoint: Path = Path("models/ccsn_classifier/best_model.pt"),
        taxonomy_path: Path = Path("configs/taxonomy.yaml"),
    ):
        self.device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
        self.device_name = (
            torch.cuda.get_device_name(0) if self.device.type == "cuda" else "CPU"
        )
        self.engine_mode = "hybrid_seg_cls_v1"
        self._lock = threading.Lock()

        LOGGER.info("Loading Aurelia Skies taxonomy & models on %s...", self.device_name)
        self.taxonomy = load_taxonomy(taxonomy_path)
        self.seg_model, self.seg_ckpt = load_sky_cloud_model(seg_checkpoint, self.device)
        self.cls_model, self.cls_ckpt, self.cls_tf = load_classifier(cls_checkpoint, self.device)
        self.class_names: list[str] = list(self.cls_ckpt["class_names"])
        raw_map = self.cls_ckpt.get("idx_to_taxonomy_id", {})
        self.idx_to_tax: dict[int, int] = {int(k): int(v) for k, v in raw_map.items()}
        LOGGER.info(
            "Models ready: seg=%s (%dx%d), cls=%s (%d classes)",
            self.seg_ckpt["encoder_name"],
            int(self.seg_ckpt["img_size"]),
            int(self.seg_ckpt["img_size"]),
            self.cls_ckpt["model_name"],
            len(self.class_names),
        )

    @torch.no_grad()
    def _classify_pil(self, pil_img: Image.Image, tta: bool = True) -> np.ndarray:
        x = self.cls_tf(pil_img.convert("RGB")).unsqueeze(0).to(self.device)
        logits = self.cls_model(x)
        if tta:
            logits = 0.5 * (logits + self.cls_model(torch.flip(x, dims=[3])))
        return torch.softmax(logits.float(), dim=-1)[0].cpu().numpy()

    def _crop_component(self, rgb: np.ndarray, bbox: tuple[int, int, int, int]) -> Image.Image:
        """Extract a generously padded square-ish crop around a cloud component."""
        y0, x0, y1, x1 = bbox
        h, w = rgb.shape[:2]
        bh = y1 - y0
        bw = x1 - x0
        side = int(max(bh, bw) * 1.45)
        side = min(max(side, 96), max(h, w))
        cy = (y0 + y1) * 0.5
        cx = (x0 + x1) * 0.5
        ny0 = max(0, int(round(cy - side * 0.5)))
        nx0 = max(0, int(round(cx - side * 0.5)))
        ny1 = min(h, ny0 + side)
        nx1 = min(w, nx0 + side)
        ny0 = max(0, ny1 - side)
        nx0 = max(0, nx1 - side)
        return Image.fromarray(rgb[ny0:ny1, nx0:nx1], mode="RGB")

    def analyze_image(
        self,
        image_path: Path,
        threshold: float = 0.50,
        tta: bool = True,
    ) -> dict[str, Any]:
        """Analyze a sky photo into a pixel-level `(H, W)` uint8 class-ID mask and metadata."""
        with self._lock:
            rgb, prob = predict_cloud_prob(
                self.seg_model, self.seg_ckpt, image_path, self.device, tta=tta
            )
            h, w = rgb.shape[:2]
            cloud_mask = prob >= threshold
            # Gentle rescue for delicate high wispy clouds (cirrus/contrails)
            if cloud_mask.mean() < 0.015 and float(prob.max()) >= 0.30:
                soft_thr = max(0.24, float(prob.max()) * 0.72)
                cloud_mask = prob >= soft_thr

            rgb_pil = Image.fromarray(rgb, mode="RGB")
            global_probs = self._classify_pil(rgb_pil, tta=tta)

            # Build global top-3 list
            order = np.argsort(-global_probs)
            global_top3 = [
                {
                    "taxonomy_id": int(self.idx_to_tax.get(int(i), int(i) + 1)),
                    "code": self.class_names[int(i)],
                    "confidence": round(float(global_probs[int(i)]), 4),
                }
                for i in order[:3]
            ]

            class_mask = np.zeros((h, w), dtype=np.uint8)
            total_cloud_px = int(cloud_mask.sum())
            comp_conf_by_tax: dict[int, list[tuple[int, float]]] = {}

            if total_cloud_px > 0:
                labeled, n_comp = ndimage.label(cloud_mask)
                sizes = np.bincount(labeled.ravel())
                sizes[0] = 0

                # Identify major cloud components eligible for localized region classification
                major_ids = [
                    int(cid)
                    for cid in np.argsort(-sizes)[:6]
                    if sizes[cid] >= max(250, int(0.06 * total_cloud_px))
                ]
                valid_majors: list[tuple[int, int, float, float, float]] = []  # (label_id, tax_id, conf, cy, cx)
                slices = ndimage.find_objects(labeled)

                for comp_id in major_ids:
                    sl = slices[comp_id - 1]
                    if sl is None:
                        continue
                    ys, xs = sl
                    bh = ys.stop - ys.start
                    bw = xs.stop - xs.start
                    if min(bh, bw) < 42:
                        continue
                    crop = self._crop_component(rgb, (ys.start, xs.start, ys.stop, xs.stop))
                    crop_probs = self._classify_pil(crop, tta=tta)
                    blended = 0.62 * crop_probs + 0.38 * global_probs
                    best_idx = int(np.argmax(blended))
                    tax_id = int(self.idx_to_tax.get(best_idx, best_idx + 1))
                    conf = float(blended[best_idx])

                    cy, cx = ndimage.center_of_mass(labeled == comp_id)
                    valid_majors.append((comp_id, tax_id, conf, float(cy), float(cx)))

                if len(valid_majors) >= 2:
                    # Assign major components directly
                    assigned_mask = np.zeros((h, w), dtype=bool)
                    major_centers = np.array([[m[3], m[4]] for m in valid_majors], dtype=np.float32)
                    for comp_id, tax_id, conf, _, _ in valid_majors:
                        region = labeled == comp_id
                        class_mask[region] = tax_id
                        assigned_mask |= region
                        px_n = int(sizes[comp_id])
                        comp_conf_by_tax.setdefault(tax_id, []).append((px_n, conf))

                    # Assign remaining smaller cloud flecks to nearest major component's class
                    unassigned = cloud_mask & ~assigned_mask
                    if np.any(unassigned):
                        un_labels = np.unique(labeled[unassigned])
                        for u_id in un_labels:
                            if u_id == 0:
                                continue
                            cy, cx = ndimage.center_of_mass(labeled == u_id)
                            dists = np.sum((major_centers - np.array([cy, cx], dtype=np.float32)) ** 2, axis=1)
                            nearest_idx = int(np.argmin(dists))
                            _, tax_id, conf, _, _ = valid_majors[nearest_idx]
                            class_mask[labeled == u_id] = tax_id
                            comp_conf_by_tax.setdefault(tax_id, []).append((int(sizes[u_id]), conf))
                else:
                    # Single cohesive cloud formation -> clean global classification
                    best_idx = int(order[0])
                    tax_id = int(self.idx_to_tax.get(best_idx, best_idx + 1))
                    conf = float(global_probs[best_idx])
                    class_mask[cloud_mask] = tax_id
                    comp_conf_by_tax[tax_id] = [(total_cloud_px, conf)]

            # Summarize detected cloud classes (excluding 0=sky and 12=background)
            clouds_summary: list[dict[str, Any]] = []
            total_px = float(h * w)
            for tax_id in sorted(np.unique(class_mask).tolist()):
                if tax_id in (0, 12) or tax_id not in CLOUD_CATALOG:
                    continue
                region = class_mask == tax_id
                px_count = int(region.sum())
                cy, cx = ndimage.center_of_mass(region)
                confs = comp_conf_by_tax.get(tax_id, [(px_count, 0.5)])
                weighted_conf = sum(n * c for n, c in confs) / max(1, sum(n for n, _ in confs))
                info = CLOUD_CATALOG[tax_id]
                clouds_summary.append(
                    {
                        "taxonomy_id": int(tax_id),
                        "code": info["code"],
                        "name": info["name"],
                        "coverage_pct": round(px_count / total_px * 100.0, 2),
                        "cloud_share_pct": round(px_count / max(1, total_cloud_px) * 100.0, 1),
                        "confidence": round(float(weighted_conf), 4),
                        "centroid_xy": [round(float(cx) / w, 4), round(float(cy) / h, 4)],
                    }
                )

            clouds_summary.sort(key=lambda item: -item["coverage_pct"])
            primary_id = clouds_summary[0]["taxonomy_id"] if clouds_summary else None
            primary_code = clouds_summary[0]["code"] if clouds_summary else None

            return {
                "rgb": rgb,
                "class_mask": class_mask,
                "width": w,
                "height": h,
                "total_cloud_cover_pct": round(total_cloud_px / total_px * 100.0, 2),
                "primary_cloud_id": primary_id,
                "primary_cloud_code": primary_code,
                "clouds": clouds_summary,
                "global_top3": global_top3,
                "engine_mode": self.engine_mode,
            }

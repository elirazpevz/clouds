"""Aurelia Skies — Hugging Face ZeroGPU Gradio API.

Uses `@spaces.GPU(duration=10)` ONCE per uploaded image (minimum safe reservation)
so free-tier ZeroGPU daily quota goes as far as possible:
  - Image decode, PNG mask encoding, connected-component logic, and color analysis
    all run on CPU outside the GPU reservation.
  - Inside the single 10s GPU call: 3-class segmentation (H-Flip TTA) + global &
    component-crop 11-class classification (H-Flip TTA) in bf16.
"""

from __future__ import annotations

import base64
import hmac
import io
import os
from typing import Any

import gradio as gr
import numpy as np
import torch
import torch.nn.functional as F
from PIL import Image
from scipy import ndimage

from color_utils import CLOUD_META, classify_color_mood
from model_defs import load_models_cpu

try:
    import spaces  # type: ignore[import-untyped]
except ImportError:
    class _LocalSpacesFallback:
        @staticmethod
        def GPU(duration: int = 10):  # noqa: N802
            def decorator(fn):
                return fn
            return decorator

    spaces = _LocalSpacesFallback()  # type: ignore[assignment]

# Models stay on CPU at import time (required for HF ZeroGPU fork safety).
BUNDLE = load_models_cpu()
SEG_MODEL = BUNDLE["seg_model"]
CLS_MODEL = BUNDLE["cls_model"]
SEG_TF = BUNDLE["seg_tf"]
CLS_TF = BUNDLE["cls_tf"]
CLASS_NAMES: list[str] = BUNDLE["class_names"]
IDX_TO_TAX: dict[int, int] = BUNDLE["idx_to_tax"]
API_KEY_REQUIRED = os.environ.get("INFERENCE_API_KEY", "").strip()


def _crop_component(rgb: np.ndarray, bbox: tuple[int, int, int, int]) -> Image.Image:
    y0, x0, y1, x1 = bbox
    h, w = rgb.shape[:2]
    side = int(max(y1 - y0, x1 - x0) * 1.45)
    side = min(max(side, 96), max(h, w))
    cy = (y0 + y1) * 0.5
    cx = (x0 + x1) * 0.5
    ny0 = max(0, min(h - side, int(round(cy - side * 0.5))))
    nx0 = max(0, min(w - side, int(round(cx - side * 0.5))))
    return Image.fromarray(rgb[ny0 : ny0 + side, nx0 : nx0 + side], mode="RGB")


def _build_preview(rgb: np.ndarray, class_mask: np.ndarray) -> Image.Image:
    ov = rgb.astype(np.float32).copy()
    for cid, meta in CLOUD_META.items():
        region = class_mask == cid
        if not np.any(region):
            continue
        hx = meta["hex"].lstrip("#")
        col = np.array([int(hx[0:2], 16), int(hx[2:4], 16), int(hx[4:6], 16)], dtype=np.float32)
        ov[region] = 0.50 * ov[region] + 0.50 * col
    return Image.fromarray(np.clip(ov, 0, 255).astype(np.uint8), mode="RGB")


@spaces.GPU(duration=10)
def _run_gpu_inference(
    seg_x_cpu: torch.Tensor,
    cls_global_cpu: torch.Tensor,
    rgb_np: np.ndarray,
    threshold: float,
) -> tuple[np.ndarray, np.ndarray, list[tuple[int, int, float, float, float]], np.ndarray]:
    """Single 10s ZeroGPU block running BOTH 3-class segmentation and batched classification."""
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    use_bf16 = device.type == "cuda" and torch.cuda.is_bf16_supported()
    h, w = rgb_np.shape[:2]

    SEG_MODEL.to(device)
    CLS_MODEL.to(device)

    with torch.no_grad():
        # 1. 3-class segmentation (0: sky, 1: cloud, 2: background) with H-Flip TTA
        sx = seg_x_cpu.to(device)
        with torch.amp.autocast(device_type=device.type, dtype=torch.bfloat16, enabled=use_bf16):
            s_logits = SEG_MODEL(sx)
            s_logits = 0.5 * (s_logits + torch.flip(SEG_MODEL(torch.flip(sx, dims=[3])), dims=[3]))
        seg_probs = torch.softmax(s_logits.float(), dim=1)
        seg_probs_full = (
            F.interpolate(seg_probs, size=(h, w), mode="bilinear", align_corners=False)[0].cpu().numpy()
        )

        # Quick CPU component scan while keeping our single GPU lease open (~3-8 ms)
        pred3 = seg_probs_full.argmax(axis=0)
        bg_mask = pred3 == 2
        cloud_mask = (pred3 == 1) & (~bg_mask)
        if cloud_mask.mean() < 0.015 and float(seg_probs_full[1].max()) >= max(0.28, threshold * 0.6):
            cloud_mask = (seg_probs_full[1] >= max(0.24, float(seg_probs_full[1].max()) * 0.72)) & (~bg_mask)

        total_cloud_px = int(cloud_mask.sum())
        crop_tensors: list[torch.Tensor] = []
        comp_meta: list[tuple[int, float, float]] = []  # (comp_id, cy, cx)
        labeled = np.zeros((h, w), dtype=np.int32)

        if total_cloud_px > 0:
            labeled, _ = ndimage.label(cloud_mask)
            sizes = np.bincount(labeled.ravel())
            sizes[0] = 0
            major_ids = [
                int(cid)
                for cid in np.argsort(-sizes)[:5]
                if sizes[cid] >= max(250, int(0.06 * total_cloud_px))
            ]
            slices = ndimage.find_objects(labeled)
            for comp_id in major_ids:
                sl = slices[comp_id - 1]
                if sl is None:
                    continue
                ys, xs = sl
                if min(ys.stop - ys.start, xs.stop - xs.start) < 42:
                    continue
                crop_pil = _crop_component(rgb_np, (ys.start, xs.start, ys.stop, xs.stop))
                crop_tensors.append(CLS_TF(crop_pil))
                cy, cx = ndimage.center_of_mass(labeled == comp_id)
                comp_meta.append((comp_id, float(cy), float(cx)))

        # 2. Single batched classifier forward pass [global, *component_crops] with H-Flip TTA
        batch_list = [cls_global_cpu] + crop_tensors
        cb = torch.stack(batch_list, dim=0).to(device)
        with torch.amp.autocast(device_type=device.type, dtype=torch.bfloat16, enabled=use_bf16):
            c_logits = CLS_MODEL(cb)
            c_logits = 0.5 * (c_logits + CLS_MODEL(torch.flip(cb, dims=[3])))
        cls_probs_all = torch.softmax(c_logits.float(), dim=-1).cpu().numpy()

    global_probs = cls_probs_all[0]
    valid_majors: list[tuple[int, int, float, float, float]] = []
    for idx, (comp_id, cy, cx) in enumerate(comp_meta):
        blended = 0.62 * cls_probs_all[idx + 1] + 0.38 * global_probs
        best_i = int(np.argmax(blended))
        tax_id = int(IDX_TO_TAX.get(best_i, best_i + 1))
        valid_majors.append((comp_id, tax_id, float(blended[best_i]), cy, cx))

    return seg_probs_full, global_probs, valid_majors, labeled


def analyze_sky_image(
    image: Image.Image | None,
    threshold: float = 0.50,
    api_key: str = "",
) -> tuple[Image.Image | None, dict[str, Any]]:
    """Gradio API handler exposed at `api_name='/analyze'`."""
    if API_KEY_REQUIRED:
        if not hmac.compare_digest(api_key or "", API_KEY_REQUIRED):
            raise gr.Error("Unauthorized: invalid inference API key.")
    if image is None:
        raise gr.Error("Please provide an image.")

    rgb_pil = image.convert("RGB")
    rgb_np = np.asarray(rgb_pil, dtype=np.uint8)
    h, w = rgb_np.shape[:2]

    # CPU preprocessing (outside GPU reservation)
    seg_x_cpu = SEG_TF(rgb_pil).unsqueeze(0)
    cls_global_cpu = CLS_TF(rgb_pil)

    # Single minimal 10s ZeroGPU call
    seg_probs_full, global_probs, valid_majors, labeled = _run_gpu_inference(
        seg_x_cpu, cls_global_cpu, rgb_np, float(threshold)
    )

    # CPU post-processing (outside GPU reservation)
    pred3 = seg_probs_full.argmax(axis=0)
    bg_mask = pred3 == 2
    cloud_mask = (pred3 == 1) & (~bg_mask)
    if cloud_mask.mean() < 0.015 and float(seg_probs_full[1].max()) >= max(0.28, threshold * 0.6):
        cloud_mask = (seg_probs_full[1] >= max(0.24, float(seg_probs_full[1].max()) * 0.72)) & (~bg_mask)

    order = np.argsort(-global_probs)
    global_top3 = [
        {
            "taxonomy_id": int(IDX_TO_TAX.get(int(i), int(i) + 1)),
            "code": CLASS_NAMES[int(i)],
            "confidence": round(float(global_probs[int(i)]), 4),
        }
        for i in order[:3]
    ]

    class_mask = np.zeros((h, w), dtype=np.uint8)
    total_cloud_px = int(cloud_mask.sum())
    comp_conf_by_tax: dict[int, list[tuple[int, float]]] = {}

    if total_cloud_px > 0:
        sizes = np.bincount(labeled.ravel())
        sizes[0] = 0
        if len(valid_majors) >= 2:
            assigned = np.zeros((h, w), dtype=bool)
            centers = np.array([[m[3], m[4]] for m in valid_majors], dtype=np.float32)
            for comp_id, tax_id, conf, _, _ in valid_majors:
                reg = labeled == comp_id
                class_mask[reg] = tax_id
                assigned |= reg
                comp_conf_by_tax.setdefault(tax_id, []).append((int(sizes[comp_id]), conf))
            unassigned = cloud_mask & (~assigned)
            if np.any(unassigned):
                for u_id in np.unique(labeled[unassigned]):
                    if u_id == 0:
                        continue
                    cy, cx = ndimage.center_of_mass(labeled == u_id)
                    nearest = int(np.argmin(np.sum((centers - np.array([cy, cx], dtype=np.float32)) ** 2, axis=1)))
                    _, tax_id, conf, _, _ = valid_majors[nearest]
                    class_mask[labeled == u_id] = tax_id
                    comp_conf_by_tax.setdefault(tax_id, []).append((int(sizes[u_id]), conf))
        else:
            best_i = int(order[0])
            tax_id = int(IDX_TO_TAX.get(best_i, best_i + 1))
            class_mask[cloud_mask] = tax_id
            comp_conf_by_tax[tax_id] = [(total_cloud_px, float(global_probs[best_i]))]

    # Mark background strictly as 12 (never rendered in UI, cleanly stored in mask)
    class_mask[bg_mask] = 12

    total_px = float(h * w)
    clouds_summary: list[dict[str, Any]] = []
    for tax_id in sorted(np.unique(class_mask).tolist()):
        if tax_id in (0, 12) or tax_id not in CLOUD_META:
            continue
        reg = class_mask == tax_id
        px_n = int(reg.sum())
        cy, cx = ndimage.center_of_mass(reg)
        confs = comp_conf_by_tax.get(tax_id, [(px_n, 0.5)])
        w_conf = sum(n * c for n, c in confs) / max(1, sum(n for n, _ in confs))
        meta = CLOUD_META[tax_id]
        clouds_summary.append(
            {
                "taxonomy_id": int(tax_id),
                "code": meta["code"],
                "name": meta["name"],
                "coverage_pct": round(px_n / total_px * 100.0, 2),
                "cloud_share_pct": round(px_n / max(1, total_cloud_px) * 100.0, 1),
                "confidence": round(float(w_conf), 4),
                "centroid_xy": [round(float(cx) / w, 4), round(float(cy) / h, 4)],
            }
        )
    clouds_summary.sort(key=lambda item: -item["coverage_pct"])

    # Encode lossless single-channel PNG mask as base64
    buf = io.BytesIO()
    Image.fromarray(class_mask, mode="L").save(buf, format="PNG", compress_level=6)
    mask_png_b64 = base64.b64encode(buf.getvalue()).decode("ascii")

    color_profile = classify_color_mood(rgb_np)
    payload: dict[str, Any] = {
        "width": w,
        "height": h,
        "total_cloud_cover": round(total_cloud_px / total_px * 100.0, 2),
        "primary_cloud_id": clouds_summary[0]["taxonomy_id"] if clouds_summary else None,
        "primary_cloud_code": clouds_summary[0]["code"] if clouds_summary else None,
        "clouds": clouds_summary,
        "global_top3": global_top3,
        "engine_mode": "hf_zerogpu_seg3_cls_v1",
        "mask_png_b64": mask_png_b64,
        **color_profile,
    }
    preview = _build_preview(rgb_np, class_mask)
    return preview, payload


with gr.Blocks(title="Aurelia Skies Cloud API") as demo:
    gr.Markdown(
        "# Aurelia Skies — ZeroGPU Cloud API\n"
        "Upload a sky photo to get a pixel-level cloud mask (`0=sky`, `1..11=cloud types`, `12=background`), "
        "sunset color mood, palette, and cloud distribution.\n\n"
        "Uses a single **10s `@spaces.GPU` reservation** per image to conserve free-tier ZeroGPU quota."
    )
    with gr.Row():
        with gr.Column():
            in_img = gr.Image(type="pil", label="Sky Image")
            in_thr = gr.Slider(0.15, 0.85, value=0.50, step=0.01, label="Cloud Threshold")
            in_key = gr.Textbox(label="API Key (if required)", type="password")
            run_btn = gr.Button("Analyze Sky", variant="primary")
        with gr.Column():
            out_img = gr.Image(type="pil", label="Cloud Mask Preview")
            out_json = gr.JSON(label="Analysis JSON")

    run_btn.click(
        fn=analyze_sky_image,
        inputs=[in_img, in_thr, in_key],
        outputs=[out_img, out_json],
        api_name="analyze",
    )


if __name__ == "__main__":
    demo.launch()

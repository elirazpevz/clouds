"""EXIF capture date extraction and sky color palette / mood analysis."""

from __future__ import annotations

import colorsys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image

from .cloud_catalog import COLOR_MOOD_BY_KEY


def _parse_exif_date(raw_val: Any) -> str | None:
    if not raw_val:
        return None
    text = str(raw_val).strip().replace("\x00", "")
    # Standard EXIF format: "YYYY:MM:DD HH:MM:SS"
    for fmt in ("%Y:%m:%d %H:%M:%S", "%Y-%m-%d %H:%M:%S", "%Y:%m:%d", "%Y-%m-%d"):
        try:
            dt = datetime.strptime(text[:19], fmt)
            if 1990 <= dt.year <= 2100:
                return dt.strftime("%Y-%m-%d")
        except ValueError:
            continue
    return None


def extract_capture_date(image_path: Path) -> str:
    """Extract ISO capture date (`YYYY-MM-DD`) from EXIF metadata, including SubIFD."""
    try:
        with Image.open(image_path) as img:
            exif = img.getexif()
            if exif:
                # In Pillow, DateTimeOriginal (36867) lives inside Exif SubIFD (0x8769)
                sub_ifd = None
                try:
                    sub_ifd = exif.get_ifd(0x8769)
                except Exception:  # noqa: BLE001
                    sub_ifd = None

                candidates = []
                if sub_ifd:
                    candidates.extend([sub_ifd.get(36867), sub_ifd.get(36868)])
                candidates.extend([exif.get(36867), exif.get(36868), exif.get(306)])

                for raw in candidates:
                    parsed = _parse_exif_date(raw)
                    if parsed:
                        return parsed
    except Exception:  # noqa: BLE001
        pass

    return datetime.now(timezone.utc).strftime("%Y-%m-%d")


def _rgb_to_hex(rgb: tuple[int, int, int]) -> str:
    return f"#{rgb[0]:02X}{rgb[1]:02X}{rgb[2]:02X}"


def extract_dominant_palette(rgb: np.ndarray, n_colors: int = 5) -> list[str]:
    """Extract dominant hex color swatches via PIL median-cut quantization."""
    small = Image.fromarray(rgb, mode="RGB").resize((64, 64), Image.Resampling.BILINEAR)
    quant = small.quantize(colors=n_colors, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    raw_pal = quant.getpalette() or []
    counts = quant.getcolors(maxcolors=256) or []
    counts.sort(key=lambda item: -item[0])

    swatches: list[str] = []
    for _, idx in counts:
        base = idx * 3
        if base + 2 >= len(raw_pal):
            continue
        r, g, b = int(raw_pal[base]), int(raw_pal[base + 1]), int(raw_pal[base + 2])
        swatches.append(_rgb_to_hex((r, g, b)))
        if len(swatches) >= n_colors:
            break

    while len(swatches) < n_colors:
        swatches.append(swatches[-1] if swatches else "#E8D7CE")
    return swatches


def classify_color_mood(rgb: np.ndarray) -> dict[str, Any]:
    """Classify an image's sky atmosphere into one of 6 poetic color moods."""
    h = rgb.shape[0]
    # Focus on the upper 75% of the frame to emphasize sky + clouds over ground silhouettes
    sky_region = rgb[: max(1, int(h * 0.75)), :, :]
    small = np.asarray(
        Image.fromarray(sky_region, mode="RGB").resize((48, 36), Image.Resampling.BILINEAR),
        dtype=np.float32,
    ) / 255.0

    r = small[..., 0]
    g = small[..., 1]
    b = small[..., 2]
    warmth = float(np.mean(r - b))  # positive = warm sunset/gold, negative = cool blue/twilight

    flat = small.reshape(-1, 3)
    # Vectorized-ish HSV sample
    cmax = flat.max(axis=1)
    cmin = flat.min(axis=1)
    delta = cmax - cmin
    sat = np.where(cmax > 1e-5, delta / np.maximum(cmax, 1e-5), 0.0)
    val = cmax

    # Filter out very dark borders / silhouettes when measuring dominant sky hue
    lit_mask = val > 0.14
    if lit_mask.sum() < 16:
        lit_mask = np.ones_like(val, dtype=bool)

    sat_lit = sat[lit_mask]
    val_lit = val[lit_mask]
    mean_sat = float(np.mean(sat_lit))
    mean_val = float(np.mean(val_lit))

    # Focus hue calculation on chromatic pixels weighted by saturation
    chroma_mask = lit_mask & (sat > 0.16)
    if chroma_mask.sum() >= 24:
        chroma_rgb = flat[chroma_mask]
        hues = np.array([colorsys.rgb_to_hsv(float(p[0]), float(p[1]), float(p[2]))[0] * 360.0 for p in chroma_rgb])
        weights = sat[chroma_mask]
        # Circular mean hue
        rads = np.deg2rad(hues)
        dom_hue = float(np.rad2deg(np.arctan2(np.sum(weights * np.sin(rads)), np.sum(weights * np.cos(rads)))) % 360.0)
        warm_share = float(np.mean((hues <= 58.0) | (hues >= 305.0)))
        rose_share = float(np.mean((hues >= 312.0) | (hues <= 18.0)))
        lavender_share = float(np.mean((hues >= 248.0) & (hues < 322.0)))
        blue_share = float(np.mean((hues >= 182.0) & (hues < 248.0)))
    else:
        dom_hue = 210.0
        warm_share = 0.0
        rose_share = 0.0
        lavender_share = 0.0
        blue_share = 0.0

    # Mood decision tuned for sky photography
    if mean_sat < 0.19:
        mood_key = "warm_ivory" if mean_val >= 0.58 else "twilight_mist"
    elif rose_share >= 0.28 and warmth > 0.04:
        mood_key = "blush_sunset"
    elif warmth > 0.08 or (warm_share >= 0.45 and 16.0 <= dom_hue <= 62.0):
        mood_key = "golden_hour"
    elif lavender_share >= 0.30 and mean_val < 0.72:
        mood_key = "lavender_dusk"
    elif mean_val < 0.44 and warmth < 0.02:
        mood_key = "twilight_mist"
    elif blue_share >= 0.35 or (178.0 <= dom_hue <= 255.0):
        mood_key = "azure_day"
    elif warmth >= 0.0:
        mood_key = "blush_sunset" if (dom_hue >= 300.0 or dom_hue <= 22.0) else "golden_hour"
    else:
        mood_key = "lavender_dusk"

    mood = COLOR_MOOD_BY_KEY[mood_key]
    palette = extract_dominant_palette(rgb, n_colors=5)

    return {
        "color_mood": mood_key,
        "color_mood_label": mood["label"],
        "color_mood_hex": mood["swatch_hex"],
        "dominant_hue": round(dom_hue, 1),
        "warmth": round(warmth, 4),
        "palette": palette,
    }

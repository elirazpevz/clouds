"""Self-contained cloud metadata & sky color mood classifier for HF Space."""

from __future__ import annotations

import colorsys
from typing import Any

import numpy as np
from PIL import Image

CLOUD_META: dict[int, dict[str, str]] = {
    1: {"code": "Cu", "name": "Cumulus", "hex": "#F4B4B0"},
    2: {"code": "Ci", "name": "Cirrus", "hex": "#E2C37F"},
    3: {"code": "Cs", "name": "Cirrostratus", "hex": "#D5BFE6"},
    4: {"code": "Cc", "name": "Cirrocumulus", "hex": "#F2C39A"},
    5: {"code": "Sc", "name": "Stratocumulus", "hex": "#EBAFA0"},
    6: {"code": "Ac", "name": "Altocumulus", "hex": "#D8A6CB"},
    7: {"code": "St", "name": "Stratus", "hex": "#CBB2C7"},
    8: {"code": "As", "name": "Altostratus", "hex": "#B9B2DA"},
    9: {"code": "Ns", "name": "Nimbostratus", "hex": "#9F93B8"},
    10: {"code": "Cb", "name": "Cumulonimbus", "hex": "#DC8E9A"},
    11: {"code": "Ct", "name": "Contrail", "hex": "#D9A98C"},
}

MOOD_META: dict[str, dict[str, str]] = {
    "golden_hour": {"label": "Golden Hour", "hex": "#F0B97A"},
    "blush_sunset": {"label": "Blush Sunset", "hex": "#EAA3B1"},
    "lavender_dusk": {"label": "Lavender Dusk", "hex": "#C8B3DC"},
    "azure_day": {"label": "Azure Day", "hex": "#9CC4E4"},
    "warm_ivory": {"label": "Warm Ivory", "hex": "#EDE0D2"},
    "twilight_mist": {"label": "Twilight Mist", "hex": "#9DA5B8"},
}


def _rgb_to_hex(rgb: tuple[int, int, int]) -> str:
    return f"#{rgb[0]:02X}{rgb[1]:02X}{rgb[2]:02X}"


def extract_dominant_palette(rgb: np.ndarray, n_colors: int = 5) -> list[str]:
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
        swatches.append(_rgb_to_hex((int(raw_pal[base]), int(raw_pal[base + 1]), int(raw_pal[base + 2]))))
        if len(swatches) >= n_colors:
            break
    while len(swatches) < n_colors:
        swatches.append(swatches[-1] if swatches else "#E8D7CE")
    return swatches


def classify_color_mood(rgb: np.ndarray) -> dict[str, Any]:
    h = rgb.shape[0]
    sky_region = rgb[: max(1, int(h * 0.75)), :, :]
    small = (
        np.asarray(
            Image.fromarray(sky_region, mode="RGB").resize((48, 36), Image.Resampling.BILINEAR),
            dtype=np.float32,
        )
        / 255.0
    )

    warmth = float(np.mean(small[..., 0] - small[..., 2]))
    flat = small.reshape(-1, 3)
    cmax = flat.max(axis=1)
    cmin = flat.min(axis=1)
    delta = cmax - cmin
    sat = np.where(cmax > 1e-5, delta / np.maximum(cmax, 1e-5), 0.0)
    val = cmax

    lit_mask = val > 0.14
    if lit_mask.sum() < 16:
        lit_mask = np.ones_like(val, dtype=bool)
    mean_sat = float(np.mean(sat[lit_mask]))
    mean_val = float(np.mean(val[lit_mask]))

    chroma_mask = lit_mask & (sat > 0.16)
    if chroma_mask.sum() >= 24:
        chroma_rgb = flat[chroma_mask]
        hues = np.array(
            [colorsys.rgb_to_hsv(float(p[0]), float(p[1]), float(p[2]))[0] * 360.0 for p in chroma_rgb]
        )
        weights = sat[chroma_mask]
        rads = np.deg2rad(hues)
        dom_hue = float(
            np.rad2deg(np.arctan2(np.sum(weights * np.sin(rads)), np.sum(weights * np.cos(rads)))) % 360.0
        )
        warm_share = float(np.mean((hues <= 58.0) | (hues >= 305.0)))
        rose_share = float(np.mean((hues >= 312.0) | (hues <= 18.0)))
        lavender_share = float(np.mean((hues >= 248.0) & (hues < 322.0)))
        blue_share = float(np.mean((hues >= 182.0) & (hues < 248.0)))
    else:
        dom_hue = 210.0
        warm_share = rose_share = lavender_share = blue_share = 0.0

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

    mood = MOOD_META[mood_key]
    return {
        "color_mood": mood_key,
        "color_mood_label": mood["label"],
        "color_mood_hex": mood["hex"],
        "dominant_hue": round(dom_hue, 1),
        "warmth": round(warmth, 4),
        "palette": extract_dominant_palette(rgb, n_colors=5),
    }

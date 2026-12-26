# SWIMxxx Sky/Cloud Segmentation — EDA Report

- **Generated (UTC):** `2026-12-25T12:19:11+00:00`
- **Source Root:** `data/raw/SWIMxxx/extracted`
- **Elapsed Time:** 58.46s

## 1. Key Findings & Leakage Prevention

- **SWINySEG is redundant with SWIMSEG + SWINSEG:** 6,768 images = **1,128 unique base IDs × 6 augmented copies** (`copies_per_base_id={6: 1128}`).
  - Sampled pixel MAE vs. `SWIMSEG` (day, n=51): mean **`0.899`**, max **`1.087`**.
  - Sampled pixel MAE vs. `SWINSEG` (night, n=23): mean **`0.877`**, max **`1.089`**.
  - **Decision:** Train strictly on original higher-res **`SWIMSEG` (1,013 day, 600×600 PNG)** + **`SWINSEG` (115 night, 500×500 JPG)** + **`SHWIMSEG` (52 HDR, 500×500 JPG)** = **1,180 unique scenes** (exclude `SWINySEG` from splitting to prevent 6× leakage; exclude `SWIMCAT` because it contains patch labels, not masks).
- **Mask polarity verified:** `0` = **sky**, `255` (`>= 128`) = **cloud**. Note that `SWINSEG` masks are JPEG-compressed grayscale, so always binarize with `>= 128`.
- **Temporal grouping recommended:** Multiple images in `SWIMSEG` / `SWINSEG` / `SHWIMSEG` share capture dates — split by **capture date** (`GroupShuffleSplit`/date-grouped stratification) so adjacent frames from the same sky hemisphere never leak between train, val, and test!

## 2. Dataset Summary (Unique Non-Augmented Scenes)

| Subset | Images | Dates | Resolutions | Non-Binary Masks | Corrupt / Mismatch | Cloud % | Sky % | Luma Mean | RGB Mean (0-1) |
| --- | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | --- |
| `SWIMSEG (day)` | 1,013 | 17 | `600x600:1013` | 0 | 0 / 0 | 54.5% | 45.5% | 142.3 | `[0.4808, 0.5728, 0.6849]` |
| `SWINSEG (night)` | 115 | 38 | `500x500:115` | 115 | 0 / 0 | 46.7% | 53.3% | 93.6 | `[0.4077, 0.3552, 0.3206]` |
| `SHWIMSEG (HDR)` | 52 | 8 | `500x500:52` | 0 | 0 / 0 | 56.9% | 43.1% | 97.1 | `[0.3659, 0.3819, 0.4149]` |

- **SHWIMSEG extra exposures available:** `156` LDR cropped (3 exposures per scene) — can optionally be used later as exposure augmentation.
- **SWIMCAT patch classification images (not used for binary segmentation):** `784`.

## 3. Diagnostic Plots

![SWIMxxx Overview](swim_overview.png)

![Mask Polarity Verification](swim_mask_verification.png)

![SWINySEG Augmentation Proof](swinyseg_augmentation_proof.png)

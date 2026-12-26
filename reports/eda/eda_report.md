# CCSN Cloud Classifier — Exploratory Data Analysis (EDA) Report

- **Generated (UTC):** `2026-12-20T15:23:33+00:00`
- **Task:** 11-class image-level cloud classification (CCSN labels only)
- **Dataset Directory:** `data/raw` (skipped unconfigured: `GCD`)
- **Golden Holdout:** `data/raw/golden` (33 images excluded, MD5 overlap: `0`)
- **Elapsed Time:** 35.35s

> Note: `0: sky` and `12: background` remain in `configs/taxonomy.yaml` for future segmentation, but the CCSN classifier outputs strictly the 11 cloud classes (`Cu`, `Ci`, `Cs`, `Cc`, `Sc`, `Ac`, `St`, `As`, `Ns`, `Cb`, `Ct`).

## 1. Integrity, Duplicates & Leakage Audit

| Metric | Value |
| --- | ---: |
| Total raw CCSN images | 2,543 |
| Manually labeled golden images held out (exact MD5) | 33 |
| Train vs. golden exact MD5 overlap (must be 0) | 0 |
| Train vs. golden visual-duplicate leaks caught (MAE < 5.0) | 4 |
| CCSN pool scanned (before dedup) | 2,510 |
| Readable / Corrupted / Non-RGB | 2,510 / 0 / 0 |
| Exact MD5 duplicate groups (same-class / label-conflict) | 17 (14 / 3) |
| Verified visual-dup pairs (dHash <= 6 & MAE < 5.0) | 181 (43 same-class, 138 cross-class) |
| Visual-dup clusters (same-class / cross-class conflicts) | 148 (34 / 114) |
| Recommended clean pool (leak-free & unambiguous) | **2,228** |

### Golden Visual-Duplicate Leaks Caught Inside CCSN (Excluded from Training)

| Golden Image | Hidden CCSN Copy | CCSN Class | dHash | MAE (64x64) |
| --- | --- | --- | ---: | ---: |
| `As-N134.jpg` | `CCSN/CCSN_v2/Cs/Cs-N175.jpg` | `Cs` | 5 | 3.736 |
| `Ci-N003.jpg` | `CCSN/CCSN_v2/As/As-N028.jpg` | `As` | 0 | 0.033 |
| `Ci-N013.jpg` | `CCSN/CCSN_v2/Cu/Cu-N164.jpg` | `Cu` | 0 | 0.102 |
| `Ci-N035.jpg` | `CCSN/CCSN_v2/St/St-N159.jpg` | `St` | 0 | 0.241 |

### Exact MD5 Duplicate Groups

| MD5 (prefix) | Type | Files |
| --- | --- | --- |
| `842ea1d663` | **LABEL-CONFLICT (drop both)** | `Ac-N186.jpg` (Ac), `As-N139.jpg` (As) |
| `b1a4d48125` | **LABEL-CONFLICT (drop both)** | `Ac-N202.jpg` (Ac), `As-N175.jpg` (As) |
| `642845ca94` | **LABEL-CONFLICT (drop both)** | `Cc-N179.jpg` (Cc), `Cs-N244.jpg` (Cs) |
| `89a1fd8450` | same-class (keep 1) | `As-N082.jpg` (As), `As-N085.jpg` (As) |
| `9b184f29ee` | same-class (keep 1) | `Cb-N035.jpg` (Cb), `Cb-N120.jpg` (Cb) |
| `215b30a06f` | same-class (keep 1) | `Cb-N073.jpg` (Cb), `Cb-N240.jpg` (Cb) |
| `a694c85887` | same-class (keep 1) | `Cb-N084.jpg` (Cb), `Cb-N228.jpg` (Cb) |
| `2520f0f5ea` | same-class (keep 1) | `Cb-N151.jpg` (Cb), `Cb-N164.jpg` (Cb) |
| `54f884b204` | same-class (keep 1) | `Cb-N158.jpg` (Cb), `Cb-N186.jpg` (Cb) |
| `da22ebb43f` | same-class (keep 1) | `Cb-N217.jpg` (Cb), `Cb-N225.jpg` (Cb) |
| `90d00dc038` | same-class (keep 1) | `Cc-N250.jpg` (Cc), `Cc-N251.jpg` (Cc) |
| `9342d5d84c` | same-class (keep 1) | `Cc-N261.jpg` (Cc), `Cc-N262.jpg` (Cc) |
| `f4416865bc` | same-class (keep 1) | `Cu-N019.jpg` (Cu), `Cu-N037.jpg` (Cu) |
| `60a9a52b26` | same-class (keep 1) | `Cu-N029.jpg` (Cu), `Cu-N039.jpg` (Cu) |
| `0428b34dbf` | same-class (keep 1) | `Cu-N031.jpg` (Cu), `Cu-N171.jpg` (Cu) |
| `d1c5ea2666` | same-class (keep 1) | `Cu-N038.jpg` (Cu), `Cu-N178.jpg` (Cu) |
| `e52b1b46fb` | same-class (keep 1) | `Cu-N050.jpg` (Cu), `Cu-N176.jpg` (Cu) |

### Verified Visual Duplicate Pairs (dHash <= 6 & MAE < 5.0, top 15)

| MAE (64x64) | dHash | Type | File A | File B |
| ---: | ---: | --- | --- | --- |
| 0.000 | 0 | cross-class | `Ac-N186.jpg` (Ac) | `As-N139.jpg` (As) |
| 0.000 | 0 | cross-class | `Ac-N202.jpg` (Ac) | `As-N175.jpg` (As) |
| 0.000 | 0 | cross-class | `Cc-N179.jpg` (Cc) | `Cs-N244.jpg` (Cs) |
| 0.001 | 0 | cross-class | `As-N032.jpg` (As) | `Cb-N082.jpg` (Cb) |
| 0.007 | 0 | cross-class | `Cc-N132.jpg` (Cc) | `Ns-N111.jpg` (Ns) |
| 0.011 | 0 | cross-class | `Ac-N182.jpg` (Ac) | `As-N150.jpg` (As) |
| 0.014 | 0 | cross-class | `Ci-N062.jpg` (Ci) | `Cs-N150.jpg` (Cs) |
| 0.016 | 2 | cross-class | `Cb-N219.jpg` (Cb) | `Cu-N036.jpg` (Cu) |
| 0.017 | 0 | cross-class | `Cs-N039.jpg` (Cs) | `Sc-N257.jpg` (Sc) |
| 0.021 | 2 | cross-class | `As-N149.jpg` (As) | `Cu-N182.jpg` (Cu) |
| 0.025 | 0 | cross-class | `Ns-N175.jpg` (Ns) | `St-N185.jpg` (St) |
| 0.026 | 0 | cross-class | `As-N075.jpg` (As) | `St-N113.jpg` (St) |
| 0.028 | 2 | cross-class | `Cc-N122.jpg` (Cc) | `Cs-N167.jpg` (Cs) |
| 0.029 | 0 | cross-class | `As-N159.jpg` (As) | `Cb-N007.jpg` (Cb) |
| 0.031 | 0 | cross-class | `Cc-N012.jpg` (Cc) | `Cs-N049.jpg` (Cs) |

## 2. Class Distribution & Imbalance (11 CCSN Classes)

- **Clean Pool Imbalance Ratio (max / min):** `2.44x`

| Cls Idx | Tax ID | Class | Raw Total | Golden Holdout | Pool (Pre-Dedup) | Clean Pool | Share (%) | Suggested Weight |
| ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 1 | `Cu` | 182 | 3 | 179 | **155** | 6.96% | `1.31` |
| 1 | 2 | `Ci` | 139 | 3 | 136 | **126** | 5.66% | `1.61` |
| 2 | 3 | `Cs` | 287 | 3 | 284 | **244** | 10.95% | `0.83` |
| 3 | 4 | `Cc` | 268 | 3 | 265 | **234** | 10.50% | `0.87` |
| 4 | 5 | `Sc` | 340 | 3 | 337 | **308** | 13.82% | `0.66` |
| 5 | 6 | `Ac` | 221 | 3 | 218 | **205** | 9.20% | `0.99` |
| 6 | 7 | `St` | 202 | 3 | 199 | **157** | 7.05% | `1.29` |
| 7 | 8 | `As` | 188 | 3 | 185 | **159** | 7.14% | `1.27` |
| 8 | 9 | `Ns` | 274 | 3 | 271 | **229** | 10.28% | `0.88` |
| 9 | 10 | `Cb` | 242 | 3 | 239 | **218** | 9.78% | `0.93` |
| 10 | 11 | `Ct` | 200 | 3 | 197 | **193** | 8.66% | `1.05` |

![Class Distribution](class_distribution.png)

## 3. Resolution Shortcut & Aspect-Ratio Audit

- **Aspect Ratios (min / med / max):** `[1.0, 1.0, 1.0]` (100% 1:1 square)
- **Resolutions:** `400x400`: 2,300 (91.6%), `256x256`: 210 (8.4%)
- **JPEG File Size (p5 / med / p95):** `[9.5, 43.3, 67.8]` KB

| Class | Total | 400x400 | 256x256 | 256x256 Share (%) |
| --- | ---: | ---: | ---: | ---: |
| `Cu` | 179 | 179 | 0 | 0.0% |
| `Ci` | 136 | 136 | 0 | 0.0% |
| `Cs` | 284 | 237 | 47 | 16.5% |
| `Cc` | 265 | 175 | 90 | 34.0% |
| `Sc` | 337 | 337 | 0 | 0.0% |
| `Ac` | 218 | 218 | 0 | 0.0% |
| `St` | 199 | 199 | 0 | 0.0% |
| `As` | 185 | 185 | 0 | 0.0% |
| `Ns` | 271 | 198 | 73 | 26.9% |
| `Cb` | 239 | 239 | 0 | 0.0% |
| `Ct` | 197 | 197 | 0 | 0.0% |

![Resolution Shortcut Audit](resolution_shortcut_audit.png)

## 4. Color, Brightness, Normalization & Spatial Bias

- **CCSN Pool RGB Mean (0-1):** `[0.4805, 0.5228, 0.5599]`  |  **Std (0-1):** `[0.2621, 0.2386, 0.2562]`
- **Dark Outliers (<35):** `6`  |  **Bright Outliers (>225):** `5`  |  **Near-Black >15%:** `77`

| Class | N | RGB Mean (0-1) | Luma Mean +/- Std | Top Luma | Bot Luma | Top (B-R) | Dark | Black>15% |
| --- | ---: | --- | --- | ---: | ---: | ---: | ---: | ---: |
| `Cu` | 179 | `[0.443, 0.5115, 0.5575]` | 126.5 +/- 29.2 | 131.5 | 121.6 | +45.3 | 0 | 4 |
| `Ci` | 136 | `[0.4348, 0.5292, 0.6308]` | 130.7 +/- 24.9 | 123.8 | 137.6 | +63.4 | 0 | 0 |
| `Cs` | 284 | `[0.5252, 0.5718, 0.6094]` | 142.8 +/- 30.4 | 152.2 | 133.4 | +37.0 | 0 | 6 |
| `Cc` | 265 | `[0.4955, 0.5818, 0.6746]` | 144.5 +/- 26.5 | 141.8 | 147.3 | +54.7 | 0 | 4 |
| `Sc` | 337 | `[0.5058, 0.5299, 0.5158]` | 132.9 +/- 39.0 | 156.5 | 109.2 | +12.6 | 1 | 10 |
| `Ac` | 218 | `[0.4863, 0.5249, 0.5823]` | 132.6 +/- 33.2 | 140.5 | 124.7 | +33.8 | 0 | 17 |
| `St` | 199 | `[0.5473, 0.5727, 0.5838]` | 144.4 +/- 33.0 | 165.3 | 123.6 | +18.6 | 0 | 2 |
| `As` | 185 | `[0.4976, 0.4575, 0.4578]` | 119.7 +/- 39.5 | 128.6 | 110.8 | -2.0 | 1 | 18 |
| `Ns` | 271 | `[0.5081, 0.5331, 0.5334]` | 132.4 +/- 32.7 | 148.4 | 116.4 | +13.9 | 0 | 4 |
| `Cb` | 239 | `[0.4198, 0.4348, 0.4446]` | 110.0 +/- 30.2 | 126.6 | 93.5 | +15.9 | 3 | 10 |
| `Ct` | 197 | `[0.3803, 0.493, 0.6186]` | 120.8 +/- 28.2 | 108.8 | 132.8 | +70.7 | 1 | 2 |

![Color, Brightness & Horizon Bias](color_brightness_horizon.png)

## 5. Visual Verification & Data Quality Grids

![Data Quality Audit](data_quality_grid.png)

![Average Images](average_images.png)

### Random 4x4 Sample Grids

- `sample_grids/grid_Cu.png`
- `sample_grids/grid_Ci.png`
- `sample_grids/grid_Cs.png`
- `sample_grids/grid_Cc.png`
- `sample_grids/grid_Sc.png`
- `sample_grids/grid_Ac.png`
- `sample_grids/grid_St.png`
- `sample_grids/grid_As.png`
- `sample_grids/grid_Ns.png`
- `sample_grids/grid_Cb.png`
- `sample_grids/grid_Ct.png`

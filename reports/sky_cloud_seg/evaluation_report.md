# Sky/Cloud Binary Segmentation — Evaluation Report

- **Generated (UTC):** `2026-12-25T14:08:21+00:00`
- **Architecture:** `ConvNeXtFPN` (`convnext_small.fb_in22k_ft_in1k`, input `384x384`)
- **Saved Weights:** `models/sky_cloud_seg/best_model.pt`
- **Best Epoch:** `10` (Val mIoU: `81.78%`, Val Dice: `89.90%`)
- **Training Time:** `604.8s` on `NVIDIA GeForce RTX 5060 Laptop GPU`

## 1. Date-Grouped Leak-Free Split (SWIMSEG + SWINSEG)

| Split | Total | SWIMSEG (Day) | SWINSEG (Night) | Capture Dates |
| --- | ---: | ---: | ---: | ---: |
| Train | 774 | 694 | 80 | 40 |
| Val | 182 | 164 | 18 | 7 |
| Test | 172 | 155 | 17 | 8 |

## 2. Held-Out SWIM Test Performance

| Evaluation | Subset | mIoU | Cloud IoU | Sky IoU | Dice/F1 | Pixel Acc | Brier |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Single-view | Overall | 90.44% | 89.75% | 91.13% | 94.60% | 95.01% | 0.0367 |
| **H-Flip TTA** | **Overall** | **90.46%** | **89.78%** | **91.15%** | **94.61%** | **95.02%** | **0.0366** |
| H-Flip TTA | Day (SWIMSEG) | 91.25% | 90.70% | 91.80% | 95.12% | 95.44% | 0.0330 |
| H-Flip TTA | Night (SWINSEG) | 83.36% | 80.75% | 85.97% | 89.35% | 91.17% | 0.0690 |

## 3. Zero-Shot Domain Transfer to 33 Golden CCSN Masks (`background` ignored)

| Metric | Score |
| --- | ---: |
| Global mIoU | **63.15%** |
| Mean per-image mIoU | 60.19% |
| Cloud IoU | 68.07% |
| Sky IoU | 58.24% |
| Cloud Dice / F1 | 81.00% |
| Pixel Accuracy | 77.91% |
| Precision / Recall (cloud) | 91.84% / 72.45% |
| Brier score (calibration) | 0.1799 |

## 4. Diagnostic Plots

![Training Curves](training_curves.png)

![SWIM Test Overlays](swim_test_overlays.png)

![CCSN Golden Transfer](ccsn_golden_transfer.png)

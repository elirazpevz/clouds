# CCSN 11-Class Cloud Classifier — Evaluation Report

- **Generated (UTC):** `2026-12-23T15:39:10+00:00`
- **Model Architecture:** `convnext_small.fb_in22k_ft_in1k` (Image size: `256x256`)
- **Saved Weights:** `models/ccsn_classifier/best_model.pt`
- **Best Epoch:** `28` (Val Acc: `63.77%`, Val Macro-F1: `61.55%`)
- **Training Time:** `938.2s` on `NVIDIA GeForce RTX 5060 Laptop GPU`
- **Output Classes (11 CCSN cloud types only):** `Cu`, `Ci`, `Cs`, `Cc`, `Sc`, `Ac`, `St`, `As`, `Ns`, `Cb`, `Ct`

## 1. Clean Leak-Free Split Summary

| Split / Exclusion | Count |
| --- | ---: |
| Raw CCSN pool (before dedup, 33 golden MD5 already excluded) | 2,510 |
| Hidden golden visual-duplicate leaks removed | 4 |
| Cross-class visual-duplicate conflict images removed | 243 (114 clusters) |
| Redundant same-class duplicate images removed | 35 |
| **Train / Val / Test (clean, leak-free)** | **1,559 / 334 / 335** |

## 2. Held-Out Test Set Performance

| Evaluation Mode | Top-1 Acc | Top-3 Acc | Macro-F1 | Weighted-F1 | Loss |
| --- | ---: | ---: | ---: | ---: | ---: |
| Single-view | 59.40% | 84.78% | 56.75% | 58.40% | 1.3332 |
| **H-Flip TTA** | **59.40%** | **85.07%** | **56.77%** | **58.27%** | 1.3404 |

### Per-Class Test Metrics (H-Flip TTA)

| Class | Tax ID | Support | Precision | Recall | F1-Score |
| --- | ---: | ---: | ---: | ---: | ---: |
| `Cu` | 1 | 23 | 46.43% | 56.52% | 50.98% |
| `Ci` | 2 | 19 | 48.00% | 63.16% | 54.55% |
| `Cs` | 3 | 37 | 68.18% | 40.54% | 50.85% |
| `Cc` | 4 | 35 | 48.48% | 45.71% | 47.06% |
| `Sc` | 5 | 46 | 70.00% | 76.09% | 72.92% |
| `Ac` | 6 | 31 | 47.62% | 32.26% | 38.46% |
| `St` | 7 | 23 | 30.00% | 26.09% | 27.91% |
| `As` | 8 | 24 | 62.50% | 41.67% | 50.00% |
| `Ns` | 9 | 35 | 58.54% | 68.57% | 63.16% |
| `Cb` | 10 | 33 | 60.78% | 93.94% | 73.81% |
| `Ct` | 11 | 29 | 96.43% | 93.10% | 94.74% |

## 3. Diagnostic Plots

![Training Curves](training_curves.png)

![Confusion Matrix](confusion_matrix_test.png)

![Per-Class Metrics](per_class_metrics_test.png)

![Misclassified Test Samples](misclassified_test_grid.png)

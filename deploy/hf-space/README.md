---
title: Aurelia Skies Cloud API
emoji: ☁️
colorFrom: pink
colorTo: yellow
sdk: gradio
sdk_version: 5.29.0
app_file: app.py
suggested_hardware: zero-a10g
pinned: false
---

# Aurelia Skies — ZeroGPU Cloud Segmentation API

Runs the 3-class (`sky / cloud / background`) `ConvNeXtFPN3Class` segmentation model together with the 11-class `CCSN` cloud genus classifier on **Hugging Face ZeroGPU** (free tier).

- **Minimal GPU quota:** Every image runs in **one** `@spaces.GPU(duration=10)` call — reserving only 10 seconds instead of the default 60 seconds, with all image decoding, PNG encoding, and color analysis executed on CPU.
- **API Endpoint:** `POST /gradio_api/call/analyze` or via `@gradio/client` (`api_name="/analyze"`).

## Space Settings

- **Variable `HF_MODEL_REPO`**: Hugging Face Model Repo containing `sky_cloud_bg_seg/best_model.pt` and `ccsn_classifier/best_model.pt` (e.g. `your-user/aurelia-clouds-models`).
- **Secret `INFERENCE_API_KEY`** *(optional)*: Shared bearer secret checked on `/analyze`.
- **Secret `HF_TOKEN`** *(optional)*: Only needed if `HF_MODEL_REPO` is private.

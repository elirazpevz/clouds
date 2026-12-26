#!/usr/bin/env python3
"""Upload Aurelia Skies model weights + ZeroGPU Gradio Space to Hugging Face.

Usage:
    huggingface-cli login   # (or set HF_TOKEN env var with write permission)
    .venv/Scripts/python.exe deploy/hf-space/push_to_hf.py --username YOUR_HF_USERNAME
"""

from __future__ import annotations

import argparse
import os
import secrets
from pathlib import Path

from huggingface_hub import HfApi

SPACE_DIR = Path(__file__).resolve().parent
REPO_ROOT = SPACE_DIR.parent.parent


def main() -> int:
    p = argparse.ArgumentParser(description="Publish model checkpoints and ZeroGPU Gradio Space to Hugging Face.")
    p.add_argument("--username", required=True, help="Your Hugging Face username or org.")
    p.add_argument("--model-repo", default="clouds")
    p.add_argument("--space-name", default="clouds-api")
    p.add_argument("--private-models", action="store_true", help="Make the model weights repo private.")
    p.add_argument("--private-space", action="store_true", help="Make the Gradio Space private.")
    p.add_argument("--api-key", default="", help="Optional shared INFERENCE_API_KEY secret for the Space.")
    p.add_argument("--generate-api-key", action="store_true", help="Auto-generate a random INFERENCE_API_KEY.")
    args = p.parse_args()

    token = os.environ.get("HF_TOKEN") or None
    api = HfApi(token=token)

    model_repo_id = f"{args.username}/{args.model_repo}"
    space_repo_id = f"{args.username}/{args.space_name}"

    # 1. Create/update Model Repo with checkpoints
    print(f"[1/4] Ensuring model repo: {model_repo_id}")
    api.create_repo(repo_id=model_repo_id, repo_type="model", private=args.private_models, exist_ok=True)

    uploads = [
        (REPO_ROOT / "models/sky_cloud_bg_seg/best_model.pt", "sky_cloud_bg_seg/best_model.pt"),
        (REPO_ROOT / "models/ccsn_classifier/best_model.pt", "ccsn_classifier/best_model.pt"),
        (REPO_ROOT / "configs/taxonomy.yaml", "taxonomy.yaml"),
    ]
    for local_p, remote_p in uploads:
        if not local_p.is_file():
            raise FileNotFoundError(f"Missing local file: {local_p}")
        print(f"[2/4] Uploading {local_p.name} -> {model_repo_id}/{remote_p} ...")
        api.upload_file(
            path_or_fileobj=str(local_p),
            path_in_repo=remote_p,
            repo_id=model_repo_id,
            repo_type="model",
        )

    # 2. Create/update ZeroGPU Gradio Space
    print(f"[3/4] Ensuring ZeroGPU Gradio Space: {space_repo_id}")
    api.create_repo(
        repo_id=space_repo_id,
        repo_type="space",
        space_sdk="gradio",
        space_hardware="zero-a10g",
        private=args.private_space,
        exist_ok=True,
    )

    api.upload_folder(
        folder_path=str(SPACE_DIR),
        repo_id=space_repo_id,
        repo_type="space",
        ignore_patterns=["push_to_hf.py", "__pycache__/*", "*.pyc"],
    )

    # 3. Set Space variables / secrets
    print("[4/4] Configuring Space variables and secrets...")
    api.add_space_variable(repo_id=space_repo_id, key="HF_MODEL_REPO", value=model_repo_id)

    final_key = args.api_key.strip()
    if not final_key and args.generate_api_key:
        final_key = secrets.token_urlsafe(24)
    if final_key:
        api.add_space_secret(repo_id=space_repo_id, key="INFERENCE_API_KEY", value=final_key)
        print(f"  Set Space secret INFERENCE_API_KEY = {final_key}")

    if args.private_models and token:
        api.add_space_secret(repo_id=space_repo_id, key="HF_TOKEN", value=token)
        print("  Forwarded HF_TOKEN secret so Space can read private model repo.")

    print("\nDone!")
    print(f"  Model Repo : https://huggingface.co/{model_repo_id}")
    print(f"  ZeroGPU API: https://huggingface.co/spaces/{space_repo_id}")
    print(f"  Vercel env : HF_SPACE_ID={space_repo_id}")
    if final_key:
        print(f"  Vercel env : HF_INFERENCE_API_KEY={final_key}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

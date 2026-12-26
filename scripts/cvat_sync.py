#!/usr/bin/env python3
"""Connect staged CCSN batches to a local CVAT Docker instance (up / push / pull / status).

Examples:
    # Start local CVAT (reusing C:\\Users\\zaril\\cvat) and wait until ready
    .venv/Scripts/python.exe scripts/cvat_sync.py up

    # Push staged Batch 1 with pixel-level RLE pre-annotations (implicit sky)
    .venv/Scripts/python.exe scripts/cvat_sync.py push --batch-name batch_001 --username admin

    # Export completed annotations back into data/annotated/
    .venv/Scripts/python.exe scripts/cvat_sync.py pull --batch-name batch_001 --username admin

    # Inspect staged batches and live CVAT status
    .venv/Scripts/python.exe scripts/cvat_sync.py status
"""

from __future__ import annotations

import argparse
import getpass
import json
import logging
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
import zipfile
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

import numpy as np

from src.data import (
    DEFAULT_BATCHES_MANIFEST_NAME,
    build_cvat_labels_spec,
    load_batches_manifest,
    load_clean_ccsn_pool,
    load_golden_dataset,
    load_taxonomy,
    save_batches_manifest,
)

LOGGER = logging.getLogger("cvat_sync")
DEFAULT_CVAT_DIR = Path(r"C:\Users\zaril\cvat")
DEFAULT_HOST = "http://localhost:8080"
DEFAULT_PROJECT_NAME = "Clouds CCSN Segmentation"


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _docker_available() -> tuple[bool, str]:
    try:
        proc = subprocess.run(
            ["docker", "info", "--format", "{{.ServerVersion}}"],
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )
        if proc.returncode == 0:
            return True, proc.stdout.strip()
        return False, (proc.stderr or proc.stdout).strip()
    except FileNotFoundError:
        return False, "docker CLI not found on PATH."
    except Exception as exc:  # noqa: BLE001
        return False, str(exc)


def _check_cvat_about(host: str, timeout: float = 3.0) -> dict[str, Any] | None:
    url = f"{host.rstrip('/')}/api/server/about"
    try:
        with urllib.request.urlopen(url, timeout=timeout) as resp:
            if resp.status == 200:
                return json.loads(resp.read().decode("utf-8"))
    except (urllib.error.URLError, TimeoutError, ValueError):
        return None
    return None


def _resolve_auth(
    username: str | None,
    password: str | None,
    token: str | None,
    allow_prompt: bool = True,
) -> tuple[tuple[str, str] | None, str | None]:
    tok = token or os.environ.get("CVAT_TOKEN") or None
    if tok:
        return None, tok

    user = username or os.environ.get("CVAT_USERNAME") or None
    pw = password or os.environ.get("CVAT_PASSWORD") or None

    if allow_prompt and sys.stdin.isatty():
        if not user:
            user = input("CVAT username: ").strip() or None
        if user and not pw:
            pw = getpass.getpass(f"CVAT password for '{user}': ") or None

    if user and pw:
        return (user, pw), None
    return None, None


def _connect_client(
    host: str,
    credentials: tuple[str, str] | None,
    access_token: str | None,
):
    from cvat_sdk import make_client

    if access_token:
        return make_client(host=host.rstrip("/"), access_token=access_token)
    if credentials:
        return make_client(host=host.rstrip("/"), credentials=credentials)
    raise RuntimeError(
        "No CVAT credentials provided. Supply --token / $env:CVAT_TOKEN, "
        "or --username and --password / $env:CVAT_USERNAME & $env:CVAT_PASSWORD."
    )


def _get_or_create_project(client, project_name: str, taxonomy):
    from cvat_sdk.api_client import models

    existing = client.projects.list()
    for proj in existing:
        if proj.name == project_name:
            LOGGER.info("Found existing CVAT project '%s' (ID=%d).", proj.name, proj.id)
            return proj

    label_specs = build_cvat_labels_spec(taxonomy)
    labels = [
        models.PatchedLabelRequest(
            name=spec["name"],
            color=spec["color"],
            type=spec["type"],
            attributes=[],
        )
        for spec in label_specs
    ]
    spec = models.ProjectWriteRequest(name=project_name, labels=labels)
    proj = client.projects.create(spec=spec)
    LOGGER.info("Created CVAT project '%s' (ID=%d) with %d taxonomy labels.", proj.name, proj.id, len(labels))
    return proj


# ---------------------------------------------------------------------------
# Subcommands
# ---------------------------------------------------------------------------


def cmd_up(args: argparse.Namespace) -> int:
    ok, info = _docker_available()
    if not ok:
        LOGGER.error("Docker daemon is not running or unreachable: %s", info)
        LOGGER.error("Please start Docker Desktop, wait until it shows 'Engine running', and retry.")
        return 1

    LOGGER.info("Docker daemon active (version %s).", info)
    compose_file = args.cvat_dir / "docker-compose.yml"
    if not compose_file.is_file():
        LOGGER.error("CVAT docker-compose.yml not found at %s", compose_file)
        return 1

    LOGGER.info("Starting CVAT stack via %s ...", compose_file)
    proc = subprocess.run(
        ["docker", "compose", "-f", str(compose_file), "up", "-d"],
        cwd=str(args.cvat_dir),
        check=False,
    )
    if proc.returncode != 0:
        LOGGER.error("docker compose up -d failed with exit code %d.", proc.returncode)
        return proc.returncode

    LOGGER.info("Waiting for CVAT API at %s/api/server/about (up to %ds)...", args.host.rstrip("/"), args.wait_seconds)
    deadline = time.monotonic() + args.wait_seconds
    while time.monotonic() < deadline:
        about = _check_cvat_about(args.host)
        if about is not None:
            LOGGER.info(
                "CVAT is ready at %s (name=%s, version=%s).",
                args.host.rstrip("/"),
                about.get("name", "CVAT"),
                about.get("version", "unknown"),
            )
            LOGGER.info(
                "If you need a CVAT account (first-time setup), run:\n"
                "  docker compose -f %s exec cvat_server python3 manage.py createsuperuser",
                compose_file,
            )
            return 0
        time.sleep(3)

    LOGGER.error("Timed out waiting for CVAT API at %s after %ds.", args.host.rstrip("/"), args.wait_seconds)
    return 1


def cmd_push(args: argparse.Namespace) -> int:
    from cvat_sdk.api_client import models

    taxonomy = load_taxonomy(args.taxonomy)
    batch_dir = args.staging_dir / args.batch_name
    meta_path = batch_dir / "batch_metadata.json"
    xml_path = batch_dir / "annotations.xml"
    manifest_path = args.staging_dir / DEFAULT_BATCHES_MANIFEST_NAME

    if not meta_path.is_file() or not xml_path.is_file():
        LOGGER.error(
            "Batch '%s' is not fully staged in %s. Run scripts/prepare_cvat_batch.py first.",
            args.batch_name, batch_dir,
        )
        return 1

    batch_meta = json.loads(meta_path.read_text(encoding="utf-8"))
    manifest = load_batches_manifest(manifest_path)

    about = _check_cvat_about(args.host)
    if about is None:
        LOGGER.error("CVAT is not reachable at %s. Run `scripts/cvat_sync.py up` first.", args.host)
        return 1

    credentials, access_token = _resolve_auth(args.username, args.password, args.token)
    task_name = args.task_name or batch_meta.get("task_name_default") or f"ccsn_{args.batch_name}"

    image_paths = [str((batch_dir / "images" / it["filename"]).resolve()) for it in batch_meta["items"]]
    for p in image_paths:
        if not Path(p).is_file():
            raise FileNotFoundError(f"Staged image missing: {p}")

    with _connect_client(args.host, credentials, access_token) as client:
        project = _get_or_create_project(client, args.project, taxonomy)

        # Prevent duplicate task creation unless --force-new
        existing_tasks = project.get_tasks()
        for t in existing_tasks:
            if t.name == task_name and not args.force_new:
                LOGGER.error(
                    "Task '%s' already exists in project '%s' (ID=%d, %s/tasks/%d). "
                    "Pass --force-new or a different --task-name to push again.",
                    task_name, project.name, t.id, args.host.rstrip("/"), t.id,
                )
                return 1

        # NOTE: Never pass `labels` on TaskWriteRequest when `project_id` is set.
        task_spec = models.TaskWriteRequest(
            name=task_name,
            project_id=project.id,
        )
        LOGGER.info(
            "Creating CVAT task '%s' inside project '%s' with %d images (sorting=predefined, quality=%d)...",
            task_name, project.name, len(image_paths), args.image_quality,
        )
        task = client.tasks.create_from_data(
            spec=task_spec,
            resources=image_paths,
            data_params={
                "image_quality": args.image_quality,
                "sorting_method": "predefined",
            },
        )
        LOGGER.info("Created task ID=%d. Importing pixel-level RLE masks from %s ...", task.id, xml_path)
        task.import_annotations(
            format_name="CVAT 1.1",
            filename=str(xml_path.resolve()),
            conv_mask_to_poly=False,
        )

        # Verify imported annotations match expected mask count
        labeled_data = task.get_annotations()
        imported_shapes = list(labeled_data.shapes or [])
        mask_shapes = [s for s in imported_shapes if str(s.type).lower() == "mask"]
        expected_masks = int(batch_meta["non_empty_mask_count"])
        if len(mask_shapes) != expected_masks:
            LOGGER.warning(
                "Imported mask count mismatch: expected %d, got %d (total shapes=%d).",
                expected_masks, len(mask_shapes), len(imported_shapes),
            )
        else:
            LOGGER.info(
                "Verified CVAT import: %d/%d pixel-level <mask> annotations loaded (0 polygons).",
                len(mask_shapes), expected_masks,
            )

        jobs = task.get_jobs()
        host_clean = args.host.rstrip("/")
        task_url = f"{host_clean}/tasks/{task.id}"
        job_urls = [f"{host_clean}/tasks/{task.id}/jobs/{j.id}" for j in jobs]
        pushed_at = datetime.now(timezone.utc).isoformat(timespec="seconds")

        cvat_info = {
            "host": host_clean,
            "project_id": project.id,
            "project_name": project.name,
            "task_id": task.id,
            "task_name": task.name,
            "task_url": task_url,
            "job_ids": [j.id for j in jobs],
            "job_urls": job_urls,
            "imported_mask_count": len(mask_shapes),
            "pushed_at_utc": pushed_at,
        }
        batch_meta["cvat"] = cvat_info
        meta_path.write_text(json.dumps(batch_meta, indent=2), encoding="utf-8")

        if args.batch_name in manifest.get("batches", {}):
            manifest["batches"][args.batch_name]["cvat"] = cvat_info
            save_batches_manifest(manifest_path, manifest)

        LOGGER.info("Task ready for annotation: %s", task_url)
        for jurl in job_urls:
            LOGGER.info("  Job: %s", jurl)
    return 0


def cmd_pull(args: argparse.Namespace) -> int:
    taxonomy = load_taxonomy(args.taxonomy)
    task_id = args.task_id
    out_name = args.output_name

    if task_id is None:
        if not args.batch_name:
            LOGGER.error("Provide either --task-id or --batch-name.")
            return 1
        manifest_path = args.staging_dir / DEFAULT_BATCHES_MANIFEST_NAME
        manifest = load_batches_manifest(manifest_path)
        binfo = manifest.get("batches", {}).get(args.batch_name)
        if not binfo or not binfo.get("cvat"):
            LOGGER.error("Batch '%s' has no recorded CVAT task ID in %s.", args.batch_name, manifest_path)
            return 1
        task_id = int(binfo["cvat"]["task_id"])
        out_name = out_name or args.batch_name

    credentials, access_token = _resolve_auth(args.username, args.password, args.token)
    with _connect_client(args.host, credentials, access_token) as client:
        task = client.tasks.retrieve(task_id)
        out_name = out_name or task.name
        out_task_dir = args.out_dir / out_name

        if out_task_dir.exists():
            if not args.overwrite:
                LOGGER.error("Destination %s already exists. Pass --overwrite to replace.", out_task_dir)
                return 1
            shutil.rmtree(out_task_dir)
        out_task_dir.mkdir(parents=True, exist_ok=True)

        with tempfile.TemporaryDirectory() as tmpdir:
            zip_path = Path(tmpdir) / f"{out_name}.zip"
            LOGGER.info("Exporting CVAT task ID=%d ('%s') as 'CVAT for images 1.1'...", task.id, task.name)
            task.export_dataset(
                format_name="CVAT for images 1.1",
                filename=str(zip_path),
                include_images=True,
            )
            with zipfile.ZipFile(zip_path, "r") as zf:
                zf.extractall(out_task_dir)

    LOGGER.info("Validating exported dataset at %s via load_golden_dataset...", out_task_dir)
    ds = load_golden_dataset(golden_dir=out_task_dir, taxonomy=taxonomy)
    pixel_totals: Counter[int] = Counter()
    for sample in ds.samples:
        mask = sample.decode_mask()
        vals, counts = np.unique(mask, return_counts=True)
        for v, c in zip(vals.tolist(), counts.tolist()):
            pixel_totals[int(v)] += int(c)

    total_px = sum(pixel_totals.values()) or 1
    LOGGER.info("Export verified: %d images decoded cleanly into 13-class masks.", len(ds.samples))
    for cid in sorted(pixel_totals.keys()):
        cname = taxonomy.classes.get(cid, str(cid))
        pct = pixel_totals[cid] / total_px * 100.0
        LOGGER.info("  %2d: %-10s %8.3f%% (%d px)", cid, cname, pct, pixel_totals[cid])
    return 0


def cmd_status(args: argparse.Namespace) -> int:
    manifest_path = args.staging_dir / DEFAULT_BATCHES_MANIFEST_NAME
    manifest = load_batches_manifest(manifest_path)
    batches: dict[str, Any] = manifest.get("batches", {})

    taxonomy = load_taxonomy(args.taxonomy)
    pool_size = None
    if args.split_manifest.is_file():
        pool = load_clean_ccsn_pool(args.split_manifest, args.data_dir, args.golden_dir, taxonomy)
        pool_size = len(pool)

    staged_total = sum(int(b.get("image_count", 0)) for b in batches.values())
    print(f"Staging dir : {args.staging_dir.as_posix()}")
    print(f"Batches     : {len(batches)}")
    print(f"Staged imgs : {staged_total}" + (f" / {pool_size} clean CCSN ({pool_size - staged_total} remaining)" if pool_size is not None else ""))

    if batches:
        print()
        print(f"{'Batch':<16} {'Imgs':>6} {'Masks':>6} {'Empty':>6} {'CVAT Task':<28}")
        print("-" * 68)
        for bname, binfo in sorted(batches.items()):
            cvat_info = binfo.get("cvat")
            task_str = f"ID={cvat_info['task_id']} ({cvat_info['task_url']})" if cvat_info else "not pushed"
            print(
                f"{bname:<16} {binfo.get('image_count', 0):>6} "
                f"{binfo.get('non_empty_mask_count', 0):>6} "
                f"{binfo.get('empty_mask_count', 0):>6} {task_str:<28}"
            )

    about = _check_cvat_about(args.host)
    print()
    if about is None:
        print(f"CVAT server : UNREACHABLE at {args.host}")
    else:
        print(f"CVAT server : ONLINE at {args.host} (version={about.get('version', 'unknown')})")
        credentials, access_token = _resolve_auth(
            args.username, args.password, args.token, allow_prompt=False
        )
        if credentials or access_token:
            with _connect_client(args.host, credentials, access_token) as client:
                for bname, binfo in sorted(batches.items()):
                    cvat_info = binfo.get("cvat")
                    if not cvat_info:
                        continue
                    t = client.tasks.retrieve(int(cvat_info["task_id"]))
                    jobs = t.get_jobs()
                    states = ", ".join(f"job#{j.id}:{j.stage}/{j.state}" for j in jobs)
                    print(f"  Live [{bname}] task#{t.id} '{t.name}': {states}")
        else:
            print("  (Pass --username/--password or --token to query live task/job states.)")
    return 0


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------


def _add_auth_args(p: argparse.ArgumentParser) -> None:
    p.add_argument("--host", type=str, default=DEFAULT_HOST)
    p.add_argument("--username", type=str, default=None)
    p.add_argument("--password", type=str, default=None)
    p.add_argument("--token", type=str, default=None)


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Manage local CVAT Docker instance and CCSN annotation batches.")
    sub = parser.add_subparsers(dest="command", required=True)

    p_up = sub.add_parser("up", help="Start the existing local CVAT Docker Compose stack.")
    p_up.add_argument("--cvat-dir", type=Path, default=DEFAULT_CVAT_DIR)
    p_up.add_argument("--host", type=str, default=DEFAULT_HOST)
    p_up.add_argument("--wait-seconds", type=int, default=120)
    p_up.set_defaults(func=cmd_up)

    p_push = sub.add_parser("push", help="Upload a staged batch and import pixel-level RLE pre-annotations.")
    p_push.add_argument("--batch-name", type=str, default="batch_001")
    p_push.add_argument("--staging-dir", type=Path, default=Path("data/cvat_staging"))
    p_push.add_argument("--project", type=str, default=DEFAULT_PROJECT_NAME)
    p_push.add_argument("--task-name", type=str, default="")
    p_push.add_argument("--taxonomy", type=Path, default=Path("configs/taxonomy.yaml"))
    p_push.add_argument("--image-quality", type=int, default=100)
    p_push.add_argument("--force-new", action="store_true")
    _add_auth_args(p_push)
    p_push.set_defaults(func=cmd_push)

    p_pull = sub.add_parser("pull", help="Export completed CVAT annotations back into data/annotated/.")
    p_pull.add_argument("--task-id", type=int, default=None)
    p_pull.add_argument("--batch-name", type=str, default=None)
    p_pull.add_argument("--staging-dir", type=Path, default=Path("data/cvat_staging"))
    p_pull.add_argument("--out-dir", type=Path, default=Path("data/annotated"))
    p_pull.add_argument("--output-name", type=str, default=None)
    p_pull.add_argument("--taxonomy", type=Path, default=Path("configs/taxonomy.yaml"))
    p_pull.add_argument("--overwrite", action="store_true")
    _add_auth_args(p_pull)
    p_pull.set_defaults(func=cmd_pull)

    p_status = sub.add_parser("status", help="Show staged batches and CVAT server status.")
    p_status.add_argument("--staging-dir", type=Path, default=Path("data/cvat_staging"))
    p_status.add_argument("--split-manifest", type=Path, default=Path("reports/classifier/split_manifest.json"))
    p_status.add_argument("--data-dir", type=Path, default=Path("data/raw"))
    p_status.add_argument("--golden-dir", type=Path, default=Path("data/raw/golden"))
    p_status.add_argument("--taxonomy", type=Path, default=Path("configs/taxonomy.yaml"))
    _add_auth_args(p_status)
    p_status.set_defaults(func=cmd_status)

    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s", datefmt="%H:%M:%S")
    args = parse_args(argv)
    return int(args.func(args))


if __name__ == "__main__":
    raise SystemExit(main())

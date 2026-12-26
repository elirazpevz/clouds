"""SQLite + local filesystem library storage for Aurelia Skies."""

from __future__ import annotations

import io
import json
import logging
import sqlite3
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageOps

from .cloud_catalog import CLOUD_CATALOG
from .color_analysis import classify_color_mood, extract_capture_date
from .inference import CloudInferenceEngine

LOGGER = logging.getLogger("aurelia.storage")

LIBRARY_DIR = Path("data/app_library")
ORIGINALS_DIR = LIBRARY_DIR / "originals"
THUMBS_DIR = LIBRARY_DIR / "thumbs"
MASKS_DIR = LIBRARY_DIR / "masks"
DB_PATH = LIBRARY_DIR / "library.db"

MAX_IMAGE_EDGE = 1600
THUMB_MAX_EDGE = 640


def _conn() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    """Ensure storage directories and SQLite schema exist."""
    for d in (LIBRARY_DIR, ORIGINALS_DIR, THUMBS_DIR, MASKS_DIR):
        d.mkdir(parents=True, exist_ok=True)
    with _conn() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS photos (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                original_filename TEXT NOT NULL,
                captured_date TEXT NOT NULL,
                uploaded_at TEXT NOT NULL,
                width INTEGER NOT NULL,
                height INTEGER NOT NULL,
                color_mood TEXT NOT NULL,
                color_mood_label TEXT NOT NULL,
                color_mood_hex TEXT NOT NULL,
                dominant_hue REAL NOT NULL,
                warmth REAL NOT NULL,
                palette_json TEXT NOT NULL,
                primary_cloud_id INTEGER,
                primary_cloud_code TEXT,
                total_cloud_cover REAL NOT NULL,
                clouds_json TEXT NOT NULL,
                global_top3_json TEXT NOT NULL,
                engine_mode TEXT NOT NULL,
                is_sample INTEGER NOT NULL DEFAULT 0,
                image_rel TEXT NOT NULL,
                thumb_rel TEXT NOT NULL,
                mask_rel TEXT NOT NULL
            )
            """
        )
        conn.commit()


def _human_title_from_filename(filename: str) -> str:
    stem = Path(filename).stem
    clean = stem.replace("_", " ").replace("-", " ").strip()
    if not clean:
        return "Untitled Sky"
    return clean.title() if clean.islower() else clean


def _row_to_dict(row: sqlite3.Row, include_guide: bool = False) -> dict[str, Any]:
    clouds = json.loads(row["clouds_json"])
    if include_guide:
        enriched = []
        for item in clouds:
            guide = CLOUD_CATALOG.get(int(item["taxonomy_id"]), {})
            enriched.append({**item, "guide": guide})
        clouds = enriched

    return {
        "id": row["id"],
        "title": row["title"],
        "original_filename": row["original_filename"],
        "captured_date": row["captured_date"],
        "uploaded_at": row["uploaded_at"],
        "width": int(row["width"]),
        "height": int(row["height"]),
        "color_mood": row["color_mood"],
        "color_mood_label": row["color_mood_label"],
        "color_mood_hex": row["color_mood_hex"],
        "dominant_hue": float(row["dominant_hue"]),
        "warmth": float(row["warmth"]),
        "palette": json.loads(row["palette_json"]),
        "primary_cloud_id": row["primary_cloud_id"],
        "primary_cloud_code": row["primary_cloud_code"],
        "total_cloud_cover": float(row["total_cloud_cover"]),
        "clouds": clouds,
        "global_top3": json.loads(row["global_top3_json"]),
        "engine_mode": row["engine_mode"],
        "is_sample": bool(row["is_sample"]),
        "image_url": f"/media/{row['image_rel']}",
        "thumb_url": f"/media/{row['thumb_rel']}",
        "mask_url": f"/media/{row['mask_rel']}",
    }


def _save_resized_copies(img_path: Path, photo_id: str) -> tuple[str, str, int, int]:
    """Save orientation-corrected original (capped at MAX_IMAGE_EDGE) and thumbnail."""
    with Image.open(img_path) as im:
        im = ImageOps.exif_transpose(im).convert("RGB")
        orig_w, orig_h = im.size
        if max(orig_w, orig_h) > MAX_IMAGE_EDGE:
            scale = MAX_IMAGE_EDGE / max(orig_w, orig_h)
            im = im.resize(
                (max(1, int(round(orig_w * scale))), max(1, int(round(orig_h * scale)))),
                Image.Resampling.LANCZOS,
            )
        w, h = im.size
        image_rel = f"originals/{photo_id}.jpg"
        thumb_rel = f"thumbs/{photo_id}.jpg"
        im.save(LIBRARY_DIR / image_rel, format="JPEG", quality=92, optimize=True)

        thumb = im.copy()
        thumb.thumbnail((THUMB_MAX_EDGE, THUMB_MAX_EDGE), Image.Resampling.LANCZOS)
        thumb.save(LIBRARY_DIR / thumb_rel, format="JPEG", quality=86, optimize=True)
    return image_rel, thumb_rel, w, h


def ingest_image_bytes(
    filename: str,
    raw_bytes: bytes,
    engine: CloudInferenceEngine,
    captured_date: str | None = None,
    title: str | None = None,
    is_sample: bool = False,
) -> dict[str, Any]:
    """Persist, analyze, and index a newly uploaded sky image."""
    photo_id = uuid.uuid4().hex[:12]

    # Save raw temporarily to read EXIF date cleanly before re-encoding
    tmp_path = ORIGINALS_DIR / f".tmp_{photo_id}{Path(filename).suffix or '.jpg'}"
    try:
        tmp_path.write_bytes(raw_bytes)
        detected_date = captured_date or extract_capture_date(tmp_path)
        image_rel, thumb_rel, w, h = _save_resized_copies(tmp_path, photo_id)
    finally:
        if tmp_path.exists():
            tmp_path.unlink()

    saved_img_path = LIBRARY_DIR / image_rel
    analysis = engine.analyze_image(saved_img_path, threshold=0.50, tta=True)

    # Save lossless single-channel PNG mask (exact taxonomy class IDs 0..12)
    mask_rel = f"masks/{photo_id}.png"
    Image.fromarray(analysis["class_mask"].astype(np.uint8), mode="L").save(
        LIBRARY_DIR / mask_rel, format="PNG", compress_level=6
    )

    color_profile = classify_color_mood(analysis["rgb"])
    now_iso = datetime.now(timezone.utc).isoformat(timespec="seconds")
    final_title = (title or _human_title_from_filename(filename)).strip() or "Untitled Sky"

    with _conn() as conn:
        conn.execute(
            """
            INSERT INTO photos (
                id, title, original_filename, captured_date, uploaded_at,
                width, height,
                color_mood, color_mood_label, color_mood_hex, dominant_hue, warmth, palette_json,
                primary_cloud_id, primary_cloud_code, total_cloud_cover,
                clouds_json, global_top3_json, engine_mode, is_sample,
                image_rel, thumb_rel, mask_rel
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                photo_id,
                final_title,
                filename,
                detected_date,
                now_iso,
                w,
                h,
                color_profile["color_mood"],
                color_profile["color_mood_label"],
                color_profile["color_mood_hex"],
                color_profile["dominant_hue"],
                color_profile["warmth"],
                json.dumps(color_profile["palette"]),
                analysis["primary_cloud_id"],
                analysis["primary_cloud_code"],
                analysis["total_cloud_cover_pct"],
                json.dumps(analysis["clouds"]),
                json.dumps(analysis["global_top3"]),
                analysis["engine_mode"],
                1 if is_sample else 0,
                image_rel,
                thumb_rel,
                mask_rel,
            ),
        )
        conn.commit()

    return get_photo(photo_id, include_guide=True)  # type: ignore[return-value]


def list_photos(
    cloud_code: str | None = None,
    color_mood: str | None = None,
    search: str | None = None,
) -> list[dict[str, Any]]:
    with _conn() as conn:
        rows = conn.execute(
            "SELECT * FROM photos ORDER BY captured_date DESC, uploaded_at DESC"
        ).fetchall()

    results: list[dict[str, Any]] = []
    q = (search or "").strip().lower()
    for row in rows:
        item = _row_to_dict(row, include_guide=False)
        if cloud_code:
            codes = {c["code"] for c in item["clouds"]}
            if cloud_code not in codes:
                continue
        if color_mood and item["color_mood"] != color_mood:
            continue
        if q:
            hay = " ".join(
                [
                    item["title"],
                    item["color_mood_label"],
                    item["captured_date"],
                    " ".join(f"{c['code']} {c['name']}" for c in item["clouds"]),
                ]
            ).lower()
            if q not in hay:
                continue
        results.append(item)
    return results


def get_photo(photo_id: str, include_guide: bool = True) -> dict[str, Any] | None:
    with _conn() as conn:
        row = conn.execute("SELECT * FROM photos WHERE id = ?", (photo_id,)).fetchone()
    if row is None:
        return None
    return _row_to_dict(row, include_guide=include_guide)


def update_photo_meta(
    photo_id: str,
    title: str | None = None,
    captured_date: str | None = None,
) -> dict[str, Any] | None:
    existing = get_photo(photo_id, include_guide=False)
    if existing is None:
        return None
    new_title = title.strip() if (title is not None and title.strip()) else existing["title"]
    new_date = captured_date.strip() if (captured_date is not None and captured_date.strip()) else existing["captured_date"]
    with _conn() as conn:
        conn.execute(
            "UPDATE photos SET title = ?, captured_date = ? WHERE id = ?",
            (new_title, new_date, photo_id),
        )
        conn.commit()
    return get_photo(photo_id, include_guide=True)


def reanalyze_photo(
    photo_id: str,
    engine: CloudInferenceEngine,
    threshold: float = 0.50,
) -> dict[str, Any] | None:
    existing = get_photo(photo_id, include_guide=False)
    if existing is None:
        return None
    img_path = LIBRARY_DIR / f"originals/{photo_id}.jpg"
    analysis = engine.analyze_image(img_path, threshold=threshold, tta=True)

    mask_rel = f"masks/{photo_id}.png"
    Image.fromarray(analysis["class_mask"].astype(np.uint8), mode="L").save(
        LIBRARY_DIR / mask_rel, format="PNG", compress_level=6
    )
    color_profile = classify_color_mood(analysis["rgb"])

    with _conn() as conn:
        conn.execute(
            """
            UPDATE photos SET
                color_mood = ?, color_mood_label = ?, color_mood_hex = ?,
                dominant_hue = ?, warmth = ?, palette_json = ?,
                primary_cloud_id = ?, primary_cloud_code = ?, total_cloud_cover = ?,
                clouds_json = ?, global_top3_json = ?, engine_mode = ?
            WHERE id = ?
            """,
            (
                color_profile["color_mood"],
                color_profile["color_mood_label"],
                color_profile["color_mood_hex"],
                color_profile["dominant_hue"],
                color_profile["warmth"],
                json.dumps(color_profile["palette"]),
                analysis["primary_cloud_id"],
                analysis["primary_cloud_code"],
                analysis["total_cloud_cover_pct"],
                json.dumps(analysis["clouds"]),
                json.dumps(analysis["global_top3"]),
                analysis["engine_mode"],
                photo_id,
            ),
        )
        conn.commit()
    return get_photo(photo_id, include_guide=True)


def delete_photo(photo_id: str) -> bool:
    with _conn() as conn:
        row = conn.execute(
            "SELECT image_rel, thumb_rel, mask_rel FROM photos WHERE id = ?", (photo_id,)
        ).fetchone()
        if row is None:
            return False
        conn.execute("DELETE FROM photos WHERE id = ?", (photo_id,))
        conn.commit()
    for rel in (row["image_rel"], row["thumb_rel"], row["mask_rel"]):
        p = LIBRARY_DIR / rel
        if p.is_file():
            p.unlink()
    return True


def count_photos() -> int:
    with _conn() as conn:
        return int(conn.execute("SELECT COUNT(*) FROM photos").fetchone()[0])


def seed_starter_skies(engine: CloudInferenceEngine) -> int:
    """Populate an empty gallery with 8 curated non-golden sky samples."""
    candidates: list[tuple[Path, str, int]] = []  # (path, poetic title, days_ago)

    ex = Path("data/examples/Cumulus_drydenite_Dryden_Ontario_Canada.jpg")
    if ex.is_file():
        candidates.append((ex, "Dryden Afternoon Cumulus", 0))

    # Pick visually diverse clean non-golden samples from split_manifest.json
    split_manifest = Path("reports/classifier/split_manifest.json")
    data_raw = Path("data/raw")
    desired = [
        ("Cc", "Mackerel Sky Ripples", 2),
        ("Cb", "Amber Anvil Tower", 4),
        ("Ct", "Golden Contrail Crossings", 7),
        ("As", "Amber Dusk Veil", 11),
        ("Ac", "Blue Hour Horizon", 15),
        ("Sc", "Twilight Quilted Rolls", 19),
        ("Ci", "Midday Horizon Drift", 24),
        ("Cu", "Evening Puff Drift", 29),
    ]
    if split_manifest.is_file():
        manifest = json.loads(split_manifest.read_text(encoding="utf-8"))
        # Prefer test/val splits to showcase genuine out-of-sample beauty
        ordered_recs = (
            manifest.get("splits", {}).get("test", [])
            + manifest.get("splits", {}).get("val", [])
        )
        # Curated picks from batch_001 previews that looked gorgeous
        preferred_files = {
            "Cc": "Cc-N031.jpg",
            "Cb": "Cb-N004.jpg",
            "Ct": "Ct-N009.jpg",
            "As": "As-N017.jpg",
            "Ac": "Ac-N012.jpg",
            "Sc": "Sc-N048.jpg",
            "Ci": "Ci-N045.jpg",
            "Cu": "Cu-N006.jpg",
        }
        by_name = {Path(r["path"]).name: data_raw / r["path"] for r in ordered_recs}
        by_label: dict[str, Path] = {}
        for r in ordered_recs:
            lbl = r["label"]
            p = data_raw / r["path"]
            if lbl not in by_label and p.is_file():
                by_label[lbl] = p

        for lbl, title, days_ago in desired:
            if len(candidates) >= 8:
                break
            pref = preferred_files.get(lbl)
            chosen = by_name.get(pref) if pref else None
            if chosen is None or not chosen.is_file():
                chosen = by_label.get(lbl)
            if chosen and chosen.is_file():
                candidates.append((chosen, title, days_ago))

    today = datetime.now(timezone.utc).date()
    added = 0
    for path, title, days_ago in candidates:
        try:
            date_str = (today - timedelta(days=days_ago)).isoformat()
            ingest_image_bytes(
                filename=path.name,
                raw_bytes=path.read_bytes(),
                engine=engine,
                captured_date=date_str,
                title=title,
                is_sample=True,
            )
            added += 1
        except Exception as exc:  # noqa: BLE001
            LOGGER.warning("Failed to seed sample %s: %s", path, exc)
    LOGGER.info("Seeded %d starter skies into Aurelia Skies library.", added)
    return added

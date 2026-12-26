"""FastAPI server for Aurelia Skies — pastel sunset cloud gallery & segmentation app."""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from .cloud_catalog import get_catalog_payload
from .inference import CloudInferenceEngine
from .storage import (
    LIBRARY_DIR,
    MASKS_DIR,
    ORIGINALS_DIR,
    THUMBS_DIR,
    count_photos,
    delete_photo,
    get_photo,
    ingest_image_bytes,
    init_db,
    list_photos,
    reanalyze_photo,
    seed_starter_skies,
    update_photo_meta,
)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    datefmt="%H:%M:%S",
)
LOGGER = logging.getLogger("aurelia.api")

STATIC_DIR = Path(__file__).resolve().parent / "static"
ALLOWED_EXTENSIONS = {".jpg", ".jpeg", ".png", ".bmp", ".webp", ".tif", ".tiff"}

_state: dict[str, Any] = {"engine": None}


def get_engine() -> CloudInferenceEngine:
    eng = _state.get("engine")
    if eng is None:
        raise RuntimeError("Inference engine not initialized.")
    return eng


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    engine = CloudInferenceEngine()
    _state["engine"] = engine
    if count_photos() == 0:
        seed_starter_skies(engine)
    yield
    _state["engine"] = None


app = FastAPI(title="Aurelia Skies", version="1.0.0", lifespan=lifespan)


class PhotoPatchRequest(BaseModel):
    title: str | None = None
    captured_date: str | None = None


class ReanalyzeRequest(BaseModel):
    threshold: float = 0.50


@app.get("/api/health")
def api_health() -> dict[str, Any]:
    eng: CloudInferenceEngine | None = _state.get("engine")
    return {
        "status": "ok",
        "photo_count": count_photos(),
        "device": eng.device_name if eng else "unloaded",
        "engine_mode": eng.engine_mode if eng else "unloaded",
    }


@app.get("/api/catalog")
def api_catalog() -> dict[str, Any]:
    return get_catalog_payload()


@app.get("/api/photos")
def api_list_photos(
    cloud: str | None = Query(default=None),
    color_mood: str | None = Query(default=None),
    q: str | None = Query(default=None),
) -> dict[str, Any]:
    photos = list_photos(cloud_code=cloud, color_mood=color_mood, search=q)
    return {
        "count": len(photos),
        "total_in_library": count_photos(),
        "photos": photos,
    }


@app.post("/api/photos/upload")
async def api_upload_photos(
    files: list[UploadFile] = File(...),
    captured_date: str | None = Form(default=None),
) -> dict[str, Any]:
    engine = get_engine()
    created: list[dict[str, Any]] = []
    errors: list[dict[str, str]] = []

    for up in files:
        fname = up.filename or "sky.jpg"
        ext = Path(fname).suffix.lower()
        if ext and ext not in ALLOWED_EXTENSIONS:
            errors.append({"filename": fname, "error": f"Unsupported file type: {ext}"})
            continue
        raw = await up.read()
        if not raw:
            errors.append({"filename": fname, "error": "Empty file."})
            continue
        try:
            photo = ingest_image_bytes(
                filename=fname,
                raw_bytes=raw,
                engine=engine,
                captured_date=captured_date or None,
            )
            created.append(photo)
        except Exception as exc:  # noqa: BLE001
            LOGGER.exception("Upload failed for %s", fname)
            errors.append({"filename": fname, "error": str(exc)})

    if not created and errors:
        raise HTTPException(status_code=400, detail=errors[0]["error"])
    return {"created": created, "errors": errors}


@app.get("/api/photos/{photo_id}")
def api_get_photo(photo_id: str) -> dict[str, Any]:
    photo = get_photo(photo_id, include_guide=True)
    if photo is None:
        raise HTTPException(status_code=404, detail="Photo not found")
    return photo


@app.patch("/api/photos/{photo_id}")
def api_patch_photo(photo_id: str, payload: PhotoPatchRequest) -> dict[str, Any]:
    photo = update_photo_meta(photo_id, title=payload.title, captured_date=payload.captured_date)
    if photo is None:
        raise HTTPException(status_code=404, detail="Photo not found")
    return photo


@app.post("/api/photos/{photo_id}/reanalyze")
def api_reanalyze_photo(photo_id: str, payload: ReanalyzeRequest | None = None) -> dict[str, Any]:
    thr = payload.threshold if payload else 0.50
    thr = max(0.15, min(0.85, float(thr)))
    photo = reanalyze_photo(photo_id, engine=get_engine(), threshold=thr)
    if photo is None:
        raise HTTPException(status_code=404, detail="Photo not found")
    return photo


@app.delete("/api/photos/{photo_id}")
def api_delete_photo(photo_id: str) -> dict[str, Any]:
    ok = delete_photo(photo_id)
    if not ok:
        raise HTTPException(status_code=404, detail="Photo not found")
    return {"deleted": True, "id": photo_id}


@app.post("/api/samples/load")
def api_load_samples() -> dict[str, Any]:
    added = seed_starter_skies(get_engine())
    return {"added": added, "total_in_library": count_photos()}


def _safe_media_file(base: Path, filename: str) -> Path:
    if "/" in filename or "\\" in filename or ".." in filename:
        raise HTTPException(status_code=400, detail="Invalid filename")
    path = (base / filename).resolve()
    if path.parent != base.resolve() or not path.is_file():
        raise HTTPException(status_code=404, detail="Media file not found")
    return path


@app.get("/media/originals/{filename}")
def media_original(filename: str) -> FileResponse:
    return FileResponse(_safe_media_file(ORIGINALS_DIR, filename))


@app.get("/media/thumbs/{filename}")
def media_thumb(filename: str) -> FileResponse:
    return FileResponse(_safe_media_file(THUMBS_DIR, filename))


@app.get("/media/masks/{filename}")
def media_mask(filename: str) -> FileResponse:
    resp = FileResponse(_safe_media_file(MASKS_DIR, filename), media_type="image/png")
    resp.headers["Cache-Control"] = "no-store, max-age=0"
    return resp


if STATIC_DIR.is_dir():
    app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


@app.get("/")
def serve_index() -> FileResponse:
    return FileResponse(STATIC_DIR / "index.html")

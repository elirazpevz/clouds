"""Dataset discovery, golden holdout exclusion, and CVAT mask decoding."""

from __future__ import annotations

import hashlib
import logging
import re
import xml.etree.ElementTree as ET
from dataclasses import dataclass, field
from pathlib import Path
from typing import Iterable

import numpy as np
import yaml
from PIL import Image, ImageDraw

LOGGER = logging.getLogger(__name__)

IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".bmp", ".tif", ".tiff", ".webp"}
IGNORED_DIR_NAMES = {"__MACOSX"}
SPLIT_DIR_NAMES = {"train", "val", "valid", "validation", "test"}
NUMERIC_PREFIX_RE = re.compile(r"^\d+_")
CVAT_LABEL_PREFIX_RE = re.compile(r"^\s*(\d+)\s*:\s*(.+?)\s*$")

# Fallback palette matching CVAT label colors for classes 0..12
DEFAULT_CLASS_COLORS: dict[int, str] = {
    0: "#33ddff",   # sky
    1: "#fa3253",   # Cu
    2: "#6a79db",   # Ci
    3: "#ff6037",   # Cs
    4: "#ddff33",   # Cc
    5: "#24b353",   # Sc
    6: "#b83df5",   # Ac
    7: "#ff00cc",   # St
    8: "#66ff66",   # As
    9: "#d4d465",   # Ns
    10: "#fa7dbb",  # Cb
    11: "#a77718",  # Ct
    12: "#1b1b1d",  # background
}


# ---------------------------------------------------------------------------
# Utilities
# ---------------------------------------------------------------------------


def compute_md5(path: Path) -> str:
    """Compute MD5 hex digest of a file's raw bytes."""
    return hashlib.md5(path.read_bytes()).hexdigest()


def _is_ignored_path(path: Path, root: Path) -> bool:
    """Return True for macOS metadata (`__MACOSX`, `._*`) and hidden files/dirs."""
    for part in path.relative_to(root).parts:
        if part in IGNORED_DIR_NAMES or part.startswith("."):
            return True
    return False


def _detect_split(path: Path, dataset_dir: Path) -> str:
    """Infer split (`train`/`val`/`test`) from ancestor directory names if present."""
    ancestor_names = [p.lower() for p in path.relative_to(dataset_dir).parts[:-2]]
    for name in ancestor_names:
        if name in SPLIT_DIR_NAMES:
            return "val" if name in {"valid", "validation"} else name
    return "unspecified"


def decode_cvat_rle(rle_counts: Iterable[int], width: int, height: int) -> np.ndarray:
    """Decode a CVAT XML RLE string/sequence into a `(height, width)` bool mask.

    CVAT encodes masks in row-major order alternating runs of 0s (background) and
    1s (foreground), always starting with the count of leading 0s.
    """
    counts = np.fromiter(rle_counts, dtype=np.int64)
    expected = width * height
    total = int(counts.sum())
    if total != expected:
        raise ValueError(f"CVAT RLE length mismatch: sum={total}, expected {width}*{height}={expected}")

    values = np.arange(len(counts), dtype=np.uint8) & 1
    flat = np.repeat(values, counts)
    return flat.reshape((height, width)).astype(bool)


# ---------------------------------------------------------------------------
# Taxonomy
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class Taxonomy:
    """Unified class taxonomy and per-dataset raw-to-unified class mapping."""

    classes: dict[int, str]
    mapping: dict[str, dict[str, int]]

    @property
    def configured_datasets(self) -> tuple[str, ...]:
        """Lowercase names of datasets explicitly configured in `mapping`."""
        return tuple(self.mapping.keys())

    @property
    def name_to_id(self) -> dict[str, int]:
        return {name: cid for cid, name in self.classes.items()}

    def resolve(self, dataset: str, raw_folder: str) -> tuple[str, int | None, str | None]:
        """Resolve a raw folder name into `(raw_label, unified_id, unified_name)`.

        Returns `(raw_label, None, None)` if the raw class is unmapped/excluded.
        """
        ds_key = dataset.lower()
        ds_map = self.mapping.get(ds_key, {})

        if raw_folder in ds_map:
            uid = ds_map[raw_folder]
            return raw_folder, uid, self.classes[uid]

        stripped = NUMERIC_PREFIX_RE.sub("", raw_folder)
        if stripped in ds_map:
            uid = ds_map[stripped]
            return stripped, uid, self.classes[uid]

        lower_lookup = {k.lower(): (k, v) for k, v in ds_map.items()}
        for candidate in (raw_folder.lower(), stripped.lower()):
            if candidate in lower_lookup:
                canonical_raw, uid = lower_lookup[candidate]
                return canonical_raw, uid, self.classes[uid]

        return stripped, None, None

    def resolve_cvat_label(self, label_text: str) -> tuple[int, str]:
        """Parse a CVAT label such as `'6: Ac'` or `'Ac'` into `(class_id, class_name)`."""
        match = CVAT_LABEL_PREFIX_RE.match(label_text)
        if match:
            cid = int(match.group(1))
            cname = match.group(2)
            if cid in self.classes:
                return cid, self.classes[cid]
            raise KeyError(f"CVAT label ID {cid} ('{label_text}') not in taxonomy classes.")

        clean = label_text.strip()
        if clean in self.name_to_id:
            cid = self.name_to_id[clean]
            return cid, self.classes[cid]

        lower_map = {v.lower(): k for k, v in self.classes.items()}
        if clean.lower() in lower_map:
            cid = lower_map[clean.lower()]
            return cid, self.classes[cid]

        raise KeyError(f"Unknown CVAT label '{label_text}' not found in taxonomy.")


def load_taxonomy(taxonomy_path: Path = Path("configs/taxonomy.yaml")) -> Taxonomy:
    """Load unified classes and dataset mappings from a taxonomy YAML file."""
    if not taxonomy_path.is_file():
        raise FileNotFoundError(f"Taxonomy file not found: {taxonomy_path}")

    with taxonomy_path.open("r", encoding="utf-8") as fh:
        raw_cfg = yaml.safe_load(fh)

    classes = {int(k): str(v) for k, v in raw_cfg.get("classes", {}).items()}
    mapping: dict[str, dict[str, int]] = {}
    for ds_name, ds_map in (raw_cfg.get("mapping") or {}).items():
        mapping[str(ds_name).lower()] = {str(k): int(v) for k, v in (ds_map or {}).items()}

    return Taxonomy(classes=classes, mapping=mapping)


# ---------------------------------------------------------------------------
# Golden Manually-Segmented Dataset
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class MaskAnnotation:
    """Single CVAT RLE mask shape."""

    class_id: int
    class_name: str
    left: int
    top: int
    width: int
    height: int
    rle: tuple[int, ...]
    z_order: int = 0
    order_index: int = 0


@dataclass(frozen=True)
class PolygonAnnotation:
    """Single CVAT polygon shape (supported for future annotation batches)."""

    class_id: int
    class_name: str
    points: tuple[tuple[float, float], ...]
    z_order: int = 0
    order_index: int = 0


@dataclass(frozen=True)
class GoldenSample:
    """One manually segmented image from `data/raw/golden/`."""

    task_name: str
    image_id: int
    image_name: str
    path: Path
    rel_path: str
    md5: str
    width: int
    height: int
    masks: tuple[MaskAnnotation, ...] = ()
    polygons: tuple[PolygonAnnotation, ...] = ()
    default_class_id: int = 0

    def load_rgb(self) -> Image.Image:
        """Load the image as RGB PIL Image."""
        with Image.open(self.path) as img:
            return img.convert("RGB")

    def decode_mask(self) -> np.ndarray:
        """Rasterize all annotations into a `(height, width)` uint8 class-ID map.

        Unannotated pixels take `default_class_id` (`0: sky`). Shapes are painted in
        ascending `z_order` (preserving XML order on ties) matching CVAT semantics.
        """
        canvas = np.full((self.height, self.width), self.default_class_id, dtype=np.uint8)
        shapes: list[tuple[int, int, str, MaskAnnotation | PolygonAnnotation]] = []
        for m in self.masks:
            shapes.append((m.z_order, m.order_index, "mask", m))
        for p in self.polygons:
            shapes.append((p.z_order, p.order_index, "polygon", p))
        shapes.sort(key=lambda item: (item[0], item[1]))

        for _, _, kind, shape in shapes:
            if kind == "mask":
                assert isinstance(shape, MaskAnnotation)
                patch = decode_cvat_rle(shape.rle, shape.width, shape.height)
                roi = canvas[shape.top : shape.top + shape.height, shape.left : shape.left + shape.width]
                roi[patch] = shape.class_id
            else:
                assert isinstance(shape, PolygonAnnotation)
                poly_img = Image.new("L", (self.width, self.height), 0)
                ImageDraw.Draw(poly_img).polygon(list(shape.points), outline=1, fill=1)
                canvas[np.asarray(poly_img, dtype=bool)] = shape.class_id

        return canvas


@dataclass(frozen=True)
class GoldenDataset:
    """Collection of all manually segmented golden samples and holdout MD5 hashes."""

    golden_dir: Path
    samples: list[GoldenSample]
    xml_files: list[Path]
    class_colors: dict[int, str]
    exclusion_md5s: frozenset[str]
    exclusion_filenames: frozenset[str]
    missing_images: list[dict[str, str]] = field(default_factory=list)

    def __len__(self) -> int:
        return len(self.samples)


def _resolve_golden_image_path(task_dir: Path, golden_dir: Path, image_name: str) -> Path | None:
    """Locate an image referenced by a CVAT XML file."""
    candidates = [
        task_dir / "images" / image_name,
        task_dir / image_name,
        golden_dir / image_name,
    ]
    for cand in candidates:
        if cand.is_file():
            return cand

    # Fallback recursive search inside golden_dir
    for found in sorted(golden_dir.rglob(Path(image_name).name)):
        if found.is_file() and not _is_ignored_path(found, golden_dir):
            return found
    return None


def load_golden_dataset(
    golden_dir: Path = Path("data/raw/golden"),
    taxonomy: Taxonomy | None = None,
    default_class_id: int = 0,
) -> GoldenDataset:
    """Load all CVAT-annotated golden segmentation tasks under `golden_dir`.

    Also collects MD5 hashes of every image file inside `golden_dir` (including
    unannotated staged copies such as `golden/CCSN/`) into `exclusion_md5s` so
    `load_training_dataset` never leaks any golden image into training.
    """
    if taxonomy is None:
        taxonomy = load_taxonomy()

    class_colors = dict(DEFAULT_CLASS_COLORS)
    if not golden_dir.is_dir():
        LOGGER.warning("Golden directory not found: %s (returning empty golden set)", golden_dir)
        return GoldenDataset(
            golden_dir=golden_dir,
            samples=[],
            xml_files=[],
            class_colors=class_colors,
            exclusion_md5s=frozenset(),
            exclusion_filenames=frozenset(),
        )

    xml_files = sorted(
        p for p in golden_dir.rglob("annotations.xml") if not _is_ignored_path(p, golden_dir)
    )
    samples: list[GoldenSample] = []
    missing_images: list[dict[str, str]] = []
    seen_md5s: set[str] = set()
    exclusion_md5s: set[str] = set()
    exclusion_filenames: set[str] = set()

    for xml_path in xml_files:
        task_dir = xml_path.parent
        task_name = task_dir.name
        root = ET.parse(xml_path).getroot()

        # Extract CVAT label colors when present
        for lbl_el in root.findall(".//meta//labels/label"):
            name_el = lbl_el.find("name")
            color_el = lbl_el.find("color")
            if name_el is not None and name_el.text and color_el is not None and color_el.text:
                try:
                    cid, _ = taxonomy.resolve_cvat_label(name_el.text)
                    class_colors[cid] = color_el.text.strip()
                except KeyError:
                    pass

        for img_el in root.findall("image"):
            image_name = img_el.attrib["name"]
            image_id = int(img_el.attrib.get("id", len(samples)))
            width = int(img_el.attrib["width"])
            height = int(img_el.attrib["height"])

            img_path = _resolve_golden_image_path(task_dir, golden_dir, image_name)
            if img_path is None:
                missing_images.append({"task": task_name, "image_name": image_name})
                continue

            md5 = compute_md5(img_path)
            exclusion_md5s.add(md5)
            exclusion_filenames.add(img_path.name)

            if md5 in seen_md5s:
                LOGGER.warning(
                    "Duplicate golden image MD5 across tasks: %s (%s)", image_name, task_name
                )
            seen_md5s.add(md5)

            masks: list[MaskAnnotation] = []
            polygons: list[PolygonAnnotation] = []
            for order_idx, child in enumerate(img_el):
                tag = child.tag.lower()
                if tag == "mask":
                    cid, cname = taxonomy.resolve_cvat_label(child.attrib["label"])
                    rle = tuple(int(tok.strip()) for tok in child.attrib["rle"].split(",") if tok.strip())
                    masks.append(
                        MaskAnnotation(
                            class_id=cid,
                            class_name=cname,
                            left=int(child.attrib["left"]),
                            top=int(child.attrib["top"]),
                            width=int(child.attrib["width"]),
                            height=int(child.attrib["height"]),
                            rle=rle,
                            z_order=int(child.attrib.get("z_order", "0")),
                            order_index=order_idx,
                        )
                    )
                elif tag == "polygon":
                    cid, cname = taxonomy.resolve_cvat_label(child.attrib["label"])
                    pts = tuple(
                        (float(x), float(y))
                        for pair in child.attrib["points"].split(";")
                        if pair.strip()
                        for x, y in [pair.split(",")]
                    )
                    polygons.append(
                        PolygonAnnotation(
                            class_id=cid,
                            class_name=cname,
                            points=pts,
                            z_order=int(child.attrib.get("z_order", "0")),
                            order_index=order_idx,
                        )
                    )

            samples.append(
                GoldenSample(
                    task_name=task_name,
                    image_id=image_id,
                    image_name=image_name,
                    path=img_path,
                    rel_path=img_path.relative_to(golden_dir).as_posix(),
                    md5=md5,
                    width=width,
                    height=height,
                    masks=tuple(masks),
                    polygons=tuple(polygons),
                    default_class_id=default_class_id,
                )
            )

    # Also hash any other image files sitting in golden_dir (e.g., staged golden/CCSN/)
    for extra_path in sorted(golden_dir.rglob("*")):
        if (
            extra_path.is_file()
            and not _is_ignored_path(extra_path, golden_dir)
            and extra_path.suffix.lower() in IMAGE_EXTENSIONS
        ):
            exclusion_md5s.add(compute_md5(extra_path))
            exclusion_filenames.add(extra_path.name)

    return GoldenDataset(
        golden_dir=golden_dir,
        samples=samples,
        xml_files=xml_files,
        class_colors=class_colors,
        exclusion_md5s=frozenset(exclusion_md5s),
        exclusion_filenames=frozenset(exclusion_filenames),
        missing_images=missing_images,
    )


# ---------------------------------------------------------------------------
# Weakly-Labeled Training Pool Loader (Excludes Dropped Datasets & Golden Set)
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class ImageRecord:
    """Metadata for a single image-level labeled training sample."""

    path: Path
    rel_path: str
    dataset: str
    split: str
    raw_folder: str
    raw_label: str
    unified_id: int | None
    unified_class: str | None
    md5: str

    @property
    def is_excluded_class(self) -> bool:
        return self.unified_id is None


@dataclass(frozen=True)
class TrainingPool:
    """Clean weakly-labeled training records with golden holdout images removed."""

    records: list[ImageRecord]
    held_out_golden_records: list[ImageRecord]
    datasets: list[str]
    skipped_unconfigured_dirs: list[str]

    def __len__(self) -> int:
        return len(self.records)


def load_training_dataset(
    data_dir: Path = Path("data/raw"),
    taxonomy: Taxonomy | None = None,
    golden: GoldenDataset | None = None,
    golden_dir: Path = Path("data/raw/golden"),
    exclude_golden: bool = True,
) -> TrainingPool:
    """Discover image-level training records for datasets configured in `taxonomy.yaml`.

    - Only loads datasets listed under `taxonomy.mapping` (e.g., `ccsn`), skipping
      dropped/unconfigured folders such as `GCD` as well as `golden/`.
    - When `exclude_golden=True` (default), removes any image whose MD5 hash matches
      an image in `golden` so training never leaks manually labeled golden samples.
    """
    if taxonomy is None:
        taxonomy = load_taxonomy()
    if not data_dir.is_dir():
        raise FileNotFoundError(f"Data directory not found: {data_dir}")

    if exclude_golden and golden is None:
        golden = load_golden_dataset(golden_dir=golden_dir, taxonomy=taxonomy)

    golden_md5s = golden.exclusion_md5s if (exclude_golden and golden is not None) else frozenset()
    golden_resolved = golden_dir.resolve() if golden_dir.exists() else None
    configured = set(taxonomy.configured_datasets)

    train_records: list[ImageRecord] = []
    held_out_records: list[ImageRecord] = []
    datasets_loaded: list[str] = []
    skipped_unconfigured: list[str] = []

    for entry in sorted(data_dir.iterdir(), key=lambda p: p.name.lower()):
        if not entry.is_dir() or entry.name in IGNORED_DIR_NAMES or entry.name.startswith("."):
            continue
        if golden_resolved is not None and entry.resolve() == golden_resolved:
            continue

        ds_key = entry.name.lower()
        if ds_key not in configured:
            skipped_unconfigured.append(entry.name)
            continue

        datasets_loaded.append(ds_key)

        for file_path in sorted(entry.rglob("*")):
            if not file_path.is_file():
                continue
            if _is_ignored_path(file_path, entry):
                continue
            if file_path.suffix.lower() not in IMAGE_EXTENSIONS:
                continue

            raw_folder = file_path.parent.name
            raw_label, unified_id, unified_class = taxonomy.resolve(ds_key, raw_folder)
            split = _detect_split(file_path, entry)
            rel_path = file_path.relative_to(data_dir).as_posix()
            md5 = compute_md5(file_path)

            rec = ImageRecord(
                path=file_path,
                rel_path=rel_path,
                dataset=ds_key,
                split=split,
                raw_folder=raw_folder,
                raw_label=raw_label,
                unified_id=unified_id,
                unified_class=unified_class,
                md5=md5,
            )

            if md5 in golden_md5s:
                held_out_records.append(rec)
            else:
                train_records.append(rec)

    return TrainingPool(
        records=train_records,
        held_out_golden_records=held_out_records,
        datasets=datasets_loaded,
        skipped_unconfigured_dirs=skipped_unconfigured,
    )


def load_datasets(
    data_dir: Path = Path("data/raw"),
    taxonomy_path: Path = Path("configs/taxonomy.yaml"),
    golden_dir: Path = Path("data/raw/golden"),
) -> tuple[Taxonomy, TrainingPool, GoldenDataset]:
    """Convenience helper returning `(taxonomy, train_pool, golden_dataset)` with zero overlap."""
    taxonomy = load_taxonomy(taxonomy_path)
    golden = load_golden_dataset(golden_dir=golden_dir, taxonomy=taxonomy)
    train_pool = load_training_dataset(
        data_dir=data_dir,
        taxonomy=taxonomy,
        golden=golden,
        golden_dir=golden_dir,
        exclude_golden=True,
    )
    return taxonomy, train_pool, golden

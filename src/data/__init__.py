"""Reusable dataset loaders for cloud classification and pixel-level segmentation.

Provides a single source of truth for:
- Loading the class taxonomy (`configs/taxonomy.yaml`)
- Loading the manually segmented golden set (`data/raw/golden/`) with CVAT RLE mask decoding
- Loading the weakly-labeled training pool (`data/raw/`) strictly excluding golden images
  by MD5 hash to prevent train/eval leakage
- Encoding CVAT pixel-level RLE masks and managing staged CCSN annotation batches.
"""

from .cvat_pipeline import (
    DEFAULT_BATCHES_MANIFEST_NAME,
    build_cvat_labels_spec,
    encode_cvat_rle,
    load_batches_manifest,
    load_clean_ccsn_pool,
    save_batches_manifest,
    select_stratified_batch,
    taxonomy_cvat_label_name,
    write_cvat_annotations_xml,
)
from .datasets import (
    DEFAULT_CLASS_COLORS,
    GoldenDataset,
    GoldenSample,
    ImageRecord,
    MaskAnnotation,
    PolygonAnnotation,
    Taxonomy,
    TrainingPool,
    compute_md5,
    decode_cvat_rle,
    load_datasets,
    load_golden_dataset,
    load_taxonomy,
    load_training_dataset,
)

__all__ = [
    "DEFAULT_BATCHES_MANIFEST_NAME",
    "DEFAULT_CLASS_COLORS",
    "GoldenDataset",
    "GoldenSample",
    "ImageRecord",
    "MaskAnnotation",
    "PolygonAnnotation",
    "Taxonomy",
    "TrainingPool",
    "build_cvat_labels_spec",
    "compute_md5",
    "decode_cvat_rle",
    "encode_cvat_rle",
    "load_batches_manifest",
    "load_clean_ccsn_pool",
    "load_datasets",
    "load_golden_dataset",
    "load_taxonomy",
    "load_training_dataset",
    "save_batches_manifest",
    "select_stratified_batch",
    "taxonomy_cvat_label_name",
    "write_cvat_annotations_xml",
]

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { FlagMistakeDialog } from "../components/FlagMistakeDialog";
import { GalleryView } from "../components/GalleryView";
import { PhotoModal } from "../components/PhotoModal";
import { SoftSelect } from "../components/SoftSelect";
import { UploadDialog } from "../components/UploadDialog";
import { trackEvent } from "../lib/analytics";
import {
  deletePhoto,
  fetchCatalog,
  fetchPhotoDetail,
  fetchPhotos,
  flagPhotoMistake,
  patchPhotoMeta,
  reanalyzePhoto,
  uploadSkyFiles,
} from "../lib/api";
import { useAppContext } from "../lib/appContext";
import type { CatalogResponse, SkyPhoto, ViewMode } from "../lib/types";

const VIEW_TABS: { id: ViewMode; label: string }[] = [
  { id: "gallery", label: "Gallery" },
  { id: "date", label: "By Date" },
  { id: "color", label: "By Color" },
  { id: "cloud", label: "By Cloud Type" },
];

function titleFromFilename(filename: string): string {
  const stem = filename.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
  if (!stem) return "Untitled Sky";
  return stem === stem.toLowerCase()
    ? stem.replace(/\b\w/g, (ch) => ch.toUpperCase())
    : stem;
}

function isoDateFromFile(file: File): string {
  if (typeof file.lastModified === "number" && Number.isFinite(file.lastModified) && file.lastModified > 0) {
    return new Date(file.lastModified).toISOString().slice(0, 10);
  }
  return new Date().toISOString().slice(0, 10);
}

function safeCreateObjectURL(file: File): string {
  if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
    return URL.createObjectURL(file);
  }
  return "";
}

function safeRevokeObjectURL(url: string) {
  if (url && typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
    URL.revokeObjectURL(url);
  }
}

function normalizePhoto(photo: SkyPhoto): SkyPhoto {
  if (!photo.upload_stage && photo.engine_mode === "pending") {
    return { ...photo, upload_stage: "analyzing" };
  }
  return photo;
}

export function SkyJournalPage() {
  const { authLoaded, signedIn, getToken, pushToast } = useAppContext();
  const hasLoadedRef = useRef(false);
  const blobUrlsRef = useRef<Map<string, string>>(new Map());
  const activeUploadsRef = useRef(0);

  const [catalog, setCatalog] = useState<CatalogResponse>({
    clouds: [],
    color_moods: [],
    excluded_mask_ids: [0, 12],
  });
  const [photos, setPhotos] = useState<SkyPhoto[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>("gallery");
  const [cloudFilter, setCloudFilter] = useState<string[]>([]);
  const [moodFilter, setMoodFilter] = useState<string[]>([]);
  const [selectedPhoto, setSelectedPhoto] = useState<SkyPhoto | null>(null);
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<SkyPhoto | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [flagModalOpen, setFlagModalOpen] = useState(false);
  const [flaggedPhotoIds, setFlaggedPhotoIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    const map = blobUrlsRef.current;
    return () => {
      for (const url of map.values()) safeRevokeObjectURL(url);
      map.clear();
    };
  }, []);

  const cloudById = useMemo(
    () => new Map(catalog.clouds.map((c) => [c.id, c])),
    [catalog.clouds]
  );

  useEffect(() => {
    document.title = "Aurelia Skies — Sky Journal";
  }, []);

  useEffect(() => {
    fetchCatalog().then(setCatalog).catch(() => undefined);
  }, []);

  const refreshPhotos = useCallback(async () => {
    if (!authLoaded || !signedIn) {
      setLoading(false);
      return;
    }
    if (!hasLoadedRef.current) {
      setLoading(true);
    }
    try {
      const res = await fetchPhotos(getToken, {
        cloud: cloudFilter,
        colorMood: moodFilter,
      });
      const fetched = res.photos.map(normalizePhoto);
      setPhotos((prev) => {
        const inFlight = prev.filter(
          (p) => p.upload_stage === "uploading" || (p.id.startsWith("temp-") && p.upload_stage)
        );
        const fetchedIds = new Set(fetched.map((p) => p.id));
        const keptPending = prev.filter(
          (p) =>
            !p.id.startsWith("temp-") &&
            !fetchedIds.has(p.id) &&
            (p.upload_stage === "analyzing" || p.upload_stage === "error")
        );
        return [...inFlight, ...keptPending, ...fetched];
      });
      hasLoadedRef.current = true;
    } catch (err) {
      pushToast(err instanceof Error ? err.message : "Could not load skies", true);
    } finally {
      setLoading(false);
    }
  }, [authLoaded, signedIn, getToken, cloudFilter, moodFilter, pushToast]);

  useEffect(() => {
    refreshPhotos();
  }, [refreshPhotos]);

  const handleUpload = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList).filter(
        (f) => f.type.startsWith("image/") || /\.(jpg|jpeg|png|webp|bmp|tif|tiff)$/i.test(f.name)
      );
      if (files.length === 0) {
        pushToast("Please choose image files (JPG, PNG, WebP).", true);
        return;
      }

      const now = Date.now();
      trackEvent("sky-upload-start", { count: files.length });
      const jobs = files.map((file, idx) => {
        const tempId = `temp-${now}-${idx}`;
        const blobUrl = safeCreateObjectURL(file);
        if (blobUrl) blobUrlsRef.current.set(tempId, blobUrl);

        const optimistic: SkyPhoto = {
          id: tempId,
          title: titleFromFilename(file.name),
          original_filename: file.name,
          captured_date: isoDateFromFile(file),
          uploaded_at: new Date(now).toISOString(),
          width: 0,
          height: 0,
          color_mood: "pending",
          color_mood_label: "Uploading…",
          color_mood_hex: "#E5C683",
          dominant_hue: 0,
          warmth: 0,
          palette: [],
          primary_cloud_id: null,
          primary_cloud_code: null,
          total_cloud_cover: 0,
          clouds: [],
          global_top3: [],
          engine_mode: "pending",
          image_url: blobUrl,
          thumb_url: blobUrl,
          mask_url: "",
          upload_stage: "uploading",
        };
        return { file, tempId, blobUrl, optimistic };
      });

      setPhotos((prev) => [...jobs.map((j) => j.optimistic), ...prev]);
      activeUploadsRef.current += jobs.length;
      setUploading(true);

      await Promise.all(
        jobs.map(async ({ file, tempId, blobUrl }) => {
          let saved: SkyPhoto | null = null;
          try {
            const uploadRes = await uploadSkyFiles(getToken, [file], { deferAnalysis: true });
            saved = uploadRes.created[0] ?? null;
            if (!saved) {
              throw new Error(uploadRes.errors[0]?.error || "Upload failed");
            }

            if (blobUrl) {
              blobUrlsRef.current.delete(tempId);
              blobUrlsRef.current.set(saved.id, blobUrl);
            }

            const savedWithPreview: SkyPhoto = {
              ...saved,
              thumb_url: blobUrl || saved.thumb_url,
              image_url: blobUrl || saved.image_url,
              upload_stage: "analyzing",
              upload_error: undefined,
            };

            setPhotos((prev) => prev.map((p) => (p.id === tempId ? savedWithPreview : p)));
          } catch (err) {
            setPhotos((prev) => prev.filter((p) => p.id !== tempId));
            if (blobUrl) {
              blobUrlsRef.current.delete(tempId);
              safeRevokeObjectURL(blobUrl);
            }
            pushToast(err instanceof Error ? err.message : `Upload failed for ${file.name}`, true);
            trackEvent("sky-upload-error", { stage: "upload" });
            activeUploadsRef.current = Math.max(0, activeUploadsRef.current - 1);
            if (activeUploadsRef.current === 0) setUploading(false);
            return;
          }

          try {
            const analyzed = await reanalyzePhoto(getToken, saved.id, 0.5);
            const readyPhoto: SkyPhoto = {
              ...analyzed,
              upload_stage: undefined,
              upload_error: undefined,
            };

            setPhotos((prev) => prev.map((p) => (p.id === saved!.id ? readyPhoto : p)));
            setSelectedPhoto((curr) => (curr && curr.id === saved!.id ? readyPhoto : curr));

            if (blobUrl) {
              blobUrlsRef.current.delete(saved.id);
              safeRevokeObjectURL(blobUrl);
            }
            pushToast(`Cloud patterns ready for "${analyzed.title}".`);
            trackEvent("sky-upload-complete", {
              primary_cloud: analyzed.clouds[0]?.name ?? "Clear Sky",
              color_mood: analyzed.color_mood,
              cloud_cover_pct: Math.round(analyzed.total_cloud_cover),
              duration_ms: Date.now() - now,
            });
          } catch (err) {
            const msg = err instanceof Error ? err.message : "Cloud prediction failed";
            trackEvent("sky-upload-error", { stage: "prediction" });
            setPhotos((prev) =>
              prev.map((p) =>
                p.id === saved!.id ? { ...p, upload_stage: "error", upload_error: msg } : p
              )
            );
            setSelectedPhoto((curr) =>
              curr && curr.id === saved!.id
                ? { ...curr, upload_stage: "error", upload_error: msg }
                : curr
            );
            pushToast(`Prediction failed for "${saved.title}": ${msg}`, true);
          } finally {
            activeUploadsRef.current = Math.max(0, activeUploadsRef.current - 1);
            if (activeUploadsRef.current === 0) setUploading(false);
          }
        })
      );
    },
    [getToken, pushToast]
  );

  // Drag & Drop anywhere on the Sky Journal route
  useEffect(() => {
    if (!authLoaded || !signedIn) return;
    let depth = 0;
    const onEnter = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes("Files")) {
        e.preventDefault();
        depth++;
        setDragging(true);
      }
    };
    const onOver = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes("Files")) e.preventDefault();
    };
    const onLeave = () => {
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      depth = 0;
      setDragging(false);
      if (e.dataTransfer?.files.length) handleUpload(e.dataTransfer.files);
    };
    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragover", onOver);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, [authLoaded, signedIn, handleUpload]);

  const handleOpenPhoto = async (id: string) => {
    if (id.startsWith("temp-")) return;
    const localPhoto = photos.find((p) => p.id === id);
    try {
      const detail = await fetchPhotoDetail(getToken, id);
      const normalized = normalizePhoto(detail);
      if (
        localPhoto?.upload_stage &&
        (normalized.engine_mode === "pending" || localPhoto.upload_stage === "error")
      ) {
        setSelectedPhoto({
          ...normalized,
          upload_stage: localPhoto.upload_stage,
          upload_error: localPhoto.upload_error,
        });
      } else {
        setSelectedPhoto(normalized);
      }
      trackEvent("photo-inspect", {
        clouds_count: normalized.clouds.length,
        color_mood: normalized.color_mood,
      });
    } catch (err) {
      pushToast(err instanceof Error ? err.message : "Could not open photo", true);
    }
  };

  const hasFilters = Boolean(cloudFilter.length > 0 || moodFilter.length > 0);
  const moodCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of photos) map.set(p.color_mood, (map.get(p.color_mood) ?? 0) + 1);
    return map;
  }, [photos]);

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deletePhoto(getToken, deleteTarget.id);
      if (selectedPhoto?.id === deleteTarget.id) setSelectedPhoto(null);
      setDeleteTarget(null);
      await refreshPhotos();
      trackEvent("photo-delete");
      pushToast("Sky photo removed.");
    } catch (err) {
      pushToast(err instanceof Error ? err.message : "Delete failed", true);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      {dragging && !uploadModalOpen && (
        <div className="drag-overlay" aria-hidden="true">
          <div className="drag-card">
            <h2>Release to archive your sky</h2>
            <p>We’ll map every cloud type on ZeroGPU, dress it in its signature pattern, and sort its sunset hues.</p>
          </div>
        </div>
      )}

      <section className="controls-bar">
        <div className="view-tabs" role="tablist">
          {VIEW_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={viewMode === t.id}
              className={`view-tab ${viewMode === t.id ? "active" : ""}`}
              onClick={() => {
                setViewMode(t.id);
                trackEvent("gallery-view-change", { mode: t.id });
              }}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="filter-controls">
          <SoftSelect
            values={cloudFilter}
            onChange={(next) => {
              setCloudFilter(next);
              trackEvent("gallery-filter-change", { kind: "cloud", count: next.length });
            }}
            placeholder="All cloud types"
            ariaLabel="Filter by cloud type"
            align="left"
            options={catalog.clouds.map((c) => ({
              value: c.code,
              label: c.name,
            }))}
          />
          <SoftSelect
            values={moodFilter}
            onChange={(next) => {
              setMoodFilter(next);
              trackEvent("gallery-filter-change", { kind: "mood", count: next.length });
            }}
            placeholder="All sunset moods"
            ariaLabel="Filter by sunset mood"
            align="right"
            options={catalog.color_moods.map((m) => ({
              value: m.key,
              label: m.label,
              swatch: m.swatch_hex,
            }))}
          />
          <button
            className="btn-ghost-sm"
            type="button"
            disabled={!hasFilters}
            onClick={() => {
              setCloudFilter([]);
              setMoodFilter([]);
              trackEvent("gallery-filter-change", { kind: "reset", count: 0 });
            }}
          >
            Reset
          </button>
          <button
            className="btn-gold btn-gold-compact"
            type="button"
            onClick={() => {
              setUploadModalOpen(true);
              trackEvent("sky-upload-open", { source: "toolbar" });
            }}
            disabled={uploading}
          >
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M10 13V4m0 0-3.5 3.5M10 4l3.5 3.5" />
              <path d="M3.5 13.5v1.2A2.3 2.3 0 0 0 5.8 17h8.4a2.3 2.3 0 0 0 2.3-2.3v-1.2" />
            </svg>
            <span>{uploading ? "Uploading…" : "Upload Skies"}</span>
          </button>
        </div>
      </section>

      <section className="mood-ribbon">
        {catalog.color_moods.map((m) => {
          const active = moodFilter.includes(m.key);
          const count = moodCounts.get(m.key) ?? 0;
          return (
            <button
              key={m.key}
              type="button"
              className={`mood-pill ${active ? "active" : ""}`}
              onClick={() =>
                setMoodFilter((prev) => {
                  const next = prev.includes(m.key)
                    ? prev.filter((k) => k !== m.key)
                    : [...prev, m.key];
                  trackEvent("gallery-filter-change", { kind: "ribbon", count: next.length });
                  return next;
                })
              }
              title={m.subtitle}
            >
              <span className="mood-swatch" style={{ background: m.swatch_hex }} />
              <span>{m.label}</span>
              {count > 0 && moodFilter.length === 0 && <span className="mood-count">{count}</span>}
            </button>
          );
        })}
      </section>

      <main className="gallery-root">
        <GalleryView
          photos={photos}
          catalog={catalog}
          viewMode={viewMode}
          loading={loading}
          hasFilters={hasFilters}
          onOpenPhoto={handleOpenPhoto}
          onResetFilters={() => {
            setCloudFilter([]);
            setMoodFilter([]);
            trackEvent("gallery-filter-change", { kind: "reset", count: 0 });
          }}
          onUploadClick={() => {
            setUploadModalOpen(true);
            trackEvent("sky-upload-open", { source: "empty-state" });
          }}
        />
      </main>

      <UploadDialog
        open={uploadModalOpen}
        onClose={() => setUploadModalOpen(false)}
        onFilesSelected={handleUpload}
      />

      {selectedPhoto && (
        <PhotoModal
          photo={selectedPhoto}
          cloudById={cloudById}
          disableEscape={Boolean(deleteTarget) || flagModalOpen}
          flagged={flaggedPhotoIds.has(selectedPhoto.id)}
          onFlagMistake={() => setFlagModalOpen(true)}
          onClose={() => {
            setFlagModalOpen(false);
            setSelectedPhoto(null);
          }}
          onSaveMeta={async (patch) => {
            try {
              const updated = await patchPhotoMeta(getToken, selectedPhoto.id, patch);
              setSelectedPhoto(updated);
              await refreshPhotos();
            } catch (err) {
              pushToast(err instanceof Error ? err.message : "Save failed", true);
            }
          }}
          onReanalyze={async () => {
            trackEvent("photo-reanalyze");
            pushToast("Re-analyzing cloud patterns on ZeroGPU…", false, 15000);
            try {
              const updated = await reanalyzePhoto(getToken, selectedPhoto.id, 0.5);
              setSelectedPhoto(updated);
              await refreshPhotos();
              pushToast("Cloud patterns refreshed.");
            } catch (err) {
              pushToast(err instanceof Error ? err.message : "Re-analysis failed", true);
            }
          }}
          onDelete={async () => {
            setDeleteTarget(selectedPhoto);
          }}
        />
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={`Remove "${deleteTarget?.title ?? ""}"?`}
        description="This sky photograph, its color palette, and its cloud pattern masks will be permanently removed from your journal."
        previewUrl={deleteTarget?.thumb_url}
        confirmLabel="Delete Sky"
        cancelLabel="Keep Photo"
        busy={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => {
          if (!deleting) setDeleteTarget(null);
        }}
      />

      {selectedPhoto && (
        <FlagMistakeDialog
          open={flagModalOpen}
          photo={selectedPhoto}
          catalogClouds={catalog.clouds}
          onClose={() => setFlagModalOpen(false)}
          onSubmit={async (payload) => {
            try {
              await flagPhotoMistake(getToken, selectedPhoto.id, payload);
              trackEvent("photo-flag-mistake", {
                has_suggestion: Boolean(payload.suggested_cloud),
              });
              setFlaggedPhotoIds((prev) => {
                const next = new Set(prev);
                next.add(selectedPhoto.id);
                return next;
              });
              setFlagModalOpen(false);
              pushToast("Thanks! Flagged for review in the Admin Console.");
            } catch (err) {
              pushToast(err instanceof Error ? err.message : "Could not flag photo", true);
            }
          }}
        />
      )}
    </>
  );
}

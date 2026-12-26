import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SignInButton, useAuth } from "@clerk/clerk-react";
import {
  deletePhoto,
  fetchCatalog,
  fetchPhotoDetail,
  fetchPhotos,
  patchPhotoMeta,
  reanalyzePhoto,
  uploadSkyFiles,
  type TokenGetter,
} from "./lib/api";
import type { SkyBackdropController } from "./lib/skyBackdrop";
import type { CatalogResponse, SkyPhoto, SkyState, ViewMode } from "./lib/types";
import { GalleryView } from "./components/GalleryView";
import { Header } from "./components/Header";
import { PhotoModal } from "./components/PhotoModal";
import { SkyBackdrop } from "./components/SkyBackdrop";

interface InnerProps {
  clerkEnabled: boolean;
  signedIn: boolean;
  getToken: TokenGetter;
}

const VIEW_TABS: { id: ViewMode; label: string }[] = [
  { id: "gallery", label: "Gallery" },
  { id: "date", label: "By Date" },
  { id: "color", label: "By Color" },
  { id: "cloud", label: "By Cloud Type" },
];

export function AureliaAppInner({ clerkEnabled, signedIn, getToken }: InnerProps) {
  const skyCtrlRef = useRef<SkyBackdropController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [skyState, setSkyState] = useState<SkyState | null>(null);
  const [catalog, setCatalog] = useState<CatalogResponse>({ clouds: [], color_moods: [], excluded_mask_ids: [0, 12] });
  const [photos, setPhotos] = useState<SkyPhoto[]>([]);
  const [totalInLibrary, setTotalInLibrary] = useState(0);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>("gallery");
  const [cloudFilter, setCloudFilter] = useState("");
  const [moodFilter, setMoodFilter] = useState("");
  const [search, setSearch] = useState("");
  const [selectedPhoto, setSelectedPhoto] = useState<SkyPhoto | null>(null);
  const [toasts, setToasts] = useState<{ id: number; message: string; error?: boolean }[]>([]);

  const toastIdRef = useRef(0);
  const pushToast = useCallback((message: string, error = false, ms = 3600) => {
    const id = ++toastIdRef.current;
    setToasts((prev) => [...prev, { id, message, error }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), ms);
  }, []);

  const cloudById = useMemo(
    () => new Map(catalog.clouds.map((c) => [c.id, c])),
    [catalog.clouds]
  );

  useEffect(() => {
    fetchCatalog().then(setCatalog).catch(() => undefined);
  }, []);

  const refreshPhotos = useCallback(async () => {
    if (!signedIn) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await fetchPhotos(getToken, {
        cloud: cloudFilter,
        colorMood: moodFilter,
        q: search,
      });
      setPhotos(res.photos);
      setTotalInLibrary(res.total_in_library);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : "Could not load skies", true);
    } finally {
      setLoading(false);
    }
  }, [signedIn, getToken, cloudFilter, moodFilter, search, pushToast]);

  useEffect(() => {
    const timer = setTimeout(refreshPhotos, search ? 180 : 0);
    return () => clearTimeout(timer);
  }, [refreshPhotos, search]);

  const handleUpload = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList).filter(
        (f) => f.type.startsWith("image/") || /\.(jpg|jpeg|png|webp|bmp|tif|tiff)$/i.test(f.name)
      );
      if (files.length === 0) {
        pushToast("Please choose image files (JPG, PNG, WebP).", true);
        return;
      }
      setUploading(true);
      pushToast(`Analyzing ${files.length} ${files.length === 1 ? "sky" : "skies"} on Hugging Face ZeroGPU…`, false, 15000);
      try {
        const res = await uploadSkyFiles(getToken, files);
        await refreshPhotos();
        if (res.created.length === 1) {
          setSelectedPhoto(res.created[0]);
          pushToast(`Added "${res.created[0].title}" to your sky gallery.`);
        } else {
          pushToast(`Added ${res.created.length} new skies to your gallery.`);
        }
        if (res.errors.length > 0) {
          pushToast(`${res.errors.length} file(s) skipped: ${res.errors[0].error}`, true);
        }
      } catch (err) {
        pushToast(err instanceof Error ? err.message : "Upload failed", true);
      } finally {
        setUploading(false);
        if (fileInputRef.current) fileInputRef.current.value = "";
      }
    },
    [getToken, refreshPhotos, pushToast]
  );

  // Drag & Drop anywhere
  useEffect(() => {
    if (!signedIn) return;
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
  }, [signedIn, handleUpload]);

  const handleOpenPhoto = async (id: string) => {
    try {
      const detail = await fetchPhotoDetail(getToken, id);
      setSelectedPhoto(detail);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : "Could not open photo", true);
    }
  };

  const hasFilters = Boolean(cloudFilter || moodFilter || search);
  const moodCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of photos) map.set(p.color_mood, (map.get(p.color_mood) ?? 0) + 1);
    return map;
  }, [photos]);

  return (
    <>
      <SkyBackdrop controllerRef={skyCtrlRef} onStateChange={setSkyState} />

      {dragging && (
        <div className="drag-overlay" aria-hidden="true">
          <div className="drag-card">
            <h2>Release to archive your sky</h2>
            <p>We’ll map every cloud type on ZeroGPU, dress it in its signature pattern, and sort its sunset hues.</p>
          </div>
        </div>
      )}

      <div className="page-shell">
        <Header
          totalSkies={totalInLibrary}
          skyState={skyState}
          onSelectHour={(h) => skyCtrlRef.current?.setManualHour(h)}
          onUploadClick={() => fileInputRef.current?.click()}
          uploading={uploading}
          clerkEnabled={clerkEnabled}
          signedIn={signedIn}
        />

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files?.length) handleUpload(e.target.files);
          }}
        />

        {!signedIn ? (
          <main className="auth-gate">
            <div className="auth-card">
              <span className="auth-badge">✦ Personal Sky Journal</span>
              <h2>Your private sanctuary of clouds &amp; sunsets</h2>
              <p>
                Sign in to upload sky photographs, organize them by date, sunset palette, and cloud genus,
                and inspect every formation through soft bespoke patterns.
              </p>
              <SignInButton mode="modal">
                <button className="btn-gold" type="button">Begin Your Sky Journal</button>
              </SignInButton>
            </div>
          </main>
        ) : (
          <>
            <section className="controls-bar">
              <div className="view-tabs" role="tablist">
                {VIEW_TABS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={viewMode === t.id}
                    className={`view-tab ${viewMode === t.id ? "active" : ""}`}
                    onClick={() => setViewMode(t.id)}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <div className="filter-controls">
                <div className="search-wrap">
                  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
                    <circle cx="9" cy="9" r="5.5" />
                    <path d="m13.2 13.2 3.3 3.3" />
                  </svg>
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search skies, moods, clouds…"
                  />
                </div>
                <select className="soft-select" value={cloudFilter} onChange={(e) => setCloudFilter(e.target.value)}>
                  <option value="">All cloud types</option>
                  {catalog.clouds.map((c) => (
                    <option key={c.code} value={c.code}>{c.code} — {c.name}</option>
                  ))}
                </select>
                <select className="soft-select" value={moodFilter} onChange={(e) => setMoodFilter(e.target.value)}>
                  <option value="">All sunset moods</option>
                  {catalog.color_moods.map((m) => (
                    <option key={m.key} value={m.key}>{m.label}</option>
                  ))}
                </select>
                {hasFilters && (
                  <button
                    className="btn-ghost-sm"
                    type="button"
                    onClick={() => { setSearch(""); setCloudFilter(""); setMoodFilter(""); }}
                  >
                    Reset
                  </button>
                )}
              </div>
            </section>

            <section className="mood-ribbon">
              {catalog.color_moods.map((m) => {
                const active = moodFilter === m.key;
                const count = moodCounts.get(m.key) ?? 0;
                return (
                  <button
                    key={m.key}
                    type="button"
                    className={`mood-pill ${active ? "active" : ""}`}
                    onClick={() => setMoodFilter(active ? "" : m.key)}
                    title={m.subtitle}
                  >
                    <span className="mood-swatch" style={{ background: m.swatch_hex }} />
                    <span>{m.label}</span>
                    {count > 0 && !moodFilter && <span className="mood-count">{count}</span>}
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
                onResetFilters={() => { setSearch(""); setCloudFilter(""); setMoodFilter(""); }}
                onUploadClick={() => fileInputRef.current?.click()}
              />
            </main>
          </>
        )}

        <footer className="site-footer">
          <span className="gold-flourish">✦</span>
          <span>Powered by Hugging Face ZeroGPU &middot; Vercel &middot; Neon Postgres &amp; S3 Storage &middot; Clerk</span>
          <span className="gold-flourish">✦</span>
        </footer>
      </div>

      {selectedPhoto && (
        <PhotoModal
          photo={selectedPhoto}
          cloudById={cloudById}
          onClose={() => setSelectedPhoto(null)}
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
            if (!window.confirm(`Remove "${selectedPhoto.title}" from your sky gallery?`)) return;
            try {
              await deletePhoto(getToken, selectedPhoto.id);
              setSelectedPhoto(null);
              await refreshPhotos();
              pushToast("Sky photo removed.");
            } catch (err) {
              pushToast(err instanceof Error ? err.message : "Delete failed", true);
            }
          }}
        />
      )}

      <div className="toast-stack" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.error ? "error" : ""}`}>
            <span className="gold-flourish">{t.error ? "!" : "✦"}</span>
            <span>{t.message}</span>
          </div>
        ))}
      </div>
    </>
  );
}

export function ClerkWrappedApp() {
  const { isSignedIn, getToken } = useAuth();
  return (
    <AureliaAppInner
      clerkEnabled={true}
      signedIn={Boolean(isSignedIn)}
      getToken={getToken}
    />
  );
}

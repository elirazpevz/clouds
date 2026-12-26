import { useEffect, useRef, useState } from "react";
import { trackEvent } from "../lib/analytics";
import {
  EXCLUDED_MASK_IDS,
  readMaskData,
  renderPatternMaskOverlay,
  type MaskData,
} from "../lib/patterns";
import type { CloudCatalogEntry, SkyPhoto } from "../lib/types";
import { PatternSwatch } from "./PatternSwatch";

interface Props {
  photo: SkyPhoto;
  cloudById: Map<number, CloudCatalogEntry>;
  disableEscape?: boolean;
  flagged?: boolean;
  onFlagMistake?: () => void;
  onClose: () => void;
  onSaveMeta: (patch: { title?: string; captured_date?: string }) => Promise<void>;
  onReanalyze: () => Promise<void>;
  onDelete: () => Promise<void>;
}

export function PhotoModal({
  photo,
  cloudById,
  disableEscape = false,
  flagged = false,
  onFlagMistake,
  onClose,
  onSaveMeta,
  onReanalyze,
  onDelete,
}: Props) {
  const [title, setTitle] = useState(photo.title);
  const [date, setDate] = useState(photo.captured_date);
  const [patternsVisible, setPatternsVisible] = useState(true);
  const [peeking, setPeeking] = useState(false);
  const [opacity, setOpacity] = useState(0.72);
  const [spotlightId, setSpotlightId] = useState<number | null>(null);
  const [lockedId, setLockedId] = useState<number | null>(null);
  const [maskData, setMaskData] = useState<MaskData | null>(null);
  const [tooltip, setTooltip] = useState<{ text: string; x: number; y: number } | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isAnalyzing = photo.upload_stage === "analyzing" || photo.engine_mode === "pending";

  useEffect(() => {
    setTitle(photo.title);
    setDate(photo.captured_date);
    setSpotlightId(null);
    setLockedId(null);
    setMaskData(null);

    if (isAnalyzing || !photo.mask_url) {
      return;
    }

    let cancelled = false;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (!cancelled) setMaskData(readMaskData(img));
    };
    img.src = `${photo.mask_url}?v=${Date.now()}`;
    return () => {
      cancelled = true;
    };
  }, [photo, isAnalyzing]);

  useEffect(() => {
    if (!maskData || !canvasRef.current) return;
    const raf = requestAnimationFrame(() => {
      if (canvasRef.current) {
        renderPatternMaskOverlay(canvasRef.current, maskData, {
          opacity,
          spotlightId,
          visible: patternsVisible && !peeking,
        });
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [maskData, opacity, spotlightId, patternsVisible, peeking]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !disableEscape) onClose();
    };
    window.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [onClose, disableEscape]);

  const handleCanvasMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!maskData || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const px = Math.min(maskData.width - 1, Math.max(0, Math.floor(((e.clientX - rect.left) / rect.width) * maskData.width)));
    const py = Math.min(maskData.height - 1, Math.max(0, Math.floor(((e.clientY - rect.top) / rect.height) * maskData.height)));
    const cid = maskData.ids[py * maskData.width + px];
    if (EXCLUDED_MASK_IDS.has(cid)) {
      setTooltip(null);
      return;
    }
    const info = cloudById.get(cid);
    if (!info) {
      setTooltip(null);
      return;
    }
    setTooltip({
      text: `${info.name} (${info.pattern_name})`,
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    });
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-shell">
        <div className="modal-header">
          <div className="modal-title-group">
            <input
              className="modal-title-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onBlur={() => {
                if (title.trim() && title !== photo.title) onSaveMeta({ title });
              }}
              aria-label="Photo title"
            />
            <div className="modal-meta-row">
              <label className="meta-chip date-chip">
                <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
                  <rect x="2" y="3" width="12" height="11" rx="2" />
                  <path d="M5 1.8v2.4M11 1.8v2.4M2 6.5h12" />
                </svg>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => {
                    setDate(e.target.value);
                    onSaveMeta({ captured_date: e.target.value });
                  }}
                />
              </label>
              <span className="meta-chip mood-chip">
                <span className="mood-swatch" style={{ background: photo.color_mood_hex }} />
                {photo.color_mood_label}
              </span>
              <span className="meta-chip cover-chip">{photo.total_cloud_cover.toFixed(1)}% cloud veil</span>
            </div>
          </div>

          <div className="modal-header-right">
            <div className="palette-strip" title="Extracted sky color palette">
              {photo.palette.map((hex, i) => (
                <span key={`${hex}-${i}`} style={{ background: hex }} title={hex} />
              ))}
            </div>
            <button className="icon-btn" type="button" onClick={onReanalyze} title="Re-analyze cloud masks">
              <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <path d="M16.5 10a6.5 6.5 0 1 1-1.9-4.6L17 7.8" />
                <path d="M17 3.8v4h-4" />
              </svg>
            </button>
            <button className="icon-btn danger" type="button" onClick={onDelete} title="Delete photo">
              <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4.5 6h11M8 6V4.5A1.5 1.5 0 0 1 9.5 3h1A1.5 1.5 0 0 1 12 4.5V6m2.5 0-.6 9.5a2 2 0 0 1-2 1.8H8.1a2 2 0 0 1-2-1.8L5.5 6" />
              </svg>
            </button>
            <button className="icon-btn close-btn" type="button" onClick={onClose} title="Close (Esc)">
              <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                <path d="M5 5l10 10M15 5 5 15" />
              </svg>
            </button>
          </div>
        </div>

        <div className="modal-scroll">
          <div className="viewer-stage-wrap">
            <div className="viewer-stage">
              <img src={photo.image_url} alt={photo.title} crossOrigin="anonymous" />
              <canvas
                ref={canvasRef}
                id="patternCanvas"
                onMouseMove={handleCanvasMove}
                onMouseLeave={() => setTooltip(null)}
              />
              {isAnalyzing && (
                <div className="modal-analyzing-pill" role="status">
                  <span className="status-spinner" aria-hidden="true" />
                  <span>Predicting cloud formations…</span>
                </div>
              )}
              {tooltip && (
                <div className="hover-tooltip" style={{ left: tooltip.x, top: tooltip.y }}>
                  {tooltip.text}
                </div>
              )}
            </div>
          </div>

          <div className="viewer-controls">
            <div className="control-cluster">
              <button
                className={`pill-toggle ${patternsVisible ? "active" : ""}`}
                type="button"
                onClick={() => {
                  setPatternsVisible((v) => {
                    const next = !v;
                    trackEvent("photo-mask-toggle", { visible: next });
                    return next;
                  });
                }}
              >
                {patternsVisible ? <><span className="sparkle">✦</span> Patterns On</> : "Patterns Off"}
              </button>
              <button
                className="pill-toggle"
                type="button"
                onMouseDown={() => setPeeking(true)}
                onMouseUp={() => setPeeking(false)}
                onMouseLeave={() => setPeeking(false)}
                onTouchStart={() => setPeeking(true)}
                onTouchEnd={() => setPeeking(false)}
              >
                Hold to Peek
              </button>
              {!isAnalyzing && onFlagMistake && (
                <button
                  className={`pill-toggle flag-trigger-btn ${flagged ? "flagged" : ""}`}
                  type="button"
                  onClick={onFlagMistake}
                  title="Report an inaccurate cloud prediction or mask"
                >
                  <span aria-hidden="true">⚑</span> {flagged ? "Flagged" : "Flag mistake"}
                </button>
              )}
            </div>

            <div className="opacity-control">
              <label htmlFor="opacitySlider">Pattern &amp; veil</label>
              <input
                id="opacitySlider"
                type="range"
                min={20}
                max={95}
                value={Math.round(opacity * 100)}
                onChange={(e) => setOpacity(Number(e.target.value) / 100)}
              />
              <span>{Math.round(opacity * 100)}%</span>
            </div>

            <div className="legend-pills">
              {photo.clouds.map((c) => {
                const isSpot = spotlightId === c.taxonomy_id;
                const isDim = spotlightId !== null && spotlightId !== c.taxonomy_id;
                return (
                  <button
                    key={c.taxonomy_id}
                    type="button"
                    className={`legend-pill ${isSpot ? "spotlight" : ""} ${isDim ? "dimmed" : ""}`}
                    onMouseEnter={() => { if (lockedId === null) setSpotlightId(c.taxonomy_id); }}
                    onMouseLeave={() => { if (lockedId === null) setSpotlightId(null); }}
                    onClick={() => {
                      const next = lockedId === c.taxonomy_id ? null : c.taxonomy_id;
                      setLockedId(next);
                      setSpotlightId(next);
                    }}
                  >
                    <PatternSwatch classId={c.taxonomy_id} size={36} />
                    <span>{c.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <section className="field-guide-section">
            <div className="section-heading">
              <span className="hairline" />
              <h2><span className="gold-flourish">✦</span> Clouds in This Sky <span className="gold-flourish">✦</span></h2>
              <span className="hairline" />
            </div>
            <p className="section-subtitle">
              Only detected cloud formations wear a pattern — hover or tap a card to spotlight it across the sky above.
            </p>
            <div className="guide-grid">
              {isAnalyzing ? (
                <div className="guide-card guide-card-skeleton" role="status" aria-busy="true">
                  <div className="guide-skeleton-head">
                    <span className="status-spinner" aria-hidden="true" />
                    <strong>Analyzing cloud formations…</strong>
                  </div>
                  <p className="guide-summary">
                    Mapping cloud types, sky coverage, and sunset palette on ZeroGPU…
                  </p>
                  <div className="skeleton-bar guide-skeleton-bar" aria-hidden="true" />
                  <div className="skeleton-bar guide-skeleton-bar short" aria-hidden="true" />
                </div>
              ) : photo.clouds.length === 0 ? (
                <div className="guide-card">
                  <p className="guide-summary">
                    This photograph captures a serene, open sky with no prominent cloud formations detected above the threshold.
                  </p>
                </div>
              ) : (
                photo.clouds.map((c) => {
                  const g = c.guide || cloudById.get(c.taxonomy_id);
                  const isSpot = spotlightId === c.taxonomy_id;
                  return (
                    <article
                      key={c.taxonomy_id}
                      className={`guide-card ${isSpot ? "spotlight" : ""}`}
                      onMouseEnter={() => { if (lockedId === null) setSpotlightId(c.taxonomy_id); }}
                      onMouseLeave={() => { if (lockedId === null) setSpotlightId(null); }}
                      onClick={() => {
                        const next = lockedId === c.taxonomy_id ? null : c.taxonomy_id;
                        setLockedId(next);
                        setSpotlightId(next);
                      }}
                    >
                      <div className="guide-card-head">
                        <PatternSwatch classId={c.taxonomy_id} className="guide-swatch" size={96} />
                        <div className="guide-title-wrap">
                          <div className="guide-eyebrow">
                            <span className="pattern-label">Pattern: {g?.pattern_name ?? "Custom Veil"}</span>
                          </div>
                          <h3>{g?.name ?? c.name}</h3>
                          <div className="guide-latin">“{g?.latin ?? ""}”</div>
                        </div>
                      </div>
                      <div className="guide-metrics">
                        <div className="metric-box">
                          <div className="metric-label">Sky Share</div>
                          <div className="metric-val">{c.coverage_pct.toFixed(1)}%</div>
                        </div>
                        <div className="metric-box">
                          <div className="metric-label">Confidence</div>
                          <div className="metric-val">{Math.round(c.confidence * 100)}%</div>
                        </div>
                        <div className="metric-box">
                          <div className="metric-label">Altitude</div>
                          <div className="metric-val">{g?.altitude_band ?? "—"}</div>
                        </div>
                      </div>
                      <p className="guide-summary">{g?.summary ?? ""}</p>
                      <div className="guide-details">
                        <div className="guide-detail-row"><strong>Elevation:</strong> {g?.altitude_range ?? "—"}</div>
                        <div className="guide-detail-row"><strong>How it forms:</strong> {g?.formation ?? "—"}</div>
                        <div className="guide-detail-row"><strong>Weather clue:</strong> {g?.weather_signal ?? "—"}</div>
                      </div>
                      <div className="sky-note">
                        <span>✦ Sky-watcher note:</span> {g?.sky_tip ?? ""}
                      </div>
                    </article>
                  );
                })
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

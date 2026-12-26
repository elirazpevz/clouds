import { useEffect, useRef, useState } from "react";
import {
  EXCLUDED_MASK_IDS,
  readMaskData,
  renderPatternMaskOverlay,
  type MaskData,
} from "../lib/patterns";
import type { AdminPhotoItem, CloudCatalogEntry, FeedbackStatus } from "../lib/types";
import { PatternSwatch } from "./PatternSwatch";

interface Props {
  photo: AdminPhotoItem;
  cloudById: Map<number, CloudCatalogEntry>;
  onClose: () => void;
  onToggleFlagStatus: (flagId: string, nextStatus: FeedbackStatus) => Promise<void>;
}

function shortUserId(userId: string): string {
  if (userId.length <= 12) return userId;
  return `${userId.slice(0, 6)}…${userId.slice(-4)}`;
}

function confidenceTier(conf: number): "low" | "mid" | "high" {
  if (conf < 0.55) return "low";
  if (conf < 0.7) return "mid";
  return "high";
}

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function AdminMaskInspectorModal({
  photo,
  cloudById,
  onClose,
  onToggleFlagStatus,
}: Props) {
  const [patternsVisible, setPatternsVisible] = useState(true);
  const [peeking, setPeeking] = useState(false);
  const [opacity, setOpacity] = useState(0.72);
  const [spotlightId, setSpotlightId] = useState<number | null>(null);
  const [lockedId, setLockedId] = useState<number | null>(null);
  const [maskData, setMaskData] = useState<MaskData | null>(null);
  const [tooltip, setTooltip] = useState<{ text: string; x: number; y: number } | null>(null);
  const [busyFlagId, setBusyFlagId] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isPending = photo.engine_mode === "pending";

  useEffect(() => {
    setSpotlightId(null);
    setLockedId(null);
    setMaskData(null);

    if (isPending || !photo.mask_url) return;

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
  }, [photo.id, photo.mask_url, isPending]);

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
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [onClose]);

  const handleCanvasMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!maskData || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const px = Math.min(
      maskData.width - 1,
      Math.max(0, Math.floor(((e.clientX - rect.left) / rect.width) * maskData.width))
    );
    const py = Math.min(
      maskData.height - 1,
      Math.max(0, Math.floor(((e.clientY - rect.top) / rect.height) * maskData.height))
    );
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

  const handleFlagToggle = async (flagId: string, nextStatus: FeedbackStatus) => {
    setBusyFlagId(flagId);
    try {
      await onToggleFlagStatus(flagId, nextStatus);
    } finally {
      setBusyFlagId(null);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Inspect ${photo.title}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-shell admin-inspector-shell">
        <div className="modal-header">
          <div className="modal-title-group">
            <h2 className="admin-inspector-title">{photo.title}</h2>
            <div className="modal-meta-row">
              <span className="meta-chip">{shortUserId(photo.user_id)}</span>
              <span className="meta-chip">{formatDateTime(photo.uploaded_at)}</span>
              <span className="meta-chip">
                {photo.width} × {photo.height}
              </span>
              <span className="meta-chip cover-chip">
                {photo.total_cloud_cover.toFixed(1)}% cloud veil
              </span>
              {photo.min_confidence !== null && (
                <span className={`confidence-pill conf-${confidenceTier(photo.min_confidence)}`}>
                  Lowest {Math.round(photo.min_confidence * 100)}%
                </span>
              )}
            </div>
          </div>

          <div className="modal-header-right">
            <button
              className="icon-btn close-btn"
              type="button"
              onClick={onClose}
              title="Close (Esc)"
              aria-label="Close inspector"
            >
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
                id="adminPatternCanvas"
                onMouseMove={handleCanvasMove}
                onMouseLeave={() => setTooltip(null)}
              />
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
                onClick={() => setPatternsVisible((v) => !v)}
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
            </div>

            <div className="opacity-control">
              <label htmlFor="adminOpacitySlider">Pattern &amp; veil</label>
              <input
                id="adminOpacitySlider"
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
                    onMouseEnter={() => {
                      if (lockedId === null) setSpotlightId(c.taxonomy_id);
                    }}
                    onMouseLeave={() => {
                      if (lockedId === null) setSpotlightId(null);
                    }}
                    onClick={() => {
                      const next = lockedId === c.taxonomy_id ? null : c.taxonomy_id;
                      setLockedId(next);
                      setSpotlightId(next);
                    }}
                  >
                    <PatternSwatch classId={c.taxonomy_id} size={32} />
                    <span>{c.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="admin-inspector-grid">
            <section className="admin-panel-card">
              <h3>Detected Cloud Confidence</h3>
              {photo.clouds.length === 0 ? (
                <p className="admin-muted">No clouds detected above threshold (engine: {photo.engine_mode}).</p>
              ) : (
                <div className="admin-conf-list">
                  {photo.clouds.map((c) => {
                    const pct = Math.round(c.confidence * 100);
                    const tier = confidenceTier(c.confidence);
                    return (
                      <div key={c.taxonomy_id} className="admin-conf-row">
                        <div className="admin-conf-head">
                          <span className="admin-conf-name">
                            <PatternSwatch classId={c.taxonomy_id} size={22} />
                            {c.name}
                          </span>
                          <span className="admin-conf-meta">
                            <span className={`confidence-pill conf-${tier}`}>{pct}%</span>
                            <span className="admin-muted">{c.coverage_pct.toFixed(1)}% sky</span>
                          </span>
                        </div>
                        <div className="admin-conf-bar">
                          <div
                            className={`admin-conf-fill conf-fill-${tier}`}
                            style={{ width: `${Math.max(4, pct)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {photo.global_top3.length > 0 && (
                <div className="admin-top3-wrap">
                  <h4>Global Classifier Top 3</h4>
                  <div className="admin-top3-list">
                    {photo.global_top3.map((g) => {
                      const fullName = cloudById.get(g.taxonomy_id)?.name ?? "Unknown Cloud";
                      return (
                        <span key={g.taxonomy_id} className="meta-chip">
                          {fullName} · {Math.round(g.confidence * 100)}%
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>

            <section className="admin-panel-card">
              <h3>User Mistake Flags ({photo.flags.length})</h3>
              {photo.flags.length === 0 ? (
                <p className="admin-muted">No users have flagged this sky as a mistake.</p>
              ) : (
                <div className="admin-inline-flags">
                  {photo.flags.map((f) => {
                    const nextStatus: FeedbackStatus = f.status === "open" ? "resolved" : "open";
                    return (
                      <div key={f.id} className="admin-inline-flag">
                        <div className="admin-inline-flag-head">
                          <span className={`status-badge status-${f.status}`}>
                            {f.status === "open" ? "Open" : "Resolved"}
                          </span>
                          <span className="admin-muted">{formatDateTime(f.created_at)}</span>
                        </div>
                        {f.suggested_cloud && (
                          <div className="admin-flag-suggestion">
                            Suggested: <strong>{f.suggested_cloud}</strong>
                          </div>
                        )}
                        <p className="admin-flag-comment">{f.comment}</p>
                        <button
                          type="button"
                          className="btn-soft-pill admin-sm-btn"
                          disabled={busyFlagId === f.id}
                          onClick={() => handleFlagToggle(f.id, nextStatus)}
                        >
                          {busyFlagId === f.id
                            ? "Updating…"
                            : f.status === "open"
                              ? "Mark Resolved"
                              : "Reopen"}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}

import { useEffect, useState } from "react";
import type { CloudCatalogEntry, SkyPhoto } from "../lib/types";

interface Props {
  open: boolean;
  photo: SkyPhoto;
  catalogClouds: CloudCatalogEntry[];
  onClose: () => void;
  onSubmit: (payload: { suggested_cloud: string | null; comment: string }) => Promise<void>;
}

const CLEAR_SKY_OPTION = "Clear Sky / No Clouds";

export function FlagMistakeDialog({ open, photo, catalogClouds, onClose, onSubmit }: Props) {
  const [suggestedCloud, setSuggestedCloud] = useState("");
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSuggestedCloud("");
    setComment("");
  }, [open, photo.id]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, submitting, onClose]);

  if (!open) return null;

  const trimmed = comment.trim();
  const canSubmit = trimmed.length >= 2 && !submitting;
  const detectedNames =
    photo.clouds.length > 0
      ? photo.clouds.map((c) => c.name).join(", ")
      : "No clouds detected";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    try {
      await onSubmit({
        suggested_cloud: suggestedCloud.trim() || null,
        comment: trimmed,
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="dialog-backdrop dialog-backdrop-top"
      role="dialog"
      aria-modal="true"
      aria-labelledby="flag-dialog-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <form className="feedback-dialog flag-dialog" onSubmit={handleSubmit}>
        <div className="feedback-dialog-head">
          <div>
            <span className="feedback-eyebrow">Help Improve Our Model</span>
            <h2 id="flag-dialog-title">Flag as a mistake</h2>
          </div>
          <button
            type="button"
            className="icon-btn close-btn"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close flag dialog"
          >
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <path d="M5 5l10 10M15 5 5 15" />
            </svg>
          </button>
        </div>

        <div className="flag-photo-summary">
          {photo.thumb_url && (
            <img src={photo.thumb_url} alt="" className="flag-photo-thumb" aria-hidden="true" />
          )}
          <div className="flag-photo-meta">
            <strong>{photo.title}</strong>
            <span>Currently detected: {detectedNames}</span>
          </div>
        </div>

        <label className="feedback-field">
          <span className="feedback-label">What cloud did you see? (optional)</span>
          <select
            className="dialog-select"
            value={suggestedCloud}
            onChange={(e) => setSuggestedCloud(e.target.value)}
            aria-label="Suggested cloud type"
          >
            <option value="">Not sure / keep blank</option>
            {catalogClouds.map((c) => (
              <option key={c.id} value={c.name}>
                {c.name}
              </option>
            ))}
            <option value={CLEAR_SKY_OPTION}>{CLEAR_SKY_OPTION}</option>
          </select>
        </label>

        <label className="feedback-field">
          <span className="feedback-label">What looks wrong?</span>
          <textarea
            className="dialog-textarea"
            rows={3}
            maxLength={1000}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="e.g. The flat gray layer was labeled as Cumulus, or the mask missed the wisps on the left…"
            required
          />
        </label>

        <div className="confirm-actions">
          <button
            type="button"
            className="btn-soft-pill"
            onClick={onClose}
            disabled={submitting}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="btn-gold btn-gold-compact"
            disabled={!canSubmit}
          >
            {submitting ? "Sending…" : "Submit Flag"}
          </button>
        </div>
      </form>
    </div>
  );
}

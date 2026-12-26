import { useEffect, useState } from "react";
import { trackEvent } from "../lib/analytics";
import { submitBugReport, type TokenGetter } from "../lib/api";
import type { BugCategory } from "../lib/types";

interface Props {
  open: boolean;
  getToken: TokenGetter;
  onClose: () => void;
  onSubmitted: () => void;
  onError: (msg: string) => void;
}

const CATEGORIES: { id: BugCategory; label: string }[] = [
  { id: "ui", label: "Visual / UI" },
  { id: "upload_mask", label: "Upload / Mask" },
  { id: "observatory", label: "Observatory" },
  { id: "other", label: "Other" },
];

export function BugReportDialog({ open, getToken, onClose, onSubmitted, onError }: Props) {
  const [category, setCategory] = useState<BugCategory>("ui");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);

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

  const trimmed = description.trim();
  const canSubmit = trimmed.length >= 3 && !submitting;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    try {
      await submitBugReport(getToken, {
        category,
        description: trimmed,
        page_path: typeof window !== "undefined" ? window.location.pathname : "/",
        user_agent: typeof navigator !== "undefined" ? navigator.userAgent : null,
      });
      trackEvent("bug-report-submit", { category });
      setDescription("");
      setCategory("ui");
      onSubmitted();
      onClose();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not send bug report");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="dialog-backdrop dialog-backdrop-top"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bug-dialog-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <form className="feedback-dialog bug-dialog" onSubmit={handleSubmit}>
        <div className="feedback-dialog-head">
          <div>
            <span className="feedback-eyebrow">Quiet Feedback</span>
            <h2 id="bug-dialog-title">Report a bug</h2>
          </div>
          <button
            type="button"
            className="icon-btn close-btn"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close bug report dialog"
          >
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <path d="M5 5l10 10M15 5 5 15" />
            </svg>
          </button>
        </div>

        <div className="feedback-field">
          <span className="feedback-label">Where did it happen?</span>
          <div className="category-pill-row" role="radiogroup" aria-label="Bug category">
            {CATEGORIES.map((cat) => {
              const active = category === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={`preset-pill ${active ? "active" : ""}`}
                  onClick={() => setCategory(cat.id)}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>
        </div>

        <label className="feedback-field">
          <span className="feedback-label">What went wrong?</span>
          <textarea
            className="dialog-textarea"
            rows={4}
            maxLength={1500}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe what happened and what you expected…"
            required
          />
          <span className="feedback-hint">
            Page path &amp; browser details are attached automatically to help us reproduce it.
          </span>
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
            {submitting ? "Sending…" : "Send Report"}
          </button>
        </div>
      </form>
    </div>
  );
}

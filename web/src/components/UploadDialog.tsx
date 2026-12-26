import { useEffect, useRef, useState } from "react";

interface Props {
  open: boolean;
  onClose: () => void;
  onFilesSelected: (files: FileList | File[]) => void;
}

export function UploadDialog({ open, onClose, onFilesSelected }: Props) {
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);

  useEffect(() => {
    if (!open) {
      setDragOver(false);
      dragDepthRef.current = 0;
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey, true);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onClose]);

  if (!open) return null;

  const commitFiles = (files: FileList | File[]) => {
    if (!files || files.length === 0) return;
    onClose();
    onFilesSelected(files);
  };

  return (
    <div
      className="dialog-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Upload sky photographs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="upload-dialog">
        <button
          type="button"
          className="icon-btn upload-dialog-close"
          onClick={onClose}
          title="Close (Esc)"
          aria-label="Close upload dialog"
        >
          <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
            <path d="M5 5l10 10M15 5 5 15" />
          </svg>
        </button>

        <span className="auth-badge">✦ Archive New Skies</span>
        <h2>Upload Sky Photographs</h2>
        <p className="upload-dialog-desc">
          Add one or more sky photos to your journal. Each image appears immediately while we detect
          every cloud formation, sample its sunset palette, and drape it in bespoke soft patterns.
        </p>

        <div className="upload-steps-strip" aria-hidden="true">
          <div className="upload-step">
            <span className="upload-step-dot">1</span>
            <span>Instant preview</span>
          </div>
          <span className="upload-step-line" />
          <div className="upload-step">
            <span className="upload-step-dot">2</span>
            <span>Cloud detection</span>
          </div>
          <span className="upload-step-line" />
          <div className="upload-step">
            <span className="upload-step-dot">3</span>
            <span>Pattern masks</span>
          </div>
        </div>

        <div
          className={`upload-dropzone ${dragOver ? "is-drag-over" : ""}`}
          data-testid="upload-dropzone"
          onDragEnter={(e) => {
            e.preventDefault();
            e.stopPropagation();
            dragDepthRef.current++;
            setDragOver(true);
          }}
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            e.stopPropagation();
            dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
            if (dragDepthRef.current === 0) setDragOver(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            dragDepthRef.current = 0;
            setDragOver(false);
            if (e.dataTransfer?.files?.length) {
              commitFiles(e.dataTransfer.files);
            }
          }}
        >
          <div className="drag-icon upload-zone-icon" aria-hidden="true">
            <svg viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M20 44h25a10 10 0 0 0 2-19.8A13 13 0 0 0 22 20a11 11 0 0 0-2 24Z" />
              <path d="M32 36V23m0 0-5 5m5-5 5 5" />
              <circle cx="48" cy="14" r="2.2" fill="currentColor" stroke="none" />
              <circle cx="15" cy="17" r="1.4" fill="currentColor" stroke="none" />
            </svg>
          </div>
          <h3>{dragOver ? "Release to upload your skies" : "Drag & drop your sky photos here"}</h3>
          <p className="upload-zone-hint">JPG, PNG, WebP, or TIFF &middot; multiple files supported</p>
          <button
            type="button"
            className="btn-gold"
            onClick={() => inputRef.current?.click()}
          >
            Browse Files
          </button>
          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            multiple
            hidden
            aria-label="Choose sky image files"
            onChange={(e) => {
              if (e.target.files?.length) {
                commitFiles(e.target.files);
              }
              e.target.value = "";
            }}
          />
        </div>
      </div>
    </div>
  );
}

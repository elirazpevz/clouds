import { useEffect, useRef, useState } from "react";
import { SignInButton, UserButton } from "@clerk/clerk-react";
import type { SkyState } from "../lib/types";

interface Props {
  totalSkies: number;
  skyState: SkyState | null;
  onSelectHour: (hour: number | null) => void;
  onUploadClick: () => void;
  uploading: boolean;
  clerkEnabled: boolean;
  signedIn: boolean;
}

const PRESETS: { label: string; value: number | "live" }[] = [
  { label: "Live", value: "live" },
  { label: "Sunrise", value: 6.5 },
  { label: "Midday", value: 12.5 },
  { label: "Sunset", value: 17.9 },
  { label: "Night", value: 23.0 },
];

export function Header({
  totalSkies,
  skyState,
  onSelectHour,
  onUploadClick,
  uploading,
  clerkEnabled,
  signedIn,
}: Props) {
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [activePreset, setActivePreset] = useState<string>("live");
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setPopoverOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPopoverOpen(false);
    };
    document.addEventListener("click", close);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("click", close);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <header className="site-header">
      <div className="brand">
        <div className="brand-mark" aria-hidden="true">
          <svg viewBox="0 0 48 48" fill="none">
            <circle cx="24" cy="21" r="10.5" fill="url(#sunGrad)" />
            <path
              d="M14.5 34h19.8c4.2 0 7.7-3.2 7.7-7.2 0-3.6-2.7-6.6-6.2-7.1a9.8 9.8 0 0 0-18.8-1.4A7.6 7.6 0 0 0 14.5 34Z"
              fill="#FFF9F4"
              stroke="url(#goldStroke)"
              strokeWidth="1.6"
            />
            <path d="M24 5v3.2M11 10l2.2 2.2M37 10l-2.2 2.2" stroke="url(#goldStroke)" strokeWidth="1.5" strokeLinecap="round" />
            <defs>
              <linearGradient id="sunGrad" x1="14" y1="11" x2="34" y2="31" gradientUnits="userSpaceOnUse">
                <stop stopColor="#FCE4B8" />
                <stop offset="0.55" stopColor="#F5BFA7" />
                <stop offset="1" stopColor="#E7A8C1" />
              </linearGradient>
              <linearGradient id="goldStroke" x1="8" y1="6" x2="42" y2="36" gradientUnits="userSpaceOnUse">
                <stop stopColor="#DFC07A" />
                <stop offset="0.5" stopColor="#C89F52" />
                <stop offset="1" stopColor="#A67C37" />
              </linearGradient>
            </defs>
          </svg>
        </div>
        <div className="brand-text">
          <h1>Aurelia Skies</h1>
          <p className="tagline">A curated sanctuary for clouds, color &amp; quiet horizons</p>
        </div>
      </div>

      <div className="header-actions">
        <div className="sky-time-wrap" ref={wrapRef}>
          <button
            className="stat-pill sky-time-btn"
            type="button"
            onClick={() => setPopoverOpen((v) => !v)}
            title="Live sky clock — click to preview any hour"
          >
            <span className="sky-phase-icon">{skyState?.icon ?? "✦"}</span>
            <span>{skyState ? `${skyState.label} · ${skyState.formattedTime}` : "Live Sky"}</span>
          </button>

          {popoverOpen && (
            <div className="sky-time-popover" role="dialog" aria-label="Preview time of day">
              <div className="popover-head">
                <span>Sky Atmosphere</span>
                <span className="clock-readout">
                  {skyState?.isLive ? `Live · ${skyState.formattedTime}` : skyState?.formattedTime}
                </span>
              </div>
              <div className="phase-presets">
                {PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    className={`preset-pill ${activePreset === p.label.toLowerCase() ? "active" : ""}`}
                    onClick={() => {
                      setActivePreset(p.label.toLowerCase());
                      onSelectHour(p.value === "live" ? null : p.value);
                    }}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <div className="scrubber-wrap">
                <input
                  type="range"
                  min={0}
                  max={23.9}
                  step={0.1}
                  value={skyState ? Number(skyState.hour.toFixed(1)) : 17.9}
                  onChange={(e) => {
                    setActivePreset("custom");
                    onSelectHour(Number(e.target.value));
                  }}
                />
                <div className="scrubber-ticks">
                  <span>00:00</span><span>06:30</span><span>12:30</span><span>18:00</span><span>24:00</span>
                </div>
              </div>
              <p className="popover-note">
                Extended 3-hour Sunrise (05:00–08:00) &amp; Sunset (16:30–19:30) windows in pink &amp; gold.
              </p>
            </div>
          )}
        </div>

        {signedIn && (
          <>
            <div className="stat-pill" title="Total sky photographs archived">
              <span className="gold-dot" />
              <span>{totalSkies} {totalSkies === 1 ? "sky" : "skies"}</span>
            </div>
            <button className="btn-gold" type="button" onClick={onUploadClick} disabled={uploading}>
              <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M10 13V4m0 0-3.5 3.5M10 4l3.5 3.5" />
                <path d="M3.5 13.5v1.2A2.3 2.3 0 0 0 5.8 17h8.4a2.3 2.3 0 0 0 2.3-2.3v-1.2" />
              </svg>
              <span>{uploading ? "Uploading…" : "Upload Skies"}</span>
            </button>
          </>
        )}

        {clerkEnabled && (
          <div className="clerk-user-wrap">
            {signedIn ? (
              <UserButton afterSignOutUrl="/" />
            ) : (
              <SignInButton mode="modal">
                <button className="btn-gold" type="button">Sign In</button>
              </SignInButton>
            )}
          </div>
        )}
      </div>
    </header>
  );
}

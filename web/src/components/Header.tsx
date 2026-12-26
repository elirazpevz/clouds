import { useEffect, useRef, useState } from "react";
import { SignInButton, UserButton } from "@clerk/react";
import { Link, useNavigate } from "@tanstack/react-router";
import { trackEvent } from "../lib/analytics";
import type { SkyState } from "../lib/types";

interface Props {
  skyState: SkyState | null;
  onSelectHour: (hour: number | null) => void;
  clerkEnabled: boolean;
  authLoaded?: boolean;
  signedIn: boolean;
  isAdmin?: boolean;
  onOpenBugReport?: () => void;
  showNav?: boolean;
}

function BugIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" width="15" height="15">
      <ellipse cx="8" cy="9" rx="3.2" ry="4" />
      <path d="M6.2 5.4a1.8 1.8 0 1 1 3.6 0M3 7.5h1.8M11.2 7.5H13M2.8 11l2-1M13.2 11l-2-1M4 4.2l1.2 1.2M12 4.2l-1.2 1.2" />
    </svg>
  );
}

function AdminShieldIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" width="15" height="15">
      <path d="M8 1.8l5 2v4c0 3.2-2.1 5.5-5 6.4-2.9-.9-5-3.2-5-6.4v-4l5-2z" />
      <path d="M6 8l1.4 1.4L10.3 6.5" />
    </svg>
  );
}

const PRESETS: { label: string; value: number | "live" }[] = [
  { label: "Live", value: "live" },
  { label: "Sunrise", value: 6.5 },
  { label: "Midday", value: 12.5 },
  { label: "Sunset", value: 17.9 },
  { label: "Night", value: 23.0 },
];

export function Header({
  skyState,
  onSelectHour,
  clerkEnabled,
  authLoaded = true,
  signedIn,
  isAdmin = false,
  onOpenBugReport,
  showNav = true,
}: Props) {
  const navigate = useNavigate();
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
        {showNav && !authLoaded && (
          <span className="section-switch-skeleton" aria-hidden="true" />
        )}

        {showNav && authLoaded && signedIn && (
          <nav className="section-switch" aria-label="Primary navigation">
            <Link
              to="/"
              activeOptions={{ exact: true }}
              className="section-switch-btn"
              activeProps={{ className: "section-switch-btn active", "aria-current": "page" }}
            >
              Sky Journal
            </Link>
            <Link
              to="/observatory"
              className="section-switch-btn"
              activeProps={{ className: "section-switch-btn active", "aria-current": "page" }}
            >
              <span aria-hidden="true">✦</span> Observatory
            </Link>
          </nav>
        )}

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
                      const mode = p.label.toLowerCase();
                      setActivePreset(mode);
                      onSelectHour(p.value === "live" ? null : p.value);
                      trackEvent("atmosphere-preview", { mode });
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

        {clerkEnabled && (
          <div className="clerk-user-wrap">
            {!authLoaded ? (
              <span className="clerk-avatar-skeleton" aria-label="Loading account" />
            ) : signedIn ? (
              <UserButton>
                <UserButton.MenuItems>
                  {isAdmin && (
                    <UserButton.Action
                      label="Admin Console"
                      labelIcon={<AdminShieldIcon />}
                      onClick={() => navigate({ to: "/admin" })}
                    />
                  )}
                  {onOpenBugReport && (
                    <UserButton.Action
                      label="Report a bug"
                      labelIcon={<BugIcon />}
                      onClick={onOpenBugReport}
                    />
                  )}
                </UserButton.MenuItems>
              </UserButton>
            ) : (
              <SignInButton mode="modal">
                <button className="btn-gold" type="button">Sign In</button>
              </SignInButton>
            )}
          </div>
        )}

        {!clerkEnabled && authLoaded && signedIn && (onOpenBugReport || isAdmin) && (
          <div className="header-discreet-actions">
            {isAdmin && (
              <Link
                to="/admin"
                className="icon-btn header-discreet-btn"
                title="Admin Console"
                aria-label="Admin Console"
              >
                <AdminShieldIcon />
              </Link>
            )}
            {onOpenBugReport && (
              <button
                type="button"
                className="icon-btn header-discreet-btn"
                title="Report a bug"
                aria-label="Report a bug"
                onClick={onOpenBugReport}
              >
                <BugIcon />
              </button>
            )}
          </div>
        )}
      </div>
    </header>
  );
}

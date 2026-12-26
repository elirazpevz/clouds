import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  fetchAdminBugs,
  fetchAdminFlags,
  fetchAdminOverview,
  fetchAdminPhotos,
  fetchCatalog,
  updateAdminBugStatus,
  updateAdminFlagStatus,
} from "../lib/api";
import { useAppContext } from "../lib/appContext";
import type {
  AdminOverview,
  AdminPhotoFlagRow,
  AdminPhotoItem,
  BugCategory,
  BugReportItem,
  CatalogResponse,
  FeedbackStatus,
} from "../lib/types";
import { AdminMaskInspectorModal } from "./AdminMaskInspectorModal";

type AdminTab = "overview" | "photos" | "flags" | "bugs";
type PhotoFilter = "low_confidence" | "all" | "flagged";
type PhotoSort = "confidence_asc" | "newest" | "flagged";
type StatusFilter = "open" | "resolved" | "all";

const CATEGORY_LABELS: Record<BugCategory, string> = {
  ui: "Visual / UI",
  upload_mask: "Upload / Mask",
  observatory: "Observatory",
  other: "Other",
};

function shortUserId(userId: string): string {
  if (userId.length <= 12) return userId;
  return `${userId.slice(0, 6)}…${userId.slice(-4)}`;
}

function confidenceTier(conf: number): "low" | "mid" | "high" {
  if (conf < 0.55) return "low";
  if (conf < 0.7) return "mid";
  return "high";
}

function formatShortDate(dateStr: string): string {
  const parts = dateStr.split("-").map(Number);
  if (parts.length !== 3) return dateStr;
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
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

function summarizeUserAgent(ua: string | null): string {
  if (!ua) return "Unknown browser";
  const cleaned = ua.replace(/\s+/g, " ").trim();
  return cleaned.length > 72 ? `${cleaned.slice(0, 72)}…` : cleaned;
}

export function AdminView() {
  const { isAdmin, adminChecked, getToken, pushToast } = useAppContext();

  const [tab, setTab] = useState<AdminTab>("overview");
  const [range, setRange] = useState<7 | 30>(7);
  const [chartMetric, setChartMetric] = useState<"images" | "users">("images");

  const [catalog, setCatalog] = useState<CatalogResponse>({
    clouds: [],
    color_moods: [],
    excluded_mask_ids: [0, 12],
  });
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [photos, setPhotos] = useState<AdminPhotoItem[]>([]);
  const [flags, setFlags] = useState<AdminPhotoFlagRow[]>([]);
  const [bugs, setBugs] = useState<BugReportItem[]>([]);

  const [photoFilter, setPhotoFilter] = useState<PhotoFilter>("low_confidence");
  const [photoSort, setPhotoSort] = useState<PhotoSort>("confidence_asc");
  const [flagStatusFilter, setFlagStatusFilter] = useState<StatusFilter>("open");
  const [bugStatusFilter, setBugStatusFilter] = useState<StatusFilter>("open");

  const [loading, setLoading] = useState(false);
  const [inspectedPhoto, setInspectedPhoto] = useState<AdminPhotoItem | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const cloudById = useMemo(
    () => new Map(catalog.clouds.map((c) => [c.id, c])),
    [catalog.clouds]
  );

  useEffect(() => {
    fetchCatalog().then(setCatalog).catch(() => undefined);
  }, []);

  const loadAll = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    try {
      const [ov, ph, fl, bg] = await Promise.all([
        fetchAdminOverview(getToken),
        fetchAdminPhotos(getToken, { filter: photoFilter, sort: photoSort }),
        fetchAdminFlags(getToken, flagStatusFilter === "all" ? undefined : flagStatusFilter),
        fetchAdminBugs(getToken, bugStatusFilter === "all" ? undefined : bugStatusFilter),
      ]);
      setOverview(ov);
      setPhotos(ph.photos);
      setFlags(fl.flags);
      setBugs(bg.bugs);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : "Could not load admin data", true);
    } finally {
      setLoading(false);
    }
  }, [isAdmin, getToken, photoFilter, photoSort, flagStatusFilter, bugStatusFilter, pushToast]);

  useEffect(() => {
    if (adminChecked && isAdmin) {
      loadAll();
    }
  }, [adminChecked, isAdmin, loadAll]);

  const handleToggleFlagStatus = async (flagId: string, nextStatus: FeedbackStatus) => {
    setUpdatingId(flagId);
    try {
      await updateAdminFlagStatus(getToken, flagId, nextStatus);
      pushToast(nextStatus === "resolved" ? "Flag marked resolved." : "Flag reopened.");
      const [ov, ph, fl] = await Promise.all([
        fetchAdminOverview(getToken),
        fetchAdminPhotos(getToken, { filter: photoFilter, sort: photoSort }),
        fetchAdminFlags(getToken, flagStatusFilter === "all" ? undefined : flagStatusFilter),
      ]);
      setOverview(ov);
      setPhotos(ph.photos);
      setFlags(fl.flags);
      setInspectedPhoto((curr) => {
        if (!curr) return null;
        const fresh = ph.photos.find((p) => p.id === curr.id);
        if (fresh) return fresh;
        return {
          ...curr,
          flags: curr.flags.map((f) =>
            f.id === flagId ? { ...f, status: nextStatus } : f
          ),
          open_flag_count: curr.flags.filter((f) =>
            f.id === flagId ? nextStatus === "open" : f.status === "open"
          ).length,
        };
      });
    } catch (err) {
      pushToast(err instanceof Error ? err.message : "Could not update flag", true);
    } finally {
      setUpdatingId(null);
    }
  };

  const handleInspectFromFlag = async (photoId: string) => {
    const existing = photos.find((p) => p.id === photoId);
    if (existing) {
      setInspectedPhoto(existing);
      return;
    }
    try {
      const allRes = await fetchAdminPhotos(getToken, { filter: "all", sort: "newest" });
      const found = allRes.photos.find((p) => p.id === photoId);
      if (found) {
        setInspectedPhoto(found);
      } else {
        pushToast("That photo is no longer in storage.", true);
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : "Could not open photo inspector", true);
    }
  };

  const handleToggleBugStatus = async (bugId: string, nextStatus: FeedbackStatus) => {
    setUpdatingId(bugId);
    try {
      await updateAdminBugStatus(getToken, bugId, nextStatus);
      pushToast(nextStatus === "resolved" ? "Bug report resolved." : "Bug report reopened.");
      const [ov, bg] = await Promise.all([
        fetchAdminOverview(getToken),
        fetchAdminBugs(getToken, bugStatusFilter === "all" ? undefined : bugStatusFilter),
      ]);
      setOverview(ov);
      setBugs(bg.bugs);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : "Could not update bug report", true);
    } finally {
      setUpdatingId(null);
    }
  };

  if (!adminChecked) {
    return (
      <main className="admin-shell" aria-busy="true">
        <div className="auth-loading-card" role="status">
          <span className="auth-loader-ring" aria-hidden="true" />
          <p className="auth-loading-title">Checking admin access…</p>
        </div>
      </main>
    );
  }

  if (!isAdmin) {
    return (
      <main className="admin-shell">
        <div className="auth-card admin-denied-card">
          <span className="auth-badge">Admin Only</span>
          <h2>Sanctuary Admin is restricted</h2>
          <p>
            This console is reserved for site administrators. To grant access, add your email to{" "}
            <code>ADMIN_EMAILS</code> (or your Clerk user ID to <code>ADMIN_USER_IDS</code>), or set{" "}
            <code>publicMetadata.role = &quot;admin&quot;</code> in the Clerk Dashboard.
          </p>
          <Link to="/" className="btn-gold">
            Return to Sky Journal
          </Link>
        </div>
      </main>
    );
  }

  const series = overview ? overview.daily_series.slice(range === 7 ? -7 : -30) : [];
  const maxBar = Math.max(
    1,
    ...series.map((pt) => (chartMetric === "images" ? pt.images : pt.users))
  );

  return (
    <main className="admin-shell">
      <section className="admin-header">
        <div>
          <span className="feedback-eyebrow">✦ Observatory Control Room</span>
          <h2>Sanctuary Admin</h2>
          <p className="admin-subtitle">
            Track community growth, audit low-confidence cloud masks, and triage user feedback.
          </p>
        </div>
        <button
          type="button"
          className="btn-soft-pill"
          onClick={loadAll}
          disabled={loading}
        >
          {loading ? "Refreshing…" : "Refresh Data"}
        </button>
      </section>

      <nav className="admin-tabs" role="tablist" aria-label="Admin sections">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "overview"}
          className={`view-tab ${tab === "overview" ? "active" : ""}`}
          onClick={() => setTab("overview")}
        >
          Overview
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "photos"}
          className={`view-tab ${tab === "photos" ? "active" : ""}`}
          onClick={() => setTab("photos")}
        >
          Masks &amp; Predictions
          {overview && overview.low_confidence_images > 0 && (
            <span className="admin-tab-badge">{overview.low_confidence_images}</span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "flags"}
          className={`view-tab ${tab === "flags" ? "active" : ""}`}
          onClick={() => setTab("flags")}
        >
          Flagged Mistakes
          {overview && overview.open_flags > 0 && (
            <span className="admin-tab-badge">{overview.open_flags}</span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "bugs"}
          className={`view-tab ${tab === "bugs" ? "active" : ""}`}
          onClick={() => setTab("bugs")}
        >
          Bug Reports
          {overview && overview.open_bugs > 0 && (
            <span className="admin-tab-badge">{overview.open_bugs}</span>
          )}
        </button>
      </nav>

      {tab === "overview" && (
        <section className="admin-section">
          <div className="admin-kpi-grid">
            <article className="admin-kpi-card">
              <span className="admin-kpi-label">Total Users</span>
              <strong className="admin-kpi-value">{overview ? overview.total_users : "—"}</strong>
              {overview && (
                <div className="admin-kpi-deltas">
                  <span>+{overview.users_last_7d} (7d)</span>
                  <span>+{overview.users_last_30d} (30d)</span>
                </div>
              )}
              {overview && (
                <small className="admin-kpi-foot">
                  Active: {overview.active_users_7d} (7d) · {overview.active_users_30d} (30d)
                </small>
              )}
            </article>

            <article className="admin-kpi-card">
              <span className="admin-kpi-label">Total Skies</span>
              <strong className="admin-kpi-value">{overview ? overview.total_images : "—"}</strong>
              {overview && (
                <div className="admin-kpi-deltas">
                  <span>+{overview.images_last_7d} (7d)</span>
                  <span>+{overview.images_last_30d} (30d)</span>
                </div>
              )}
              <small className="admin-kpi-foot">Uploaded across all users</small>
            </article>

            <article className="admin-kpi-card">
              <span className="admin-kpi-label">Avg Model Confidence</span>
              <strong className="admin-kpi-value">
                {overview && overview.avg_confidence !== null
                  ? `${Math.round(overview.avg_confidence * 100)}%`
                  : "—"}
              </strong>
              {overview && (
                <div className="admin-kpi-deltas">
                  <button
                    type="button"
                    className="admin-link-pill"
                    onClick={() => {
                      setPhotoFilter("low_confidence");
                      setTab("photos");
                    }}
                  >
                    {overview.low_confidence_images} below 70%
                  </button>
                </div>
              )}
              <small className="admin-kpi-foot">Across detected cloud formations</small>
            </article>

            <article className="admin-kpi-card">
              <span className="admin-kpi-label">Open Feedback</span>
              <strong className="admin-kpi-value">
                {overview ? overview.open_flags + overview.open_bugs : "—"}
              </strong>
              {overview && (
                <div className="admin-kpi-deltas">
                  <span>{overview.open_flags} flags</span>
                  <span>{overview.open_bugs} bugs</span>
                </div>
              )}
              {overview && (
                <small className="admin-kpi-foot">
                  +{overview.flags_last_7d} flags · +{overview.bugs_last_7d} bugs (7d)
                </small>
              )}
            </article>
          </div>

          <div className="admin-chart-card">
            <div className="admin-chart-head">
              <div>
                <h3>Daily Activity</h3>
                <p className="admin-muted">
                  {chartMetric === "images" ? "Sky uploads" : "New users"} over the last {range} days
                </p>
              </div>
              <div className="admin-chart-controls">
                <div className="admin-pill-group">
                  <button
                    type="button"
                    className={`preset-pill ${chartMetric === "images" ? "active" : ""}`}
                    onClick={() => setChartMetric("images")}
                  >
                    Uploads
                  </button>
                  <button
                    type="button"
                    className={`preset-pill ${chartMetric === "users" ? "active" : ""}`}
                    onClick={() => setChartMetric("users")}
                  >
                    Users
                  </button>
                </div>
                <div className="admin-pill-group">
                  <button
                    type="button"
                    className={`preset-pill ${range === 7 ? "active" : ""}`}
                    onClick={() => setRange(7)}
                  >
                    7 Days
                  </button>
                  <button
                    type="button"
                    className={`preset-pill ${range === 30 ? "active" : ""}`}
                    onClick={() => setRange(30)}
                  >
                    30 Days
                  </button>
                </div>
              </div>
            </div>

            <div className={`admin-bar-chart range-${range}`} role="img" aria-label={`Daily ${chartMetric} bar chart for last ${range} days`}>
              {series.map((pt, idx) => {
                const value = chartMetric === "images" ? pt.images : pt.users;
                const heightPct = value > 0 ? Math.max(8, (value / maxBar) * 100) : 2;
                const showLabel =
                  range === 7 || idx === 0 || idx === series.length - 1 || idx % 6 === 0;
                return (
                  <div
                    key={pt.date}
                    className="admin-bar-col"
                    title={`${formatShortDate(pt.date)}: ${value}`}
                  >
                    <span className="admin-bar-val">{value > 0 ? value : ""}</span>
                    <div className="admin-bar-track">
                      <div
                        className={`admin-bar-fill ${value === 0 ? "empty" : ""}`}
                        style={{ height: `${heightPct}%` }}
                      />
                    </div>
                    <span className="admin-bar-date">
                      {showLabel ? formatShortDate(pt.date) : ""}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="admin-panel-card">
            <h3>Cloud Recognition Breakdown</h3>
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Cloud Type</th>
                    <th>Detections</th>
                    <th>Avg Confidence</th>
                    <th>Low (&lt; 70%)</th>
                  </tr>
                </thead>
                <tbody>
                  {(overview?.cloud_stats ?? []).map((row) => (
                    <tr key={row.taxonomy_id}>
                      <td>{row.name}</td>
                      <td>{row.count}</td>
                      <td>
                        {row.avg_confidence !== null ? (
                          <span className={`confidence-pill conf-${confidenceTier(row.avg_confidence)}`}>
                            {Math.round(row.avg_confidence * 100)}%
                          </span>
                        ) : (
                          <span className="admin-muted">—</span>
                        )}
                      </td>
                      <td>{row.low_confidence_count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {tab === "photos" && (
        <section className="admin-section">
          <div className="admin-toolbar">
            <div className="admin-pill-group">
              <button
                type="button"
                className={`preset-pill ${photoFilter === "low_confidence" ? "active" : ""}`}
                onClick={() => setPhotoFilter("low_confidence")}
              >
                Low Confidence (&lt; 70%)
              </button>
              <button
                type="button"
                className={`preset-pill ${photoFilter === "all" ? "active" : ""}`}
                onClick={() => setPhotoFilter("all")}
              >
                All Skies
              </button>
              <button
                type="button"
                className={`preset-pill ${photoFilter === "flagged" ? "active" : ""}`}
                onClick={() => setPhotoFilter("flagged")}
              >
                Flagged Only
              </button>
            </div>

            <select
              className="dialog-select admin-sort-select"
              value={photoSort}
              onChange={(e) => setPhotoSort(e.target.value as PhotoSort)}
              aria-label="Sort user skies"
            >
              <option value="confidence_asc">Lowest Confidence First</option>
              <option value="newest">Newest First</option>
              <option value="flagged">Flagged First</option>
            </select>
          </div>

          {photos.length === 0 ? (
            <div className="admin-empty-card">
              <p>
                {photoFilter === "low_confidence"
                  ? "No skies are currently below 70% confidence."
                  : photoFilter === "flagged"
                    ? "No skies have been flagged as mistakes yet."
                    : "No user skies uploaded yet."}
              </p>
              {photoFilter !== "all" && (
                <button
                  type="button"
                  className="btn-soft-pill"
                  onClick={() => setPhotoFilter("all")}
                >
                  Show All Skies
                </button>
              )}
            </div>
          ) : (
            <div className="admin-photo-grid">
              {photos.map((photo) => {
                const cloudSummary =
                  photo.clouds.length > 0
                    ? photo.clouds.map((c) => c.name).join(", ")
                    : photo.engine_mode === "pending"
                      ? "Analyzing…"
                      : "Clear Sky";
                return (
                  <button
                    key={photo.id}
                    type="button"
                    className="admin-photo-card"
                    onClick={() => setInspectedPhoto(photo)}
                  >
                    <div className="admin-photo-thumb-wrap">
                      <img src={photo.thumb_url} alt={photo.title} loading="lazy" />
                      <div className="admin-photo-badges">
                        {photo.min_confidence !== null ? (
                          <span className={`confidence-pill conf-${confidenceTier(photo.min_confidence)}`}>
                            {Math.round(photo.min_confidence * 100)}%
                          </span>
                        ) : (
                          <span className="confidence-pill conf-neutral">Clear</span>
                        )}
                        {photo.open_flag_count > 0 && (
                          <span className="status-badge status-open">⚑ {photo.open_flag_count}</span>
                        )}
                      </div>
                    </div>
                    <div className="admin-photo-body">
                      <strong>{photo.title}</strong>
                      <span className="admin-photo-clouds">{cloudSummary}</span>
                      <span className="admin-muted">
                        {shortUserId(photo.user_id)} · {formatDateTime(photo.uploaded_at)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}

      {tab === "flags" && (
        <section className="admin-section">
          <div className="admin-toolbar">
            <div className="admin-pill-group">
              {(["open", "resolved", "all"] as StatusFilter[]).map((st) => (
                <button
                  key={st}
                  type="button"
                  className={`preset-pill ${flagStatusFilter === st ? "active" : ""}`}
                  onClick={() => setFlagStatusFilter(st)}
                >
                  {st === "open" ? "Open" : st === "resolved" ? "Resolved" : "All"}
                </button>
              ))}
            </div>
          </div>

          {flags.length === 0 ? (
            <div className="admin-empty-card">
              <p>No {flagStatusFilter === "all" ? "" : flagStatusFilter} flagged mistakes.</p>
            </div>
          ) : (
            <div className="admin-feedback-list">
              {flags.map((f) => {
                const nextStatus: FeedbackStatus = f.status === "open" ? "resolved" : "open";
                return (
                  <article key={f.id} className="admin-feedback-card">
                    <div className="admin-flag-layout">
                      {f.photo_thumb_url && (
                        <img
                          src={f.photo_thumb_url}
                          alt={f.photo_title}
                          className="admin-feedback-thumb"
                        />
                      )}
                      <div className="admin-feedback-content">
                        <div className="admin-feedback-head">
                          <div>
                            <strong>{f.photo_title}</strong>
                            <span className="admin-muted">
                              {" "}· {shortUserId(f.user_id)} · {formatDateTime(f.created_at)}
                            </span>
                          </div>
                          <span className={`status-badge status-${f.status}`}>
                            {f.status === "open" ? "Open" : "Resolved"}
                          </span>
                        </div>
                        <div className="admin-flag-meta">
                          <span>
                            Detected:{" "}
                            {f.photo_clouds.length > 0
                              ? f.photo_clouds
                                  .map((c) => `${c.name} (${Math.round(c.confidence * 100)}%)`)
                                  .join(", ")
                              : "No clouds detected"}
                          </span>
                          {f.suggested_cloud && (
                            <span className="admin-flag-suggestion">
                              Suggested: <strong>{f.suggested_cloud}</strong>
                            </span>
                          )}
                        </div>
                        <p className="admin-flag-comment">{f.comment}</p>
                        <div className="admin-feedback-actions">
                          {f.photo_exists && (
                            <button
                              type="button"
                              className="btn-soft-pill admin-sm-btn"
                              onClick={() => handleInspectFromFlag(f.photo_id)}
                            >
                              Inspect Mask
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn-gold btn-gold-compact"
                            disabled={updatingId === f.id}
                            onClick={() => handleToggleFlagStatus(f.id, nextStatus)}
                          >
                            {updatingId === f.id
                              ? "Updating…"
                              : f.status === "open"
                                ? "Mark Resolved"
                                : "Reopen"}
                          </button>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {tab === "bugs" && (
        <section className="admin-section">
          <div className="admin-toolbar">
            <div className="admin-pill-group">
              {(["open", "resolved", "all"] as StatusFilter[]).map((st) => (
                <button
                  key={st}
                  type="button"
                  className={`preset-pill ${bugStatusFilter === st ? "active" : ""}`}
                  onClick={() => setBugStatusFilter(st)}
                >
                  {st === "open" ? "Open" : st === "resolved" ? "Resolved" : "All"}
                </button>
              ))}
            </div>
          </div>

          {bugs.length === 0 ? (
            <div className="admin-empty-card">
              <p>No {bugStatusFilter === "all" ? "" : bugStatusFilter} bug reports.</p>
            </div>
          ) : (
            <div className="admin-feedback-list">
              {bugs.map((b) => {
                const nextStatus: FeedbackStatus = b.status === "open" ? "resolved" : "open";
                return (
                  <article key={b.id} className="admin-feedback-card">
                    <div className="admin-feedback-content">
                      <div className="admin-feedback-head">
                        <div className="admin-bug-tags">
                          <span className="meta-chip">{CATEGORY_LABELS[b.category] ?? b.category}</span>
                          <span className="admin-muted">
                            {b.page_path} · {shortUserId(b.user_id)} · {formatDateTime(b.created_at)}
                          </span>
                        </div>
                        <span className={`status-badge status-${b.status}`}>
                          {b.status === "open" ? "Open" : "Resolved"}
                        </span>
                      </div>
                      <p className="admin-flag-comment">{b.description}</p>
                      <div className="admin-bug-foot">
                        <span className="admin-muted" title={b.user_agent ?? undefined}>
                          {summarizeUserAgent(b.user_agent)}
                        </span>
                        <button
                          type="button"
                          className="btn-gold btn-gold-compact"
                          disabled={updatingId === b.id}
                          onClick={() => handleToggleBugStatus(b.id, nextStatus)}
                        >
                          {updatingId === b.id
                            ? "Updating…"
                            : b.status === "open"
                              ? "Mark Resolved"
                              : "Reopen"}
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {inspectedPhoto && (
        <AdminMaskInspectorModal
          photo={inspectedPhoto}
          cloudById={cloudById}
          onClose={() => setInspectedPhoto(null)}
          onToggleFlagStatus={handleToggleFlagStatus}
        />
      )}
    </main>
  );
}

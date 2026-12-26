import type { CatalogResponse, SkyPhoto, ViewMode } from "../lib/types";
import { PatternSwatch } from "./PatternSwatch";

interface Props {
  photos: SkyPhoto[];
  catalog: CatalogResponse;
  viewMode: ViewMode;
  loading: boolean;
  hasFilters: boolean;
  onOpenPhoto: (id: string) => void;
  onResetFilters: () => void;
  onUploadClick: () => void;
}

function formatReadableDate(iso: string): string {
  const [y, m, d] = (iso || "").split("-").map(Number);
  if (!y || !m || !d) return iso || "Undated";
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function formatMonthHeading(key: string): string {
  if (key === "undated") return "Undated Skies";
  const [y, m] = key.split("-").map(Number);
  if (!y || !m) return key;
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function SkyCard({ photo, onOpen }: { photo: SkyPhoto; onOpen: (id: string) => void }) {
  return (
    <article
      className="sky-card"
      onClick={() => onOpen(photo.id)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen(photo.id);
        }
      }}
      tabIndex={0}
      role="button"
      aria-label={`Open ${photo.title}`}
    >
      <div className="sky-card-media">
        <img src={photo.thumb_url} alt={photo.title} loading="lazy" />
        <div className="card-veil" />
        <span className="card-floating-mood">
          <span className="mood-swatch" style={{ background: photo.color_mood_hex }} />
          {photo.color_mood_label}
        </span>
        <span className="card-floating-hint">✦ Inspect patterns</span>
      </div>
      <div className="sky-card-body">
        <div className="sky-card-top">
          <h3 className="sky-card-title">{photo.title}</h3>
          <span className="sky-card-date">{formatReadableDate(photo.captured_date)}</span>
        </div>
        <div className="sky-card-palette">
          {(photo.palette || []).map((hex, i) => (
            <span key={`${hex}-${i}`} style={{ background: hex }} title={hex} />
          ))}
        </div>
        <div className="sky-card-tags">
          {photo.clouds.length > 0 ? (
            photo.clouds.slice(0, 3).map((c) => (
              <span className="cloud-tag" key={c.taxonomy_id}>
                <PatternSwatch classId={c.taxonomy_id} size={24} />
                <span>{c.code} {c.name}</span>
              </span>
            ))
          ) : (
            <span className="cloud-tag"><span>Clear Sky</span></span>
          )}
        </div>
      </div>
    </article>
  );
}

export function GalleryView({
  photos,
  catalog,
  viewMode,
  loading,
  hasFilters,
  onOpenPhoto,
  onResetFilters,
  onUploadClick,
}: Props) {
  if (loading) {
    return (
      <div className="loading-shimmer">
        <div className="shimmer-card" />
        <div className="shimmer-card" />
        <div className="shimmer-card" />
        <div className="shimmer-card" />
      </div>
    );
  }

  if (photos.length === 0) {
    return (
      <div className="empty-state">
        <h2>{hasFilters ? "No skies match those filters" : "Your sky journal is waiting"}</h2>
        <p>
          {hasFilters
            ? "Try clearing a filter or exploring a different sunset mood."
            : "Upload your first sky photograph to reveal its clouds in soft sunset patterns."}
        </p>
        {hasFilters ? (
          <button className="btn-gold" type="button" onClick={onResetFilters}>Show all skies</button>
        ) : (
          <button className="btn-gold" type="button" onClick={onUploadClick}>Upload Skies</button>
        )}
      </div>
    );
  }

  if (viewMode === "gallery") {
    return (
      <div className="gallery-grid">
        {photos.map((p) => <SkyCard key={p.id} photo={p} onOpen={onOpenPhoto} />)}
      </div>
    );
  }

  if (viewMode === "date") {
    const groups = new Map<string, SkyPhoto[]>();
    for (const p of photos) {
      const key = p.captured_date.slice(0, 7) || "undated";
      const list = groups.get(key) ?? [];
      list.push(p);
      groups.set(key, list);
    }
    return (
      <>
        {Array.from(groups.keys())
          .sort((a, b) => b.localeCompare(a))
          .map((key) => {
            const list = groups.get(key)!;
            return (
              <section className="group-section" key={key}>
                <div className="group-header">
                  <h2><span className="gold-flourish">✦</span> {formatMonthHeading(key)}</h2>
                  <span className="group-line" />
                  <span className="group-badge">{list.length} {list.length === 1 ? "photo" : "photos"}</span>
                </div>
                <div className="gallery-grid">
                  {list.map((p) => <SkyCard key={p.id} photo={p} onOpen={onOpenPhoto} />)}
                </div>
              </section>
            );
          })}
      </>
    );
  }

  if (viewMode === "color") {
    const groups = new Map<string, SkyPhoto[]>();
    for (const p of photos) {
      const list = groups.get(p.color_mood) ?? [];
      list.push(p);
      groups.set(p.color_mood, list);
    }
    return (
      <>
        {catalog.color_moods
          .filter((m) => groups.has(m.key))
          .map((m) => {
            const list = groups.get(m.key)!;
            return (
              <section className="group-section" key={m.key}>
                <div className="group-header">
                  <h2>
                    <span className="group-swatch-lg" style={{ background: m.swatch_hex }} />
                    {m.label}
                  </h2>
                  <span className="group-sub">{m.subtitle}</span>
                  <span className="group-line" />
                  <span className="group-badge">{list.length}</span>
                </div>
                <div className="gallery-grid">
                  {list.map((p) => <SkyCard key={p.id} photo={p} onOpen={onOpenPhoto} />)}
                </div>
              </section>
            );
          })}
      </>
    );
  }

  // By Cloud Type
  const groups = new Map<number | "clear", SkyPhoto[]>();
  for (const p of photos) {
    if (p.clouds.length === 0) {
      const list = groups.get("clear") ?? [];
      list.push(p);
      groups.set("clear", list);
    } else {
      for (const c of p.clouds) {
        const list = groups.get(c.taxonomy_id) ?? [];
        list.push(p);
        groups.set(c.taxonomy_id, list);
      }
    }
  }
  return (
    <>
      {catalog.clouds
        .filter((c) => groups.has(c.id))
        .map((info) => {
          const list = groups.get(info.id)!;
          return (
            <section className="group-section" key={info.id}>
              <div className="group-header">
                <h2>
                  <PatternSwatch classId={info.id} className="group-pattern-swatch" size={44} />
                  {info.name}
                  <span className="code-badge">{info.code}</span>
                </h2>
                <span className="group-sub">{info.altitude_band} &middot; {info.latin}</span>
                <span className="group-line" />
                <span className="group-badge">{list.length}</span>
              </div>
              <div className="gallery-grid">
                {list.map((p) => <SkyCard key={p.id} photo={p} onOpen={onOpenPhoto} />)}
              </div>
            </section>
          );
        })}
      {groups.has("clear") && (
        <section className="group-section">
          <div className="group-header">
            <h2>Open Clear Skies</h2>
            <span className="group-line" />
            <span className="group-badge">{groups.get("clear")!.length}</span>
          </div>
          <div className="gallery-grid">
            {groups.get("clear")!.map((p) => <SkyCard key={p.id} photo={p} onOpen={onOpenPhoto} />)}
          </div>
        </section>
      )}
    </>
  );
}

/**
 * Aurelia Skies — Frontend Application
 */

(function () {
  "use strict";

  const state = {
    catalog: { clouds: [], color_moods: [] },
    cloudById: new Map(),
    cloudByCode: new Map(),
    moodByKey: new Map(),
    photos: [],
    totalInLibrary: 0,
    viewMode: "gallery", // gallery | date | color | cloud
    filters: { q: "", cloud: "", colorMood: "" },
    modal: {
      photo: null,
      maskData: null,
      patternsVisible: true,
      peeking: false,
      opacity: 0.72,
      spotlightId: null,
    },
  };

  // DOM refs
  const el = {
    libraryCountText: document.getElementById("libraryCountText"),
    skyTimeBtn: document.getElementById("skyTimeBtn"),
    skyPhaseIcon: document.getElementById("skyPhaseIcon"),
    skyTimeText: document.getElementById("skyTimeText"),
    skyTimePopover: document.getElementById("skyTimePopover"),
    skyClockReadout: document.getElementById("skyClockReadout"),
    skyHourSlider: document.getElementById("skyHourSlider"),
    uploadBtn: document.getElementById("uploadBtn"),
    fileInput: document.getElementById("fileInput"),
    dragOverlay: document.getElementById("dragOverlay"),
    searchInput: document.getElementById("searchInput"),
    cloudFilterSelect: document.getElementById("cloudFilterSelect"),
    moodFilterSelect: document.getElementById("moodFilterSelect"),
    clearFiltersBtn: document.getElementById("clearFiltersBtn"),
    moodRibbon: document.getElementById("moodRibbon"),
    galleryRoot: document.getElementById("galleryRoot"),
    toastStack: document.getElementById("toastStack"),

    photoModal: document.getElementById("photoModal"),
    modalTitleInput: document.getElementById("modalTitleInput"),
    modalDateInput: document.getElementById("modalDateInput"),
    modalMoodChip: document.getElementById("modalMoodChip"),
    modalCoverChip: document.getElementById("modalCoverChip"),
    modalPaletteStrip: document.getElementById("modalPaletteStrip"),
    reanalyzeBtn: document.getElementById("reanalyzeBtn"),
    deletePhotoBtn: document.getElementById("deletePhotoBtn"),
    closeModalBtn: document.getElementById("closeModalBtn"),

    modalImage: document.getElementById("modalImage"),
    patternCanvas: document.getElementById("patternCanvas"),
    hoverTooltip: document.getElementById("hoverTooltip"),
    togglePatternsBtn: document.getElementById("togglePatternsBtn"),
    peekOriginalBtn: document.getElementById("peekOriginalBtn"),
    opacitySlider: document.getElementById("opacitySlider"),
    opacityValue: document.getElementById("opacityValue"),
    modalLegendPills: document.getElementById("modalLegendPills"),
    cloudGuideCards: document.getElementById("cloudGuideCards"),
  };

  // Utilities
  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function showToast(message, type = "info", duration = 3600) {
    const t = document.createElement("div");
    t.className = `toast ${type === "error" ? "error" : ""}`;
    t.innerHTML = `<span class="gold-flourish">${type === "error" ? "!" : "✦"}</span><span>${escapeHtml(message)}</span>`;
    el.toastStack.appendChild(t);
    setTimeout(() => {
      t.style.opacity = "0";
      t.style.transform = "translateY(8px)";
      t.style.transition = "all 0.25s ease";
      setTimeout(() => t.remove(), 260);
    }, duration);
    return t;
  }

  function formatReadableDate(iso) {
    if (!iso) return "Undated";
    const [y, m, d] = iso.split("-").map(Number);
    if (!y || !m || !d) return iso;
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  }

  function formatMonthHeading(iso) {
    if (!iso) return "Undated Skies";
    const [y, m] = iso.split("-").map(Number);
    if (!y || !m) return iso;
    const dt = new Date(Date.UTC(y, m - 1, 1));
    return dt.toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" });
  }

  // API
  async function fetchCatalog() {
    const res = await fetch("/api/catalog");
    if (!res.ok) throw new Error("Failed to load cloud catalog");
    const data = await res.json();
    state.catalog = data;
    state.cloudById.clear();
    state.cloudByCode.clear();
    state.moodByKey.clear();

    data.clouds.forEach((c) => {
      state.cloudById.set(c.id, c);
      state.cloudByCode.set(c.code, c);
    });
    data.color_moods.forEach((m) => state.moodByKey.set(m.key, m));

    // Populate filter dropdowns
    el.cloudFilterSelect.innerHTML = `<option value="">All cloud types</option>` +
      data.clouds.map((c) => `<option value="${escapeHtml(c.code)}">${escapeHtml(c.code)} — ${escapeHtml(c.name)}</option>`).join("");
    el.moodFilterSelect.innerHTML = `<option value="">All sunset moods</option>` +
      data.color_moods.map((m) => `<option value="${escapeHtml(m.key)}">${escapeHtml(m.label)}</option>`).join("");
  }

  async function fetchPhotos() {
    const params = new URLSearchParams();
    if (state.filters.cloud) params.set("cloud", state.filters.cloud);
    if (state.filters.colorMood) params.set("color_mood", state.filters.colorMood);
    if (state.filters.q) params.set("q", state.filters.q);

    const url = "/api/photos" + (params.toString() ? `?${params}` : "");
    const res = await fetch(url);
    if (!res.ok) throw new Error("Failed to load sky gallery");
    const data = await res.json();
    state.photos = data.photos;
    state.totalInLibrary = data.total_in_library;

    el.libraryCountText.textContent = `${state.totalInLibrary} ${state.totalInLibrary === 1 ? "sky" : "skies"}`;
    const hasFilters = Boolean(state.filters.cloud || state.filters.colorMood || state.filters.q);
    el.clearFiltersBtn.classList.toggle("hidden", !hasFilters);

    renderMoodRibbon();
    renderGallery();
  }

  function renderMoodRibbon() {
    // Count moods across currently loaded set only when unfiltered? Better: fetch quick counts from all photos if unfiltered
    const counts = new Map();
    state.photos.forEach((p) => {
      counts.set(p.color_mood, (counts.get(p.color_mood) || 0) + 1);
    });

    el.moodRibbon.innerHTML = state.catalog.color_moods.map((m) => {
      const active = state.filters.colorMood === m.key;
      const cnt = counts.get(m.key) || 0;
      return `
        <button class="mood-pill ${active ? "active" : ""}" data-mood="${escapeHtml(m.key)}" type="button" title="${escapeHtml(m.subtitle)}">
          <span class="mood-swatch" style="background:${escapeHtml(m.swatch_hex)}"></span>
          <span>${escapeHtml(m.label)}</span>
          ${cnt > 0 && !state.filters.colorMood ? `<span class="mood-count">${cnt}</span>` : ""}
        </button>
      `;
    }).join("");

    el.moodRibbon.querySelectorAll(".mood-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.dataset.mood;
        state.filters.colorMood = state.filters.colorMood === key ? "" : key;
        el.moodFilterSelect.value = state.filters.colorMood;
        fetchPhotos();
      });
    });
  }

  function buildPhotoCardHtml(photo) {
    const paletteBars = (photo.palette || [])
      .map((hex) => `<span style="background:${escapeHtml(hex)}" title="${escapeHtml(hex)}"></span>`)
      .join("");

    const cloudTags = (photo.clouds || [])
      .slice(0, 3)
      .map((c) => `
        <span class="cloud-tag">
          <canvas class="swatch-mini" width="24" height="24" data-class-id="${c.taxonomy_id}"></canvas>
          <span>${escapeHtml(c.code)} ${escapeHtml(c.name)}</span>
        </span>
      `)
      .join("");

    return `
      <article class="sky-card" data-photo-id="${escapeHtml(photo.id)}" tabindex="0" role="button" aria-label="Open ${escapeHtml(photo.title)}">
        <div class="sky-card-media">
          <img src="${escapeHtml(photo.thumb_url)}" alt="${escapeHtml(photo.title)}" loading="lazy" />
          <div class="card-veil"></div>
          <span class="card-floating-mood">
            <span class="mood-swatch" style="background:${escapeHtml(photo.color_mood_hex)}"></span>
            ${escapeHtml(photo.color_mood_label)}
          </span>
          <span class="card-floating-hint">✦ Inspect patterns</span>
        </div>
        <div class="sky-card-body">
          <div class="sky-card-top">
            <h3 class="sky-card-title">${escapeHtml(photo.title)}</h3>
            <span class="sky-card-date">${escapeHtml(formatReadableDate(photo.captured_date))}</span>
          </div>
          <div class="sky-card-palette">${paletteBars}</div>
          <div class="sky-card-tags">
            ${cloudTags || `<span class="cloud-tag"><span>Clear Sky</span></span>`}
          </div>
        </div>
      </article>
    `;
  }

  function hydrateSwatchesAndCardEvents(container) {
    container.querySelectorAll("canvas[data-class-id]").forEach((cv) => {
      window.AureliaPatterns.drawPatternSwatch(cv, Number(cv.dataset.classId));
    });
    container.querySelectorAll(".sky-card").forEach((card) => {
      const open = () => openPhotoModal(card.dataset.photoId);
      card.addEventListener("click", open);
      card.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          open();
        }
      });
    });
  }

  function renderGallery() {
    if (state.photos.length === 0) {
      const filtered = Boolean(state.filters.cloud || state.filters.colorMood || state.filters.q);
      el.galleryRoot.innerHTML = `
        <div class="empty-state">
          <h2>${filtered ? "No skies match those filters" : "Your sky journal is waiting"}</h2>
          <p>${filtered
            ? "Try clearing a filter or exploring a different sunset mood."
            : "Upload your first sky photograph to reveal its clouds in bespoke sunset patterns."
          }</p>
          ${filtered
            ? `<button class="btn-gold" id="emptyResetBtn" type="button">Show all skies</button>`
            : `<button class="btn-gold" id="emptyUploadBtn" type="button">Upload Skies</button>`
          }
        </div>
      `;
      const rbtn = document.getElementById("emptyResetBtn");
      if (rbtn) rbtn.addEventListener("click", resetFilters);
      const ubtn = document.getElementById("emptyUploadBtn");
      if (ubtn) ubtn.addEventListener("click", () => el.fileInput.click());
      return;
    }

    if (state.viewMode === "gallery") {
      el.galleryRoot.innerHTML = `<div class="gallery-grid">${state.photos.map(buildPhotoCardHtml).join("")}</div>`;
      hydrateSwatchesAndCardEvents(el.galleryRoot);
      return;
    }

    if (state.viewMode === "date") {
      const groups = new Map();
      state.photos.forEach((p) => {
        const key = (p.captured_date || "").slice(0, 7) || "undated";
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(p);
      });
      const keys = Array.from(groups.keys()).sort((a, b) => b.localeCompare(a));
      el.galleryRoot.innerHTML = keys.map((key) => {
        const list = groups.get(key);
        const heading = key === "undated" ? "Undated Skies" : formatMonthHeading(`${key}-01`);
        return `
          <section class="group-section">
            <div class="group-header">
              <h2><span class="gold-flourish">✦</span> ${escapeHtml(heading)}</h2>
              <span class="group-line"></span>
              <span class="group-badge">${list.length} ${list.length === 1 ? "photo" : "photos"}</span>
            </div>
            <div class="gallery-grid">${list.map(buildPhotoCardHtml).join("")}</div>
          </section>
        `;
      }).join("");
      hydrateSwatchesAndCardEvents(el.galleryRoot);
      return;
    }

    if (state.viewMode === "color") {
      const groups = new Map();
      state.photos.forEach((p) => {
        const k = p.color_mood || "warm_ivory";
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(p);
      });
      const orderedMoods = state.catalog.color_moods.filter((m) => groups.has(m.key));
      el.galleryRoot.innerHTML = orderedMoods.map((m) => {
        const list = groups.get(m.key);
        return `
          <section class="group-section">
            <div class="group-header">
              <h2>
                <span class="group-swatch-lg" style="background:${escapeHtml(m.swatch_hex)}"></span>
                ${escapeHtml(m.label)}
              </h2>
              <span class="group-sub">${escapeHtml(m.subtitle)}</span>
              <span class="group-line"></span>
              <span class="group-badge">${list.length}</span>
            </div>
            <div class="gallery-grid">${list.map(buildPhotoCardHtml).join("")}</div>
          </section>
        `;
      }).join("");
      hydrateSwatchesAndCardEvents(el.galleryRoot);
      return;
    }

    if (state.viewMode === "cloud") {
      const groups = new Map();
      state.photos.forEach((p) => {
        if (!p.clouds || p.clouds.length === 0) {
          if (!groups.has("clear")) groups.set("clear", []);
          groups.get("clear").push(p);
          return;
        }
        // Place photo under each detected cloud type it contains
        p.clouds.forEach((c) => {
          const cid = Number(c.taxonomy_id);
          if (!groups.has(cid)) groups.set(cid, []);
          groups.get(cid).push(p);
        });
      });

      const sections = [];
      state.catalog.clouds.forEach((info) => {
        if (!groups.has(info.id)) return;
        const list = groups.get(info.id);
        sections.push(`
          <section class="group-section">
            <div class="group-header">
              <h2>
                <canvas class="group-pattern-swatch" width="44" height="44" data-class-id="${info.id}"></canvas>
                ${escapeHtml(info.name)}
                <span class="code-badge">${escapeHtml(info.code)}</span>
              </h2>
              <span class="group-sub">${escapeHtml(info.altitude_band)} &middot; ${escapeHtml(info.latin)}</span>
              <span class="group-line"></span>
              <span class="group-badge">${list.length}</span>
            </div>
            <div class="gallery-grid">${list.map(buildPhotoCardHtml).join("")}</div>
          </section>
        `);
      });
      if (groups.has("clear")) {
        const list = groups.get("clear");
        sections.push(`
          <section class="group-section">
            <div class="group-header">
              <h2>Open Clear Skies</h2>
              <span class="group-line"></span>
              <span class="group-badge">${list.length}</span>
            </div>
            <div class="gallery-grid">${list.map(buildPhotoCardHtml).join("")}</div>
          </section>
        `);
      }
      el.galleryRoot.innerHTML = sections.join("");
      hydrateSwatchesAndCardEvents(el.galleryRoot);
    }
  }

  function resetFilters() {
    state.filters = { q: "", cloud: "", colorMood: "" };
    el.searchInput.value = "";
    el.cloudFilterSelect.value = "";
    el.moodFilterSelect.value = "";
    fetchPhotos();
  }

  // Upload Flow
  async function uploadFiles(fileList) {
    const files = Array.from(fileList || []).filter((f) => f.type.startsWith("image/") || /\.(jpg|jpeg|png|webp|bmp|tif|tiff)$/i.test(f.name));
    if (files.length === 0) {
      showToast("Please choose image files (JPG, PNG, WebP).", "error");
      return;
    }

    const toast = showToast(`Reading ${files.length} ${files.length === 1 ? "sky" : "skies"} & mapping clouds…`, "info", 60000);
    el.uploadBtn.disabled = true;

    const formData = new FormData();
    files.forEach((f) => formData.append("files", f));

    try {
      const res = await fetch("/api/photos/upload", { method: "POST", body: formData });
      toast.remove();
      if (!res.ok) {
        const err = await res.json().catch(() => ({ detail: "Upload failed" }));
        throw new Error(err.detail || "Upload failed");
      }
      const data = await res.json();
      await fetchPhotos();
      if (data.created.length === 1) {
        showToast(`Added "${data.created[0].title}" to your sky gallery.`);
        openPhotoModal(data.created[0].id);
      } else {
        showToast(`Added ${data.created.length} new skies to your gallery.`);
      }
      if (data.errors && data.errors.length > 0) {
        showToast(`${data.errors.length} file(s) skipped: ${data.errors[0].error}`, "error");
      }
    } catch (err) {
      toast.remove();
      showToast(err.message || "Could not upload sky photo.", "error");
    } finally {
      el.uploadBtn.disabled = false;
      el.fileInput.value = "";
    }
  }

  // Modal Viewer & Pattern Masks
  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
  }

  async function openPhotoModal(photoId) {
    try {
      const res = await fetch(`/api/photos/${encodeURIComponent(photoId)}`);
      if (!res.ok) throw new Error("Could not load photo details");
      const photo = await res.json();

      state.modal.photo = photo;
      state.modal.maskData = null;
      state.modal.patternsVisible = true;
      state.modal.peeking = false;
      state.modal.spotlightId = null;

      el.modalTitleInput.value = photo.title;
      el.modalDateInput.value = photo.captured_date;
      el.modalMoodChip.innerHTML = `<span class="mood-swatch" style="background:${escapeHtml(photo.color_mood_hex)}"></span>${escapeHtml(photo.color_mood_label)}`;
      el.modalCoverChip.textContent = `${photo.total_cloud_cover.toFixed(1)}% cloud veil`;
      el.modalPaletteStrip.innerHTML = (photo.palette || [])
        .map((hex) => `<span style="background:${escapeHtml(hex)}" title="${escapeHtml(hex)}"></span>`)
        .join("");

      el.togglePatternsBtn.classList.add("active");
      el.togglePatternsBtn.innerHTML = `<span class="sparkle">✦</span> Patterns On`;
      el.opacitySlider.value = Math.round(state.modal.opacity * 100);
      el.opacityValue.textContent = `${Math.round(state.modal.opacity * 100)}%`;

      renderModalLegendAndGuide(photo);
      el.photoModal.classList.remove("hidden");
      document.body.style.overflow = "hidden";

      // Load original image and lossless class mask PNG in parallel
      const cacheBust = `?v=${Date.now()}`;
      const [_, maskImg] = await Promise.all([
        new Promise((resolve, reject) => {
          el.modalImage.onload = () => resolve();
          el.modalImage.onerror = reject;
          el.modalImage.src = photo.image_url;
        }),
        loadImage(photo.mask_url + cacheBust),
      ]);

      // Guard against fast close/switch
      if (!state.modal.photo || state.modal.photo.id !== photo.id) return;
      state.modal.maskData = window.AureliaPatterns.readMaskData(maskImg);
      redrawModalOverlay();
    } catch (err) {
      showToast(err.message || "Error opening photo", "error");
    }
  }

  let overlayRaf = null;
  function redrawModalOverlay() {
    if (!state.modal.maskData) return;
    if (overlayRaf) cancelAnimationFrame(overlayRaf);
    overlayRaf = requestAnimationFrame(() => {
      overlayRaf = null;
      if (!state.modal.maskData) return;
      window.AureliaPatterns.renderPatternMaskOverlay(el.patternCanvas, state.modal.maskData, {
        opacity: state.modal.opacity,
        spotlightId: state.modal.spotlightId,
        visible: state.modal.patternsVisible && !state.modal.peeking,
      });
    });

    // Sync pill and guide card spotlight visual states
    const spot = state.modal.spotlightId;
    el.modalLegendPills.querySelectorAll(".legend-pill").forEach((pill) => {
      const cid = Number(pill.dataset.classId);
      pill.classList.toggle("spotlight", spot === cid);
      pill.classList.toggle("dimmed", spot !== null && spot !== cid);
    });
    el.cloudGuideCards.querySelectorAll(".guide-card").forEach((card) => {
      const cid = Number(card.dataset.classId);
      card.classList.toggle("spotlight", spot === cid);
    });
  }

  function setSpotlight(classId, toggle = false) {
    if (toggle && state.modal.spotlightId === classId) {
      state.modal.spotlightId = null;
    } else {
      state.modal.spotlightId = classId;
    }
    redrawModalOverlay();
  }

  function renderModalLegendAndGuide(photo) {
    const clouds = photo.clouds || [];
    if (clouds.length === 0) {
      el.modalLegendPills.innerHTML = `<span class="meta-chip">Clear sky — no cloud masks</span>`;
      el.cloudGuideCards.innerHTML = `
        <div class="guide-card">
          <p class="guide-summary">This photograph captures a serene, open sky with no prominent cloud formations detected above the threshold.</p>
          <p class="guide-detail-row">Tip: Try lowering the threshold via re-analyze if delicate high cirrus wisps are hiding in the glow.</p>
        </div>
      `;
      return;
    }

    el.modalLegendPills.innerHTML = clouds.map((c) => `
      <button class="legend-pill" type="button" data-class-id="${c.taxonomy_id}" title="Hover or click to spotlight ${escapeHtml(c.name)}">
        <canvas width="36" height="36" data-class-id="${c.taxonomy_id}"></canvas>
        <span>${escapeHtml(c.code)} &middot; ${escapeHtml(c.name)}</span>
      </button>
    `).join("");

    el.cloudGuideCards.innerHTML = clouds.map((c) => {
      const g = c.guide || state.cloudById.get(Number(c.taxonomy_id)) || {};
      return `
        <article class="guide-card" data-class-id="${c.taxonomy_id}">
          <div class="guide-card-head">
            <canvas class="guide-swatch" width="96" height="96" data-class-id="${c.taxonomy_id}"></canvas>
            <div class="guide-title-wrap">
              <div class="guide-eyebrow">
                <span class="code-badge">${escapeHtml(c.code)}</span>
                <span class="pattern-label">Pattern: ${escapeHtml(g.pattern_name || "Custom Veil")}</span>
              </div>
              <h3>${escapeHtml(g.name || c.name)}</h3>
              <div class="guide-latin">“${escapeHtml(g.latin || "")}”</div>
            </div>
          </div>

          <div class="guide-metrics">
            <div class="metric-box">
              <div class="metric-label">Sky Share</div>
              <div class="metric-val">${Number(c.coverage_pct).toFixed(1)}%</div>
            </div>
            <div class="metric-box">
              <div class="metric-label">Confidence</div>
              <div class="metric-val">${Math.round(Number(c.confidence) * 100)}%</div>
            </div>
            <div class="metric-box">
              <div class="metric-label">Altitude</div>
              <div class="metric-val">${escapeHtml(g.altitude_band || "—")}</div>
            </div>
          </div>

          <p class="guide-summary">${escapeHtml(g.summary || "")}</p>
          <div class="guide-details">
            <div class="guide-detail-row"><strong>Elevation:</strong> ${escapeHtml(g.altitude_range || "—")}</div>
            <div class="guide-detail-row"><strong>How it forms:</strong> ${escapeHtml(g.formation || "—")}</div>
            <div class="guide-detail-row"><strong>Weather clue:</strong> ${escapeHtml(g.weather_signal || "—")}</div>
          </div>
          <div class="sky-note">
            <span>✦ Sky-watcher note:</span> ${escapeHtml(g.sky_tip || "")}
          </div>
        </article>
      `;
    }).join("");

    // Render live pattern swatches
    el.modalLegendPills.querySelectorAll("canvas[data-class-id]").forEach((cv) => {
      window.AureliaPatterns.drawPatternSwatch(cv, Number(cv.dataset.classId));
    });
    el.cloudGuideCards.querySelectorAll("canvas[data-class-id]").forEach((cv) => {
      window.AureliaPatterns.drawPatternSwatch(cv, Number(cv.dataset.classId));
    });

    // Bidirectional spotlight hover/click
    let lockedId = null;
    const wire = (node) => {
      const cid = Number(node.dataset.classId);
      node.addEventListener("mouseenter", () => {
        if (lockedId === null) setSpotlight(cid, false);
      });
      node.addEventListener("mouseleave", () => {
        if (lockedId === null) setSpotlight(null, false);
      });
      node.addEventListener("click", () => {
        lockedId = lockedId === cid ? null : cid;
        setSpotlight(lockedId, false);
      });
    };
    el.modalLegendPills.querySelectorAll(".legend-pill").forEach(wire);
    el.cloudGuideCards.querySelectorAll(".guide-card").forEach(wire);
  }

  function closeModal() {
    el.photoModal.classList.add("hidden");
    el.hoverTooltip.classList.add("hidden");
    document.body.style.overflow = "";
    state.modal.photo = null;
    state.modal.maskData = null;
    state.modal.spotlightId = null;
  }

  // Hover pixel tooltip on the patterned overlay canvas
  el.patternCanvas.addEventListener("mousemove", (e) => {
    const md = state.modal.maskData;
    if (!md) return;
    const rect = el.patternCanvas.getBoundingClientRect();
    const rx = (e.clientX - rect.left) / rect.width;
    const ry = (e.clientY - rect.top) / rect.height;
    const px = Math.min(md.width - 1, Math.max(0, Math.floor(rx * md.width)));
    const py = Math.min(md.height - 1, Math.max(0, Math.floor(ry * md.height)));
    const cid = md.ids[py * md.width + px];

    if (window.AureliaPatterns.EXCLUDED.has(cid)) {
      el.hoverTooltip.classList.add("hidden");
      return;
    }
    const info = state.cloudById.get(cid);
    if (!info) {
      el.hoverTooltip.classList.add("hidden");
      return;
    }
    el.hoverTooltip.textContent = `${info.code} · ${info.name} (${info.pattern_name})`;
    el.hoverTooltip.style.left = `${e.clientX - rect.left}px`;
    el.hoverTooltip.style.top = `${e.clientY - rect.top}px`;
    el.hoverTooltip.classList.remove("hidden");
  });

  el.patternCanvas.addEventListener("mouseleave", () => {
    el.hoverTooltip.classList.add("hidden");
  });

  // Wire global events
  document.querySelectorAll(".view-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".view-tab").forEach((t) => {
        t.classList.remove("active");
        t.setAttribute("aria-selected", "false");
      });
      tab.classList.add("active");
      tab.setAttribute("aria-selected", "true");
      state.viewMode = tab.dataset.view;
      renderGallery();
    });
  });

  let searchTimer = null;
  el.searchInput.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.filters.q = el.searchInput.value.trim();
      fetchPhotos();
    }, 180);
  });

  el.cloudFilterSelect.addEventListener("change", () => {
    state.filters.cloud = el.cloudFilterSelect.value;
    fetchPhotos();
  });

  el.moodFilterSelect.addEventListener("change", () => {
    state.filters.colorMood = el.moodFilterSelect.value;
    fetchPhotos();
  });

  el.clearFiltersBtn.addEventListener("click", resetFilters);

  el.uploadBtn.addEventListener("click", () => el.fileInput.click());
  el.fileInput.addEventListener("change", () => {
    if (el.fileInput.files.length > 0) uploadFiles(el.fileInput.files);
  });

  // Drag & Drop anywhere on the window
  let dragDepth = 0;
  window.addEventListener("dragenter", (e) => {
    if (e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files")) {
      e.preventDefault();
      dragDepth++;
      el.dragOverlay.classList.remove("hidden");
    }
  });
  window.addEventListener("dragover", (e) => {
    if (e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files")) {
      e.preventDefault();
    }
  });
  window.addEventListener("dragleave", () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) el.dragOverlay.classList.add("hidden");
  });
  window.addEventListener("drop", (e) => {
    e.preventDefault();
    dragDepth = 0;
    el.dragOverlay.classList.add("hidden");
    if (e.dataTransfer && e.dataTransfer.files.length > 0) {
      uploadFiles(e.dataTransfer.files);
    }
  });

  // Modal controls
  el.closeModalBtn.addEventListener("click", closeModal);
  el.photoModal.addEventListener("click", (e) => {
    if (e.target === el.photoModal) closeModal();
  });
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!el.skyTimePopover.classList.contains("hidden")) {
        el.skyTimePopover.classList.add("hidden");
      } else if (!el.photoModal.classList.contains("hidden")) {
        closeModal();
      }
    }
  });

  // Living circadian sky controls
  function updateSkyTimeUI(skyState) {
    if (!skyState || !el.skyTimeText) return;
    el.skyPhaseIcon.textContent = skyState.icon;
    el.skyTimeText.textContent = `${skyState.label} · ${skyState.formattedTime}`;
    el.skyClockReadout.textContent = skyState.isLive
      ? `Live · ${skyState.formattedTime}`
      : skyState.formattedTime;
    if (document.activeElement !== el.skyHourSlider) {
      el.skyHourSlider.value = skyState.hour.toFixed(1);
    }
  }

  if (el.skyTimeBtn && el.skyTimePopover) {
    el.skyTimeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      el.skyTimePopover.classList.toggle("hidden");
    });
    el.skyTimePopover.addEventListener("click", (e) => e.stopPropagation());
    document.addEventListener("click", () => {
      el.skyTimePopover.classList.add("hidden");
    });

    el.skyTimePopover.querySelectorAll(".preset-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        el.skyTimePopover.querySelectorAll(".preset-pill").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        const val = btn.dataset.hour;
        if (val === "live") {
          window.AureliaSky.setManualHour(null);
        } else {
          window.AureliaSky.setManualHour(Number(val));
        }
      });
    });

    el.skyHourSlider.addEventListener("input", () => {
      el.skyTimePopover.querySelectorAll(".preset-pill").forEach((b) => b.classList.remove("active"));
      window.AureliaSky.setManualHour(Number(el.skyHourSlider.value));
    });
  }

  el.togglePatternsBtn.addEventListener("click", () => {
    state.modal.patternsVisible = !state.modal.patternsVisible;
    el.togglePatternsBtn.classList.toggle("active", state.modal.patternsVisible);
    el.togglePatternsBtn.innerHTML = state.modal.patternsVisible
      ? `<span class="sparkle">✦</span> Patterns On`
      : `Patterns Off`;
    redrawModalOverlay();
  });

  const startPeek = () => {
    state.modal.peeking = true;
    redrawModalOverlay();
  };
  const endPeek = () => {
    state.modal.peeking = false;
    redrawModalOverlay();
  };
  el.peekOriginalBtn.addEventListener("mousedown", startPeek);
  el.peekOriginalBtn.addEventListener("touchstart", startPeek, { passive: true });
  window.addEventListener("mouseup", endPeek);
  window.addEventListener("touchend", endPeek);

  el.opacitySlider.addEventListener("input", () => {
    const val = Number(el.opacitySlider.value);
    state.modal.opacity = val / 100;
    el.opacityValue.textContent = `${val}%`;
    redrawModalOverlay();
  });

  // Inline title & date edit
  async function saveMetaPatch(patch) {
    const photo = state.modal.photo;
    if (!photo) return;
    try {
      const res = await fetch(`/api/photos/${encodeURIComponent(photo.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (!res.ok) throw new Error("Failed to save changes");
      state.modal.photo = await res.json();
      await fetchPhotos();
    } catch (err) {
      showToast(err.message, "error");
    }
  }

  el.modalTitleInput.addEventListener("change", () => {
    saveMetaPatch({ title: el.modalTitleInput.value });
  });
  el.modalDateInput.addEventListener("change", () => {
    saveMetaPatch({ captured_date: el.modalDateInput.value });
  });

  el.reanalyzeBtn.addEventListener("click", async () => {
    const photo = state.modal.photo;
    if (!photo) return;
    el.reanalyzeBtn.disabled = true;
    const t = showToast("Re-analyzing cloud patterns…", "info", 30000);
    try {
      const res = await fetch(`/api/photos/${encodeURIComponent(photo.id)}/reanalyze`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ threshold: 0.5 }),
      });
      t.remove();
      if (!res.ok) throw new Error("Re-analysis failed");
      await fetchPhotos();
      await openPhotoModal(photo.id);
      showToast("Cloud patterns refreshed.");
    } catch (err) {
      t.remove();
      showToast(err.message, "error");
    } finally {
      el.reanalyzeBtn.disabled = false;
    }
  });

  el.deletePhotoBtn.addEventListener("click", async () => {
    const photo = state.modal.photo;
    if (!photo) return;
    if (!window.confirm(`Remove "${photo.title}" from your sky gallery?`)) return;
    try {
      const res = await fetch(`/api/photos/${encodeURIComponent(photo.id)}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Delete failed");
      closeModal();
      await fetchPhotos();
      showToast("Sky photo removed.");
    } catch (err) {
      showToast(err.message, "error");
    }
  });

  // Boot
  async function boot() {
    if (window.AureliaSky) {
      window.AureliaSky.init(document.getElementById("skyCanvas"), updateSkyTimeUI);
    }
    try {
      await fetchCatalog();
      await fetchPhotos();
    } catch (err) {
      el.galleryRoot.innerHTML = `
        <div class="empty-state">
          <h2>Unable to reach Aurelia Skies</h2>
          <p>${escapeHtml(err.message)}</p>
        </div>
      `;
    }
  }

  boot();
})();

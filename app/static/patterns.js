/**
 * Aurelia Skies — Soft-Edged, Two-Layer Cloud Pattern Masks
 *
 * Each cloud class (1..11) renders as:
 *   1. A soft, feathered, partly transparent pastel veil so the real clouds breathe through.
 *   2. Crisp, delicate, high-opacity editorial pattern motifs floating cleanly on top.
 *
 * Strictly ignores class ID 0 (sky) and 12 (background).
 */

window.AureliaPatterns = (function () {
  "use strict";

  const EXCLUDED = new Set([0, 12]);

  // Delicate pastel RGB veil colors for the translucent under-layer
  const VEIL_COLORS = {
    1: "rgb(248, 194, 186)", // Cu — blush peach
    2: "rgb(248, 224, 168)", // Ci — warm champagne gold
    3: "rgb(214, 192, 238)", // Cs — ethereal lilac
    4: "rgb(250, 204, 162)", // Cc — soft apricot pearl
    5: "rgb(238, 178, 164)", // Sc — dusty coral
    6: "rgb(220, 172, 210)", // Ac — rose lavender
    7: "rgb(206, 182, 206)", // St — soft mauve mist
    8: "rgb(186, 182, 226)", // As — periwinkle silk
    9: "rgb(154, 144, 188)", // Ns — twilight plum
    10: "rgb(224, 140, 156)", // Cb — sunset rose
    11: "rgb(226, 174, 144)", // Ct — rose gold
  };

  // Light soft-contrast backing colors used ONLY for small swatch previews
  const SWATCH_BASE = {
    1: "#F4CFC9",
    2: "#F3E1B6",
    3: "#DFCEE9",
    4: "#F5D4B6",
    5: "#EBC3B9",
    6: "#E2C0DB",
    7: "#D8C5D6",
    8: "#C9C5E6",
    9: "#B0A7CB",
    10: "#E4A8B4",
    11: "#E4C0AB",
  };

  const tileCache = new Map();

  function makeCanvas(w, h) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
  }

  /**
   * Generates a 100% transparent 64x64 seamless tile containing crisp, airy,
   * opaque motif artwork meant to float on top of a partly transparent mask veil.
   */
  function createTile(classId) {
    const cid = Number(classId);
    if (tileCache.has(cid)) return tileCache.get(cid);

    const size = 64;
    const c = makeCanvas(size, size);
    const ctx = c.getContext("2d");
    ctx.clearRect(0, 0, size, size);

    // Subtle halo shadow so crisp white/gold motifs read beautifully over bright clouds too
    ctx.shadowColor = "rgba(56, 38, 62, 0.34)";
    ctx.shadowBlur = 1.6;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0.6;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    switch (cid) {
      case 1: {
        // Cu — Cumulus: airy scalloped cotton-crest arcs & warm gold dots
        ctx.strokeStyle = "rgba(255, 252, 248, 0.96)";
        ctx.lineWidth = 1.65;
        for (let row = 0; row < 4; row++) {
          const y = row * 16 + 11;
          const off = (row % 2) * 16;
          for (let x = -16; x <= size + 16; x += 32) {
            ctx.beginPath();
            ctx.arc(x + off, y, 8.2, Math.PI * 1.08, Math.PI * 1.92, false);
            ctx.stroke();
          }
        }
        ctx.fillStyle = "rgba(242, 202, 114, 0.98)";
        [[16, 14], [48, 30], [16, 46], [48, 62]].forEach(([x, y]) => {
          ctx.beginPath();
          ctx.arc(x, y, 1.5, 0, Math.PI * 2);
          ctx.fill();
        });
        break;
      }

      case 2: {
        // Ci — Cirrus: delicate calligraphic champagne-gold & ivory feather wisps
        for (let i = 0; i < 4; i++) {
          const y = i * 16 + 8;
          const isGold = i % 2 === 0;
          ctx.strokeStyle = isGold ? "rgba(238, 196, 102, 0.98)" : "rgba(255, 252, 246, 0.96)";
          ctx.lineWidth = isGold ? 1.55 : 1.35;
          ctx.beginPath();
          ctx.moveTo(0, y + 3.5);
          ctx.bezierCurveTo(20, y - 6.5, 44, y + 7.5, 64, y + 1.5);
          ctx.stroke();

          ctx.lineWidth = 1.05;
          ctx.beginPath();
          ctx.moveTo(22 + (i % 2) * 18, y);
          ctx.quadraticCurveTo(27 + (i % 2) * 18, y - 5, 32 + (i % 2) * 18, y - 4);
          ctx.stroke();
        }
        break;
      }

      case 3: {
        // Cs — Cirrostratus: whisper-thin concentric halo rings & pearl pinpoints
        const centers = [[16, 16], [48, 48]];
        centers.forEach(([cx, cy]) => {
          ctx.strokeStyle = "rgba(255, 252, 249, 0.95)";
          ctx.lineWidth = 1.35;
          ctx.beginPath();
          ctx.arc(cx, cy, 11.5, 0, Math.PI * 2);
          ctx.stroke();

          ctx.strokeStyle = "rgba(244, 206, 118, 0.92)";
          ctx.lineWidth = 1.0;
          ctx.beginPath();
          ctx.arc(cx, cy, 6.2, 0, Math.PI * 2);
          ctx.stroke();
        });
        ctx.fillStyle = "rgba(255, 250, 244, 0.96)";
        [[48, 16], [16, 48]].forEach(([x, y]) => {
          ctx.beginPath();
          ctx.arc(x, y, 1.8, 0, Math.PI * 2);
          ctx.fill();
        });
        break;
      }

      case 4: {
        // Cc — Cirrocumulus: dainty mackerel-sky pearl dots with gold-ringed highlights
        for (let row = 0; row < 4; row++) {
          const y = row * 16 + 8;
          const off = (row % 2) * 8;
          for (let col = 0; col < 4; col++) {
            const x = col * 16 + off;
            ctx.fillStyle = "rgba(255, 252, 247, 0.96)";
            ctx.beginPath();
            ctx.ellipse(x, y, 3.0, 2.3, -0.15, 0, Math.PI * 2);
            ctx.fill();
            if ((row + col) % 3 === 0) {
              ctx.strokeStyle = "rgba(238, 196, 102, 0.96)";
              ctx.lineWidth = 1.05;
              ctx.beginPath();
              ctx.arc(x, y, 4.9, 0, Math.PI * 2);
              ctx.stroke();
            }
          }
        }
        break;
      }

      case 5: {
        // Sc — Stratocumulus: slender paired wave lines (ivory + hairline gold)
        for (let y = 10; y < size + 8; y += 20) {
          ctx.strokeStyle = "rgba(255, 251, 246, 0.96)";
          ctx.lineWidth = 1.75;
          ctx.beginPath();
          for (let x = 0; x <= size; x += 2) {
            const wy = y + Math.sin((x / size) * Math.PI * 4) * 3.4;
            if (x === 0) ctx.moveTo(x, wy);
            else ctx.lineTo(x, wy);
          }
          ctx.stroke();

          ctx.strokeStyle = "rgba(240, 198, 104, 0.92)";
          ctx.lineWidth = 1.05;
          ctx.beginPath();
          for (let x = 0; x <= size; x += 2) {
            const wy = y + 6 + Math.sin((x / size) * Math.PI * 4 + Math.PI) * 2.8;
            if (x === 0) ctx.moveTo(x, wy);
            else ctx.lineTo(x, wy);
          }
          ctx.stroke();
        }
        break;
      }

      case 6: {
        // Ac — Altocumulus: graceful hollow dappled pebble outlines
        const pebbles = [
          [11, 12, 7.6, 4.8], [33, 10, 8.2, 5.2], [55, 14, 6.8, 4.4],
          [22, 31, 8.5, 5.4], [47, 32, 7.8, 4.9],
          [12, 51, 7.8, 4.9], [36, 52, 8.6, 5.2], [57, 49, 7.0, 4.5],
        ];
        pebbles.forEach(([x, y, rx, ry], i) => {
          ctx.strokeStyle = i % 3 === 0 ? "rgba(244, 206, 118, 0.96)" : "rgba(255, 250, 253, 0.95)";
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          ctx.ellipse(x, y, rx, ry, 0.08, 0, Math.PI * 2);
          ctx.stroke();
        });
        break;
      }

      case 7: {
        // St — Stratus: serene staggered horizontal mist lines
        const strokes = [
          [4, 9, 28, "rgba(255, 251, 248, 0.96)", 1.6],
          [38, 9, 60, "rgba(242, 204, 116, 0.94)", 1.15],
          [14, 24, 52, "rgba(255, 250, 246, 0.92)", 1.5],
          [2, 39, 22, "rgba(242, 204, 116, 0.92)", 1.15],
          [30, 39, 61, "rgba(255, 251, 248, 0.95)", 1.6],
          [10, 54, 42, "rgba(255, 249, 246, 0.92)", 1.35],
          [50, 54, 62, "rgba(242, 204, 116, 0.90)", 1.1],
        ];
        strokes.forEach(([x1, y, x2, col, lw]) => {
          ctx.strokeStyle = col;
          ctx.lineWidth = lw;
          ctx.beginPath();
          ctx.moveTo(x1, y);
          ctx.lineTo(x2, y);
          ctx.stroke();
        });
        break;
      }

      case 8: {
        // As — Altostratus: ultra-fine diagonal silk organza weave
        ctx.strokeStyle = "rgba(255, 251, 248, 0.88)";
        ctx.lineWidth = 1.05;
        for (let i = -size; i < size * 2; i += 16) {
          ctx.beginPath();
          ctx.moveTo(i, 0);
          ctx.lineTo(i + size, size);
          ctx.stroke();
        }
        ctx.strokeStyle = "rgba(240, 202, 114, 0.84)";
        ctx.lineWidth = 0.95;
        for (let i = -size; i < size * 2; i += 16) {
          ctx.beginPath();
          ctx.moveTo(i + size, 0);
          ctx.lineTo(i, size);
          ctx.stroke();
        }
        break;
      }

      case 9: {
        // Ns — Nimbostratus: crisp slanted golden raindrop dashes
        for (let row = 0; row < 4; row++) {
          for (let col = 0; col < 4; col++) {
            const x = col * 16 + (row % 2) * 8 + 4;
            const y = row * 16 + 3;
            const isGold = (row + col) % 2 === 0;
            ctx.strokeStyle = isGold ? "rgba(246, 212, 128, 0.98)" : "rgba(255, 250, 253, 0.92)";
            ctx.lineWidth = isGold ? 1.55 : 1.3;
            ctx.beginPath();
            ctx.moveTo(x + 3.5, y);
            ctx.lineTo(x, y + 8.5);
            ctx.stroke();
          }
        }
        break;
      }

      case 10: {
        // Cb — Cumulonimbus: delicate ivory zig-zag horizons & golden 4-point star sparks
        ctx.strokeStyle = "rgba(255, 249, 242, 0.92)";
        ctx.lineWidth = 1.4;
        for (let y = 16; y < size + 16; y += 32) {
          ctx.beginPath();
          for (let x = -16; x <= size + 16; x += 16) {
            const py = (x / 16) % 2 === 0 ? y - 4.5 : y + 4.0;
            if (x === -16) ctx.moveTo(x, py);
            else ctx.lineTo(x, py);
          }
          ctx.stroke();
        }
        ctx.fillStyle = "rgba(250, 216, 124, 1.0)";
        [[16, 32], [48, 8], [48, 56]].forEach(([sx, sy]) => {
          ctx.beginPath();
          ctx.moveTo(sx, sy - 4.8);
          ctx.lineTo(sx + 1.3, sy - 1.3);
          ctx.lineTo(sx + 4.8, sy);
          ctx.lineTo(sx + 1.3, sy + 1.3);
          ctx.lineTo(sx, sy + 4.8);
          ctx.lineTo(sx - 1.3, sy + 1.3);
          ctx.lineTo(sx - 4.8, sy);
          ctx.lineTo(sx - 1.3, sy - 1.3);
          ctx.closePath();
          ctx.fill();
        });
        break;
      }

      case 11: {
        // Ct — Contrail: slender diagonal stitched jet-trail dashes & gold micro-lines
        ctx.strokeStyle = "rgba(255, 252, 248, 0.96)";
        ctx.lineWidth = 1.65;
        ctx.setLineDash([8, 8]);
        for (let i = -size; i <= size * 2; i += 22) {
          ctx.beginPath();
          ctx.moveTo(i, 0);
          ctx.lineTo(i + size, size);
          ctx.stroke();
        }
        ctx.setLineDash([]);
        ctx.strokeStyle = "rgba(236, 194, 98, 0.92)";
        ctx.lineWidth = 1.05;
        ctx.setLineDash([3, 13]);
        for (let i = -size + 11; i <= size * 2; i += 22) {
          ctx.beginPath();
          ctx.moveTo(i, 0);
          ctx.lineTo(i + size, size);
          ctx.stroke();
        }
        ctx.setLineDash([]);
        break;
      }

      default:
        break;
    }

    tileCache.set(cid, c);
    return c;
  }

  /**
   * Paint a swatch preview showing the soft translucent pastel veil + opaque motif on top.
   */
  function drawPatternSwatch(canvas, classId) {
    const cid = Number(classId);
    if (!canvas || EXCLUDED.has(cid)) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(18, Math.round((rect.width || canvas.width || 32) * dpr));
    const h = Math.max(18, Math.round((rect.height || canvas.height || 32) * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, w, h);

    // Soft pastel base veil
    ctx.fillStyle = SWATCH_BASE[cid] || "#EEDAD0";
    ctx.fillRect(0, 0, w, h);

    // Crisp opaque pattern drawn cleanly on top
    const tile = createTile(cid);
    const pat = ctx.createPattern(tile, "repeat");
    ctx.save();
    const scale = dpr * 0.72;
    ctx.scale(scale, scale);
    ctx.fillStyle = pat;
    ctx.fillRect(0, 0, w / scale + 2, h / scale + 2);
    ctx.restore();
  }

  /**
   * Read raw lossless class-ID array from PNG mask WITHOUT interpolation/smoothing.
   */
  function readMaskData(maskImg) {
    const w = maskImg.naturalWidth;
    const h = maskImg.naturalHeight;
    const off = makeCanvas(w, h);
    const octx = off.getContext("2d", { willReadFrequently: true });
    octx.imageSmoothingEnabled = false;
    octx.drawImage(maskImg, 0, 0, w, h);
    const rgba = octx.getImageData(0, 0, w, h).data;
    const ids = new Uint8Array(w * h);
    const present = new Set();
    for (let i = 0; i < w * h; i++) {
      const cid = rgba[i * 4];
      ids[i] = cid;
      if (!EXCLUDED.has(cid)) present.add(cid);
    }
    return { ids, width: w, height: h, present: Array.from(present).sort((a, b) => a - b) };
  }

  /**
   * Two-layer feathered compositing strictly on cloud pixels (1..11):
   *   - Layer A: Soft, feathered, partly transparent pastel veil (~24% at default slider).
   *   - Layer B: Crisp, opaque delicate pattern motifs on top (~92% at default slider).
   */
  function renderPatternMaskOverlay(targetCanvas, maskData, options = {}) {
    const {
      opacity = 0.72,
      spotlightId = null,
      visible = true,
    } = options;

    const { ids, width, height, present } = maskData;
    if (targetCanvas.width !== width || targetCanvas.height !== height) {
      targetCanvas.width = width;
      targetCanvas.height = height;
    }
    const ctx = targetCanvas.getContext("2d");
    ctx.clearRect(0, 0, width, height);
    if (!visible || present.length === 0) return;

    const featherPx = Math.max(3, Math.min(11, Math.round(Math.min(width, height) * 0.013)));

    const rawCanvas = makeCanvas(width, height);
    const rctx = rawCanvas.getContext("2d");
    const alphaImg = rctx.createImageData(width, height);
    const adata = alphaImg.data;

    const softCanvas = makeCanvas(width, height);
    const sctx = softCanvas.getContext("2d");
    const supportsFilter = "filter" in sctx;

    const workCanvas = makeCanvas(width, height);
    const wctx = workCanvas.getContext("2d");

    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

    present.forEach((cid) => {
      if (EXCLUDED.has(cid)) return;
      const isSpot = spotlightId === null || spotlightId === cid;
      const isHighlighted = spotlightId === cid;

      // Partly transparent veil (lets real cloud texture breathe through)
      const baseVeilAlpha = clamp(opacity * (isHighlighted ? 0.42 : 0.34), 0.08, 0.44);
      const veilAlpha = isSpot ? baseVeilAlpha : baseVeilAlpha * 0.14;

      // Crisp opaque motif layer floating on top of the translucent veil
      const basePatAlpha = clamp(0.45 + opacity * 0.65, 0.35, 1.0);
      const patAlpha = isSpot ? basePatAlpha : basePatAlpha * 0.16;

      // 1. Build crisp binary silhouette
      for (let i = 0; i < ids.length; i++) {
        adata[i * 4 + 3] = ids[i] === cid ? 255 : 0;
      }
      rctx.putImageData(alphaImg, 0, 0);

      // 2. Soften edges organically via feathered blur
      sctx.clearRect(0, 0, width, height);
      if (supportsFilter) {
        sctx.filter = `blur(${featherPx}px)`;
        sctx.drawImage(rawCanvas, 0, 0);
        sctx.filter = "none";
      } else {
        sctx.drawImage(rawCanvas, 0, 0);
      }

      // 3. Layer A — Partly transparent tinted veil clipped to feathered mask
      wctx.globalCompositeOperation = "source-over";
      wctx.clearRect(0, 0, width, height);
      wctx.drawImage(softCanvas, 0, 0);
      wctx.globalCompositeOperation = "source-in";
      wctx.fillStyle = VEIL_COLORS[cid] || "rgb(240, 210, 198)";
      wctx.fillRect(0, 0, width, height);

      ctx.save();
      ctx.globalAlpha = veilAlpha;
      ctx.drawImage(workCanvas, 0, 0);
      ctx.restore();

      // 4. Layer B — Crisp opaque pattern motifs floating cleanly on top
      wctx.globalCompositeOperation = "source-over";
      wctx.clearRect(0, 0, width, height);
      wctx.drawImage(softCanvas, 0, 0);
      wctx.globalCompositeOperation = "source-in";
      const tile = createTile(cid);
      const pat = wctx.createPattern(tile, "repeat");
      wctx.fillStyle = pat;
      wctx.fillRect(0, 0, width, height);

      ctx.save();
      ctx.globalAlpha = patAlpha;
      ctx.drawImage(workCanvas, 0, 0);
      ctx.restore();
    });
  }

  return {
    EXCLUDED,
    VEIL_COLORS,
    createTile,
    drawPatternSwatch,
    readMaskData,
    renderPatternMaskOverlay,
  };
})();

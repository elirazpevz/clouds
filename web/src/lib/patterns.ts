export const EXCLUDED_MASK_IDS = new Set([0, 12]);

const VEIL_COLORS: Record<number, string> = {
  1: "rgb(248, 194, 186)",
  2: "rgb(248, 224, 168)",
  3: "rgb(214, 192, 238)",
  4: "rgb(250, 204, 162)",
  5: "rgb(238, 178, 164)",
  6: "rgb(220, 172, 210)",
  7: "rgb(206, 182, 206)",
  8: "rgb(186, 182, 226)",
  9: "rgb(154, 144, 188)",
  10: "rgb(224, 140, 156)",
  11: "rgb(226, 174, 144)",
};

const SWATCH_BASE: Record<number, string> = {
  1: "#F4CFC9", 2: "#F3E1B6", 3: "#DFCEE9", 4: "#F5D4B6",
  5: "#EBC3B9", 6: "#E2C0DB", 7: "#D8C5D6", 8: "#C9C5E6",
  9: "#B0A7CB", 10: "#E4A8B4", 11: "#E4C0AB",
};

export interface MaskData {
  ids: Uint8Array;
  width: number;
  height: number;
  present: number[];
}

const tileCache = new Map<number, HTMLCanvasElement>();

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

export function createTile(classId: number): HTMLCanvasElement {
  if (tileCache.has(classId)) return tileCache.get(classId)!;
  const size = 64;
  const c = makeCanvas(size, size);
  const ctx = c.getContext("2d")!;
  ctx.clearRect(0, 0, size, size);
  ctx.shadowColor = "rgba(56, 38, 62, 0.34)";
  ctx.shadowBlur = 1.6;
  ctx.shadowOffsetY = 0.6;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  switch (classId) {
    case 1:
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
        ctx.beginPath(); ctx.arc(x, y, 1.5, 0, Math.PI * 2); ctx.fill();
      });
      break;
    case 2:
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
    case 3:
      [[16, 16], [48, 48]].forEach(([cx, cy]) => {
        ctx.strokeStyle = "rgba(255, 252, 249, 0.95)";
        ctx.lineWidth = 1.35;
        ctx.beginPath(); ctx.arc(cx, cy, 11.5, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = "rgba(244, 206, 118, 0.92)";
        ctx.lineWidth = 1.0;
        ctx.beginPath(); ctx.arc(cx, cy, 6.2, 0, Math.PI * 2); ctx.stroke();
      });
      ctx.fillStyle = "rgba(255, 250, 244, 0.96)";
      [[48, 16], [16, 48]].forEach(([x, y]) => {
        ctx.beginPath(); ctx.arc(x, y, 1.8, 0, Math.PI * 2); ctx.fill();
      });
      break;
    case 4:
      for (let row = 0; row < 4; row++) {
        const y = row * 16 + 8;
        const off = (row % 2) * 8;
        for (let col = 0; col < 4; col++) {
          const x = col * 16 + off;
          ctx.fillStyle = "rgba(255, 252, 247, 0.96)";
          ctx.beginPath(); ctx.ellipse(x, y, 3.0, 2.3, -0.15, 0, Math.PI * 2); ctx.fill();
          if ((row + col) % 3 === 0) {
            ctx.strokeStyle = "rgba(238, 196, 102, 0.96)";
            ctx.lineWidth = 1.05;
            ctx.beginPath(); ctx.arc(x, y, 4.9, 0, Math.PI * 2); ctx.stroke();
          }
        }
      }
      break;
    case 5:
      for (let y = 10; y < size + 8; y += 20) {
        ctx.strokeStyle = "rgba(255, 251, 246, 0.96)";
        ctx.lineWidth = 1.75;
        ctx.beginPath();
        for (let x = 0; x <= size; x += 2) {
          const wy = y + Math.sin((x / size) * Math.PI * 4) * 3.4;
          if (x === 0) ctx.moveTo(x, wy); else ctx.lineTo(x, wy);
        }
        ctx.stroke();
        ctx.strokeStyle = "rgba(240, 198, 104, 0.92)";
        ctx.lineWidth = 1.05;
        ctx.beginPath();
        for (let x = 0; x <= size; x += 2) {
          const wy = y + 6 + Math.sin((x / size) * Math.PI * 4 + Math.PI) * 2.8;
          if (x === 0) ctx.moveTo(x, wy); else ctx.lineTo(x, wy);
        }
        ctx.stroke();
      }
      break;
    case 6:
      [[11, 12, 7.6, 4.8], [33, 10, 8.2, 5.2], [55, 14, 6.8, 4.4], [22, 31, 8.5, 5.4], [47, 32, 7.8, 4.9], [12, 51, 7.8, 4.9], [36, 52, 8.6, 5.2], [57, 49, 7.0, 4.5]].forEach(([x, y, rx, ry], i) => {
        ctx.strokeStyle = i % 3 === 0 ? "rgba(244, 206, 118, 0.96)" : "rgba(255, 250, 253, 0.95)";
        ctx.lineWidth = 1.3;
        ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0.08, 0, Math.PI * 2); ctx.stroke();
      });
      break;
    case 7:
      ([
        [4, 9, 28, "rgba(255, 251, 248, 0.96)", 1.6],
        [38, 9, 60, "rgba(242, 204, 116, 0.94)", 1.15],
        [14, 24, 52, "rgba(255, 250, 246, 0.92)", 1.5],
        [2, 39, 22, "rgba(242, 204, 116, 0.92)", 1.15],
        [30, 39, 61, "rgba(255, 251, 248, 0.95)", 1.6],
        [10, 54, 42, "rgba(255, 249, 246, 0.92)", 1.35],
        [50, 54, 62, "rgba(242, 204, 116, 0.90)", 1.1],
      ] as [number, number, number, string, number][]).forEach(([x1, y, x2, col, lw]) => {
        ctx.strokeStyle = col; ctx.lineWidth = lw;
        ctx.beginPath(); ctx.moveTo(x1, y); ctx.lineTo(x2, y); ctx.stroke();
      });
      break;
    case 8:
      ctx.strokeStyle = "rgba(255, 251, 248, 0.88)"; ctx.lineWidth = 1.05;
      for (let i = -size; i < size * 2; i += 16) {
        ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + size, size); ctx.stroke();
      }
      ctx.strokeStyle = "rgba(240, 202, 114, 0.84)"; ctx.lineWidth = 0.95;
      for (let i = -size; i < size * 2; i += 16) {
        ctx.beginPath(); ctx.moveTo(i + size, 0); ctx.lineTo(i, size); ctx.stroke();
      }
      break;
    case 9:
      for (let row = 0; row < 4; row++) {
        for (let col = 0; col < 4; col++) {
          const x = col * 16 + (row % 2) * 8 + 4;
          const y = row * 16 + 3;
          const isGold = (row + col) % 2 === 0;
          ctx.strokeStyle = isGold ? "rgba(246, 212, 128, 0.98)" : "rgba(255, 250, 253, 0.92)";
          ctx.lineWidth = isGold ? 1.55 : 1.3;
          ctx.beginPath(); ctx.moveTo(x + 3.5, y); ctx.lineTo(x, y + 8.5); ctx.stroke();
        }
      }
      break;
    case 10:
      ctx.strokeStyle = "rgba(255, 249, 242, 0.92)"; ctx.lineWidth = 1.4;
      for (let y = 16; y < size + 16; y += 32) {
        ctx.beginPath();
        for (let x = -16; x <= size + 16; x += 16) {
          const py = (x / 16) % 2 === 0 ? y - 4.5 : y + 4.0;
          if (x === -16) ctx.moveTo(x, py); else ctx.lineTo(x, py);
        }
        ctx.stroke();
      }
      ctx.fillStyle = "rgba(250, 216, 124, 1.0)";
      [[16, 32], [48, 8], [48, 56]].forEach(([sx, sy]) => {
        ctx.beginPath();
        ctx.moveTo(sx, sy - 4.8); ctx.lineTo(sx + 1.3, sy - 1.3); ctx.lineTo(sx + 4.8, sy);
        ctx.lineTo(sx + 1.3, sy + 1.3); ctx.lineTo(sx, sy + 4.8); ctx.lineTo(sx - 1.3, sy + 1.3);
        ctx.lineTo(sx - 4.8, sy); ctx.lineTo(sx - 1.3, sy - 1.3);
        ctx.closePath(); ctx.fill();
      });
      break;
    case 11:
      ctx.strokeStyle = "rgba(255, 252, 248, 0.96)"; ctx.lineWidth = 1.65;
      ctx.setLineDash([8, 8]);
      for (let i = -size; i <= size * 2; i += 22) {
        ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + size, size); ctx.stroke();
      }
      ctx.strokeStyle = "rgba(236, 194, 98, 0.92)"; ctx.lineWidth = 1.05;
      ctx.setLineDash([3, 13]);
      for (let i = -size + 11; i <= size * 2; i += 22) {
        ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + size, size); ctx.stroke();
      }
      ctx.setLineDash([]);
      break;
  }

  tileCache.set(classId, c);
  return c;
}

export function drawPatternSwatch(canvas: HTMLCanvasElement, classId: number): void {
  if (EXCLUDED_MASK_IDS.has(classId)) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(18, Math.round((rect.width || canvas.width || 32) * dpr));
  const h = Math.max(18, Math.round((rect.height || canvas.height || 32) * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = SWATCH_BASE[classId] || "#EEDAD0";
  ctx.fillRect(0, 0, w, h);
  const pat = ctx.createPattern(createTile(classId), "repeat");
  if (!pat) return;
  ctx.save();
  const scale = dpr * 0.72;
  ctx.scale(scale, scale);
  ctx.fillStyle = pat;
  ctx.fillRect(0, 0, w / scale + 2, h / scale + 2);
  ctx.restore();
}

export function readMaskData(maskImg: HTMLImageElement): MaskData {
  const w = maskImg.naturalWidth;
  const h = maskImg.naturalHeight;
  const off = makeCanvas(w, h);
  const octx = off.getContext("2d", { willReadFrequently: true })!;
  octx.imageSmoothingEnabled = false;
  octx.drawImage(maskImg, 0, 0, w, h);
  const rgba = octx.getImageData(0, 0, w, h).data;
  const ids = new Uint8Array(w * h);
  const present = new Set<number>();
  for (let i = 0; i < w * h; i++) {
    const cid = rgba[i * 4];
    ids[i] = cid;
    if (!EXCLUDED_MASK_IDS.has(cid)) present.add(cid);
  }
  return { ids, width: w, height: h, present: Array.from(present).sort((a, b) => a - b) };
}

export function renderPatternMaskOverlay(
  targetCanvas: HTMLCanvasElement,
  maskData: MaskData,
  options: { opacity?: number; spotlightId?: number | null; visible?: boolean }
): void {
  const { opacity = 0.72, spotlightId = null, visible = true } = options;
  const { ids, width, height, present } = maskData;
  if (targetCanvas.width !== width || targetCanvas.height !== height) {
    targetCanvas.width = width;
    targetCanvas.height = height;
  }
  const ctx = targetCanvas.getContext("2d")!;
  ctx.clearRect(0, 0, width, height);
  if (!visible || present.length === 0) return;

  const featherPx = Math.max(3, Math.min(11, Math.round(Math.min(width, height) * 0.013)));
  const rawCanvas = makeCanvas(width, height);
  const rctx = rawCanvas.getContext("2d")!;
  const alphaImg = rctx.createImageData(width, height);
  const adata = alphaImg.data;
  const softCanvas = makeCanvas(width, height);
  const sctx = softCanvas.getContext("2d")!;
  const supportsFilter: boolean = "filter" in sctx;
  const workCanvas = makeCanvas(width, height);
  const wctx = workCanvas.getContext("2d")!;
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

  for (const cid of present) {
    if (EXCLUDED_MASK_IDS.has(cid)) continue;
    const isSpot = spotlightId === null || spotlightId === cid;
    const isHighlighted = spotlightId === cid;
    const baseVeilAlpha = clamp(opacity * (isHighlighted ? 0.42 : 0.34), 0.08, 0.44);
    const veilAlpha = isSpot ? baseVeilAlpha : baseVeilAlpha * 0.14;
    const basePatAlpha = clamp(0.45 + opacity * 0.65, 0.35, 1.0);
    const patAlpha = isSpot ? basePatAlpha : basePatAlpha * 0.16;

    for (let i = 0; i < ids.length; i++) {
      adata[i * 4 + 3] = ids[i] === cid ? 255 : 0;
    }
    rctx.putImageData(alphaImg, 0, 0);

    sctx.clearRect(0, 0, width, height);
    if (supportsFilter) {
      sctx.filter = `blur(${featherPx}px)`;
      sctx.drawImage(rawCanvas, 0, 0);
      sctx.filter = "none";
    } else {
      sctx.drawImage(rawCanvas, 0, 0);
    }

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

    wctx.globalCompositeOperation = "source-over";
    wctx.clearRect(0, 0, width, height);
    wctx.drawImage(softCanvas, 0, 0);
    wctx.globalCompositeOperation = "source-in";
    const pat = wctx.createPattern(createTile(cid), "repeat");
    if (pat) {
      wctx.fillStyle = pat;
      wctx.fillRect(0, 0, width, height);
    }
    ctx.save();
    ctx.globalAlpha = patAlpha;
    ctx.drawImage(workCanvas, 0, 0);
    ctx.restore();
  }
}

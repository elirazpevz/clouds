/**
 * Aurelia Skies — Living Circadian Sky & Soft Drifting Clouds Backdrop
 *
 * Smoothly shifts across 24 hours with elongated ~3-hour Sunrise (05:00–08:00)
 * and Sunset (16:30–19:30) windows bathed in pink, peach, lavender, and gold;
 * a happy light-blue & white Midday (08:00–16:30); and a serene purple & gray
 * Night (19:30–05:00) with gentle twinkling stars and ultra-slow drifting clouds.
 */

window.AureliaSky = (function () {
  "use strict";

  // Smooth 24-hour palette keyframes
  const KEYFRAMES = [
    {
      hour: 0.0,
      sky: ["#1E1A2D", "#2E2842", "#443D58", "#59526A"],
      cloudTop: "#9B91B0",
      cloudBase: "#4D4660",
      cloudRim: "#9B91B0",
      rimAlpha: 0.0,
      cloudBodyBoost: 1.0,
      rimBiasX: 0.0,
      cloudAlpha: 0.56,
      glowColor: "#CFC5E4",
      glowAlpha: 0.14,
      starAlpha: 0.85,
      nightFactor: 1.0,
    },
    {
      hour: 4.5,
      sky: ["#221D34", "#342C4A", "#4D4463", "#675C78"],
      cloudTop: "#A699B8",
      cloudBase: "#564D6B",
      cloudRim: "#A699B8",
      rimAlpha: 0.0,
      cloudBodyBoost: 1.0,
      rimBiasX: 0.0,
      cloudAlpha: 0.55,
      glowColor: "#DBCFE8",
      glowAlpha: 0.18,
      starAlpha: 0.70,
      nightFactor: 0.95,
    },
    {
      hour: 5.3,
      sky: ["#5B5884", "#A884A6", "#E8B2C2", "#F9D1B8"],
      cloudTop: "#FAD3CE",
      cloudBase: "#7D5A7E",
      cloudRim: "#FFCE99",
      rimAlpha: 0.58,
      cloudBodyBoost: 1.28,
      rimBiasX: -0.18,
      cloudAlpha: 0.88,
      glowColor: "#FBD5B8",
      glowAlpha: 0.34,
      starAlpha: 0.16,
      nightFactor: 0.35,
    },
    {
      hour: 6.5,
      sky: ["#DCCBE9", "#F8C9D6", "#FCD7BE", "#FDE6B4"],
      cloudTop: "#FFE8D4",
      cloudBase: "#BD7A95",
      cloudRim: "#FFD785",
      rimAlpha: 0.78,
      cloudBodyBoost: 1.38,
      rimBiasX: -0.16,
      cloudAlpha: 0.94,
      glowColor: "#FFE8A8",
      glowAlpha: 0.50,
      starAlpha: 0.0,
      nightFactor: 0.0,
    },
    {
      hour: 7.6,
      sky: ["#C6E2F7", "#E6E8F2", "#F7E3DC", "#FCF0D2"],
      cloudTop: "#FFF7EC",
      cloudBase: "#C5B3C9",
      cloudRim: "#FFE6AD",
      rimAlpha: 0.45,
      cloudBodyBoost: 1.34,
      rimBiasX: -0.10,
      cloudAlpha: 0.92,
      glowColor: "#FFF0C2",
      glowAlpha: 0.38,
      starAlpha: 0.0,
      nightFactor: 0.0,
    },
    {
      hour: 8.3,
      sky: ["#92CEF9", "#BBE1FD", "#DFF1FE", "#F7FCFF"],
      cloudTop: "#FFFFFF",
      cloudBase: "#BDD7EC",
      cloudRim: "#FFFFFF",
      rimAlpha: 0.25,
      cloudBodyBoost: 1.38,
      rimBiasX: 0.0,
      cloudAlpha: 0.96,
      glowColor: "#FFFBE6",
      glowAlpha: 0.34,
      starAlpha: 0.0,
      nightFactor: 0.0,
    },
    {
      hour: 12.5,
      sky: ["#82C5F8", "#AEDAFD", "#D6EEFE", "#F6FBFF"],
      cloudTop: "#FFFFFF",
      cloudBase: "#B6D2EA",
      cloudRim: "#FFFFFF",
      rimAlpha: 0.30,
      cloudBodyBoost: 1.45,
      rimBiasX: 0.0,
      cloudAlpha: 0.98,
      glowColor: "#FFFFF2",
      glowAlpha: 0.40,
      starAlpha: 0.0,
      nightFactor: 0.0,
    },
    {
      hour: 16.0,
      sky: ["#9ECFF8", "#C8E4FC", "#F1E9E6", "#FCE5C8"],
      cloudTop: "#FFFDF9",
      cloudBase: "#C7C3D8",
      cloudRim: "#FFE7B8",
      rimAlpha: 0.32,
      cloudBodyBoost: 1.32,
      rimBiasX: 0.08,
      cloudAlpha: 0.94,
      glowColor: "#FFEFC4",
      glowAlpha: 0.38,
      starAlpha: 0.0,
      nightFactor: 0.0,
    },
    {
      hour: 16.8,
      sky: ["#C9D5EE", "#F6D0D2", "#FCDAB8", "#FDE4AE"],
      cloudTop: "#FFEEDB",
      cloudBase: "#BA869E",
      cloudRim: "#FFD982",
      rimAlpha: 0.72,
      cloudBodyBoost: 1.36,
      rimBiasX: 0.14,
      cloudAlpha: 0.94,
      glowColor: "#FFE49E",
      glowAlpha: 0.48,
      starAlpha: 0.0,
      nightFactor: 0.0,
    },
    {
      hour: 17.9,
      sky: ["#D4C2E6", "#F5BACB", "#FABFA9", "#FCE0A6"],
      cloudTop: "#FFE1C8",
      cloudBase: "#9E5E84",
      cloudRim: "#FFCC70",
      rimAlpha: 0.86,
      cloudBodyBoost: 1.42,
      rimBiasX: 0.18,
      cloudAlpha: 0.96,
      glowColor: "#FFE299",
      glowAlpha: 0.56,
      starAlpha: 0.0,
      nightFactor: 0.0,
    },
    {
      hour: 19.1,
      sky: ["#685A87", "#B386A5", "#E2B2A2", "#887496"],
      cloudTop: "#E8B7BA",
      cloudBase: "#5A446E",
      cloudRim: "#F5AC84",
      rimAlpha: 0.56,
      cloudBodyBoost: 1.22,
      rimBiasX: 0.16,
      cloudAlpha: 0.84,
      glowColor: "#F5C0A0",
      glowAlpha: 0.32,
      starAlpha: 0.22,
      nightFactor: 0.45,
    },
    {
      hour: 20.2,
      sky: ["#302944", "#433B59", "#5A516E", "#6D647D"],
      cloudTop: "#A499B5",
      cloudBase: "#534B67",
      cloudRim: "#A499B5",
      rimAlpha: 0.0,
      cloudBodyBoost: 1.0,
      rimBiasX: 0.0,
      cloudAlpha: 0.58,
      glowColor: "#D3C8E6",
      glowAlpha: 0.16,
      starAlpha: 0.72,
      nightFactor: 0.90,
    },
    {
      hour: 24.0,
      sky: ["#1E1A2D", "#2E2842", "#443D58", "#59526A"],
      cloudTop: "#9B91B0",
      cloudBase: "#4D4660",
      cloudRim: "#9B91B0",
      rimAlpha: 0.0,
      cloudBodyBoost: 1.0,
      rimBiasX: 0.0,
      cloudAlpha: 0.56,
      glowColor: "#CFC5E4",
      glowAlpha: 0.14,
      starAlpha: 0.85,
      nightFactor: 1.0,
    },
  ];

  // Color helpers
  function hexToRgb(hex) {
    const clean = hex.replace("#", "");
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function smoothstep(t) {
    return t * t * (3 - 2 * t);
  }

  function lerpRgb(c1, c2, t) {
    return [
      Math.round(lerp(c1[0], c2[0], t)),
      Math.round(lerp(c1[1], c2[1], t)),
      Math.round(lerp(c1[2], c2[2], t)),
    ];
  }

  function rgbCss(rgb, a = 1) {
    if (a >= 0.999) return `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
    return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${a.toFixed(3)})`;
  }

  function getPhaseInfo(hour) {
    const h = ((hour % 24) + 24) % 24;
    if (h >= 5.0 && h < 8.0) return { phase: "sunrise", label: "Sunrise", icon: "🌅" };
    if (h >= 8.0 && h < 16.5) return { phase: "midday", label: "Midday", icon: "☀" };
    if (h >= 16.5 && h < 19.5) return { phase: "sunset", label: "Sunset", icon: "🌇" };
    return { phase: "night", label: "Night", icon: "☾" };
  }

  function samplePalette(hour) {
    const h = ((hour % 24) + 24) % 24;
    let a = KEYFRAMES[0];
    let b = KEYFRAMES[KEYFRAMES.length - 1];
    for (let i = 0; i < KEYFRAMES.length - 1; i++) {
      if (h >= KEYFRAMES[i].hour && h <= KEYFRAMES[i + 1].hour) {
        a = KEYFRAMES[i];
        b = KEYFRAMES[i + 1];
        break;
      }
    }
    const span = Math.max(0.0001, b.hour - a.hour);
    const t = smoothstep((h - a.hour) / span);

    return {
      sky: a.sky.map((col, idx) => lerpRgb(hexToRgb(col), hexToRgb(b.sky[idx]), t)),
      cloudTop: lerpRgb(hexToRgb(a.cloudTop), hexToRgb(b.cloudTop), t),
      cloudBase: lerpRgb(hexToRgb(a.cloudBase), hexToRgb(b.cloudBase), t),
      cloudRim: lerpRgb(hexToRgb(a.cloudRim), hexToRgb(b.cloudRim), t),
      rimAlpha: lerp(a.rimAlpha, b.rimAlpha, t),
      cloudBodyBoost: lerp(a.cloudBodyBoost, b.cloudBodyBoost, t),
      rimBiasX: lerp(a.rimBiasX, b.rimBiasX, t),
      cloudAlpha: lerp(a.cloudAlpha, b.cloudAlpha, t),
      glowColor: lerpRgb(hexToRgb(a.glowColor), hexToRgb(b.glowColor), t),
      glowAlpha: lerp(a.glowAlpha, b.glowAlpha, t),
      starAlpha: lerp(a.starAlpha, b.starAlpha, t),
      nightFactor: lerp(a.nightFactor, b.nightFactor, t),
    };
  }

  function formatHour(hour) {
    const h = ((hour % 24) + 24) % 24;
    let hh = Math.floor(h);
    let mm = Math.round((h - hh) * 60);
    if (mm === 60) {
      mm = 0;
      hh = (hh + 1) % 24;
    }
    return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
  }

  function paletteDelta(p1, p2) {
    if (!p1 || !p2) return 999;
    let d = Math.abs(p1.cloudAlpha - p2.cloudAlpha) * 100 + Math.abs(p1.rimAlpha - p2.rimAlpha) * 100;
    for (let i = 0; i < 3; i++) {
      d += Math.abs(p1.cloudTop[i] - p2.cloudTop[i]);
      d += Math.abs(p1.cloudBase[i] - p2.cloudBase[i]);
      d += Math.abs(p1.cloudRim[i] - p2.cloudRim[i]);
    }
    return d;
  }

  // Deterministic seeded PRNG for cloud silhouettes and stars
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Runtime state
  let canvas = null;
  let ctx = null;
  let rafId = null;
  let viewW = 1280;
  let viewH = 720;
  let dpr = 1;
  let manualHour = null;
  let onUpdateCb = null;
  let lastTimeMs = 0;
  let lastThemeHour = -1;
  let lastBakePalette = null;
  let lastUiNotifyMs = 0;
  let elapsedSec = 0;

  let clouds = [];
  let stars = [];

  function generateClouds() {
    const rng = mulberry32(20261225);
    clouds = [];

    // 3 parallax layers: far wispy deck, mid billowy cumulus, foreground soft puffs
    const layers = [
      { count: 5, minW: 340, maxW: 520, minH: 96, maxH: 138, minSpeed: 1.7, maxSpeed: 2.6, yMin: 0.04, yMax: 0.34, alphaMult: 0.52 },
      { count: 6, minW: 260, maxW: 430, minH: 88, maxH: 132, minSpeed: 2.9, maxSpeed: 4.3, yMin: 0.14, yMax: 0.62, alphaMult: 0.72 },
      { count: 4, minW: 310, maxW: 500, minH: 108, maxH: 158, minSpeed: 4.4, maxSpeed: 6.2, yMin: 0.48, yMax: 0.86, alphaMult: 0.58 },
    ];

    layers.forEach((layer, layerIdx) => {
      for (let i = 0; i < layer.count; i++) {
        const w = lerp(layer.minW, layer.maxW, rng());
        const h = lerp(layer.minH, layer.maxH, rng());
        const puffCount = 8 + Math.floor(rng() * 4);
        const puffs = [];

        for (let p = 0; p < puffCount; p++) {
          const u = p / Math.max(1, puffCount - 1); // spread horizontally
          const edgeFade = Math.sin(u * Math.PI);
          const rx = w * lerp(0.11, 0.21, rng());
          const ry = h * lerp(0.24, 0.48, 0.4 + 0.6 * edgeFade) * (0.8 + rng() * 0.35);
          const cx = w * lerp(0.18, 0.82, u) + (rng() - 0.5) * w * 0.08;
          // Gently flat-bottomed, domed crown
          const cy = h * lerp(0.62, 0.42, edgeFade) + (rng() - 0.5) * h * 0.14;
          puffs.push({
            cx,
            cy,
            rx,
            ry,
            alpha: lerp(0.32, 0.62, 0.35 + 0.65 * edgeFade),
            isTop: cy < h * 0.56,
          });
        }

        // Distribute evenly across horizontal span with slight jitter
        const baseFrac = (i + rng() * 0.65) / layer.count;
        clouds.push({
          layerIdx,
          w,
          h,
          x: baseFrac * (viewW + w) - w * 0.5,
          yFrac: lerp(layer.yMin, layer.yMax, rng()),
          speed: lerp(layer.minSpeed, layer.maxSpeed, rng()),
          bobAmp: lerp(1.5, 4.2, rng()),
          bobFreq: lerp(0.08, 0.18, rng()),
          bobPhase: rng() * Math.PI * 2,
          alphaMult: layer.alphaMult,
          puffs,
          sprite: document.createElement("canvas"),
        });
      }
    });
  }

  function generateStars() {
    const rng = mulberry32(99173);
    stars = [];
    for (let i = 0; i < 68; i++) {
      stars.push({
        xFrac: rng(),
        yFrac: rng() * 0.68,
        r: lerp(0.6, 1.8, rng() * rng()),
        phase: rng() * Math.PI * 2,
        speed: lerp(0.6, 1.9, rng()),
        baseAlpha: lerp(0.35, 0.95, rng()),
      });
    }
  }

  function bakeCloudSprites(pal) {
    const bodyBoost = pal.cloudBodyBoost || 1.0;
    const rimAlpha = pal.rimAlpha || 0.0;
    const rimBiasX = pal.rimBiasX || 0.0;

    clouds.forEach((cloud) => {
      const pad = 40;
      const sw = Math.ceil(cloud.w + pad * 2);
      const sh = Math.ceil(cloud.h + pad * 2);
      const sp = cloud.sprite;
      if (sp.width !== sw || sp.height !== sh) {
        sp.width = sw;
        sp.height = sh;
      }
      const sctx = sp.getContext("2d");
      sctx.clearRect(0, 0, sw, sh);

      // 1. Directional golden/luminous rim glow halo (sunrise & sunset magic)
      if (rimAlpha > 0.02) {
        cloud.puffs.forEach((p) => {
          sctx.save();
          sctx.translate(
            p.cx + pad + rimBiasX * p.rx * 0.9,
            p.cy + pad + p.ry * 0.16
          );
          sctx.scale(1, (p.ry * 1.12) / (p.rx * 1.16));
          const rad = p.rx * 1.16;
          const a = Math.min(0.68, p.alpha * rimAlpha * 0.56);
          const grad = sctx.createRadialGradient(0, 0, rad * 0.15, 0, 0, rad);
          grad.addColorStop(0, rgbCss(pal.cloudRim, a));
          grad.addColorStop(0.58, rgbCss(pal.cloudRim, a * 0.42));
          grad.addColorStop(1, rgbCss(pal.cloudRim, 0));
          sctx.fillStyle = grad;
          sctx.beginPath();
          sctx.arc(0, 0, rad, 0, Math.PI * 2);
          sctx.fill();
          sctx.restore();
        });
      }

      // 2. Sculptural shadow belly puffs (gives sunset/sunrise depth & midday volume)
      cloud.puffs.forEach((p) => {
        sctx.save();
        sctx.translate(p.cx + pad - rimBiasX * p.rx * 0.18, p.cy + pad + p.ry * 0.22);
        sctx.scale(1, p.ry / p.rx);
        const a0 = Math.min(0.92, p.alpha * 0.72 * bodyBoost);
        const grad = sctx.createRadialGradient(0, 0, p.rx * 0.08, 0, 0, p.rx * 1.02);
        grad.addColorStop(0, rgbCss(pal.cloudBase, a0));
        grad.addColorStop(0.56, rgbCss(pal.cloudBase, a0 * 0.46));
        grad.addColorStop(1, rgbCss(pal.cloudBase, 0));
        sctx.fillStyle = grad;
        sctx.beginPath();
        sctx.arc(0, 0, p.rx * 1.02, 0, Math.PI * 2);
        sctx.fill();
        sctx.restore();
      });

      // 3. Luminous crown puffs on top
      cloud.puffs.forEach((p) => {
        const lift = p.isTop ? -p.ry * 0.15 : -p.ry * 0.04;
        sctx.save();
        sctx.translate(p.cx + pad + rimBiasX * p.rx * 0.15, p.cy + pad + lift);
        sctx.scale(1, p.ry / p.rx);
        const a0 = Math.min(0.96, p.alpha * 0.94 * bodyBoost);
        const grad = sctx.createRadialGradient(0, -p.rx * 0.14, p.rx * 0.06, 0, 0, p.rx * 0.96);
        grad.addColorStop(0, rgbCss(pal.cloudTop, a0));
        grad.addColorStop(0.54, rgbCss(pal.cloudTop, a0 * 0.54));
        grad.addColorStop(1, rgbCss(pal.cloudTop, 0));
        sctx.fillStyle = grad;
        sctx.beginPath();
        sctx.arc(0, 0, p.rx * 0.96, 0, Math.PI * 2);
        sctx.fill();
        sctx.restore();
      });

      // 4. Delicate warm under-rim kiss along sunlit lower edge during golden hours
      if (rimAlpha > 0.35) {
        cloud.puffs.forEach((p) => {
          sctx.save();
          sctx.translate(p.cx + pad + rimBiasX * p.rx * 0.32, p.cy + pad + p.ry * 0.34);
          sctx.scale(1, (p.ry * 0.52) / (p.rx * 0.88));
          const rad = p.rx * 0.88;
          const a = Math.min(0.62, p.alpha * rimAlpha * 0.46);
          const grad = sctx.createRadialGradient(0, 0, rad * 0.05, 0, 0, rad);
          grad.addColorStop(0, rgbCss(pal.cloudRim, a));
          grad.addColorStop(0.6, rgbCss(pal.cloudRim, a * 0.3));
          grad.addColorStop(1, rgbCss(pal.cloudRim, 0));
          sctx.fillStyle = grad;
          sctx.beginPath();
          sctx.arc(0, 0, rad, 0, Math.PI * 2);
          sctx.fill();
          sctx.restore();
        });
      }
    });
    lastBakePalette = pal;
  }

  function applyThemeVars(hour, pal) {
    const root = document.documentElement;
    const { phase } = getPhaseInfo(hour);
    root.dataset.skyPhase = phase;
    root.dataset.skyDark = pal.nightFactor >= 0.55 ? "true" : "false";
    lastThemeHour = hour;
  }

  function currentHour() {
    if (manualHour !== null) return manualHour;
    const now = new Date();
    return now.getHours() + now.getMinutes() / 60 + now.getSeconds() / 3600;
  }

  function resize() {
    if (!canvas) return;
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    viewW = window.innerWidth;
    viewH = window.innerHeight;
    canvas.width = Math.max(1, Math.round(viewW * dpr));
    canvas.height = Math.max(1, Math.round(viewH * dpr));
    canvas.style.width = `${viewW}px`;
    canvas.style.height = `${viewH}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function drawFrame(nowMs) {
    if (!canvas || !ctx) return;
    if (document.hidden) {
      lastTimeMs = nowMs;
      rafId = requestAnimationFrame(drawFrame);
      return;
    }

    const dt = lastTimeMs ? Math.min(0.1, (nowMs - lastTimeMs) / 1000) : 0.016;
    lastTimeMs = nowMs;
    elapsedSec += dt;

    const hour = currentHour();
    const pal = samplePalette(hour);

    if (paletteDelta(pal, lastBakePalette) > 2.2) {
      bakeCloudSprites(pal);
    }
    if (Math.abs(hour - lastThemeHour) > 0.05 || lastThemeHour < 0) {
      applyThemeVars(hour, pal);
    }

    // 1. Multi-stop circadian sky gradient
    const skyGrad = ctx.createLinearGradient(0, 0, 0, viewH);
    skyGrad.addColorStop(0.0, rgbCss(pal.sky[0]));
    skyGrad.addColorStop(0.36, rgbCss(pal.sky[1]));
    skyGrad.addColorStop(0.72, rgbCss(pal.sky[2]));
    skyGrad.addColorStop(1.0, rgbCss(pal.sky[3]));
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, viewW, viewH);

    // 2. Soft celestial glow (sun arc by day, serene moon aura by night)
    const isDayArc = hour >= 4.8 && hour <= 19.6;
    const arcProg = isDayArc ? (hour - 4.8) / (19.6 - 4.8) : ((hour >= 19.6 ? hour - 19.6 : hour + 4.4) / 9.2);
    const glowX = lerp(viewW * 0.14, viewW * 0.86, arcProg);
    const glowY = isDayArc
      ? viewH * (0.80 - Math.sin(arcProg * Math.PI) * 0.62)
      : viewH * (0.28 - Math.sin(arcProg * Math.PI) * 0.12);
    const glowR = Math.max(viewW, viewH) * (isDayArc ? 0.44 : 0.28);

    const glow = ctx.createRadialGradient(glowX, glowY, 0, glowX, glowY, glowR);
    glow.addColorStop(0, rgbCss(pal.glowColor, pal.glowAlpha));
    glow.addColorStop(0.45, rgbCss(pal.glowColor, pal.glowAlpha * 0.34));
    glow.addColorStop(1, rgbCss(pal.glowColor, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, viewW, viewH);

    // 3. Delicate twinkling stars during dusk & purple-gray night
    if (pal.starAlpha > 0.02) {
      stars.forEach((s) => {
        const twinkle = 0.58 + 0.42 * Math.sin(elapsedSec * s.speed + s.phase);
        const a = pal.starAlpha * s.baseAlpha * twinkle;
        ctx.fillStyle = `rgba(255, 250, 244, ${a.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(s.xFrac * viewW, s.yFrac * viewH, s.r, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    // 4. Soft painterly slowly drifting clouds
    clouds.forEach((cloud) => {
      cloud.x += cloud.speed * dt;
      const wrapRight = viewW + 40;
      if (cloud.x > wrapRight) {
        cloud.x = -cloud.sprite.width - 20;
      }
      const bobY = Math.sin(elapsedSec * cloud.bobFreq + cloud.bobPhase) * cloud.bobAmp;
      const drawY = cloud.yFrac * viewH - cloud.sprite.height * 0.5 + bobY;

      ctx.save();
      const dayLift = 0.16 * (1 - pal.nightFactor);
      ctx.globalAlpha = Math.min(1.0, pal.cloudAlpha * (cloud.alphaMult + dayLift));
      ctx.drawImage(cloud.sprite, cloud.x, drawY);
      ctx.restore();
    });

    if (onUpdateCb && nowMs - lastUiNotifyMs > 800) {
      lastUiNotifyMs = nowMs;
      onUpdateCb(getState());
    }

    rafId = requestAnimationFrame(drawFrame);
  }

  function getState() {
    const hour = currentHour();
    const info = getPhaseInfo(hour);
    const pal = samplePalette(hour);
    return {
      hour,
      formattedTime: formatHour(hour),
      isLive: manualHour === null,
      phase: info.phase,
      label: info.label,
      icon: info.icon,
      nightFactor: pal.nightFactor,
    };
  }

  function setManualHour(hourOrNull) {
    if (hourOrNull === null || hourOrNull === undefined || Number.isNaN(Number(hourOrNull))) {
      manualHour = null;
    } else {
      manualHour = ((Number(hourOrNull) % 24) + 24) % 24;
    }
    const pal = samplePalette(currentHour());
    bakeCloudSprites(pal);
    applyThemeVars(currentHour(), pal);
    if (onUpdateCb) onUpdateCb(getState());
  }

  function init(canvasEl, onUpdate) {
    if (!canvasEl) return;
    canvas = canvasEl;
    ctx = canvas.getContext("2d");
    onUpdateCb = onUpdate || null;
    resize();
    generateClouds();
    generateStars();
    const pal = samplePalette(currentHour());
    bakeCloudSprites(pal);
    applyThemeVars(currentHour(), pal);
    if (onUpdateCb) onUpdateCb(getState());

    window.addEventListener("resize", resize);
    if (rafId) cancelAnimationFrame(rafId);
    lastTimeMs = 0;
    rafId = requestAnimationFrame(drawFrame);
  }

  return {
    init,
    setManualHour,
    getState,
    getPhaseInfo,
    samplePalette,
    formatHour,
  };
})();

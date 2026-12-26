import { randomUUID } from "node:crypto";
import path from "node:path";
import exifr from "exifr";
import { Hono } from "hono";
import { cors } from "hono/cors";
import sharp from "sharp";
import { z } from "zod";
import { CLOUD_BY_ID, CLOUD_CATALOG, COLOR_MOODS, EXCLUDED_MASK_IDS } from "./cloudCatalog.js";
import { getFeedbackRepo, type FeedbackStatus } from "./db/feedbackRepo.js";
import { getPhotoRepo } from "./db/index.js";
import { getObservatoryRepo } from "./db/observatoryRepo.js";
import type { BugReportRecord, PhotoFlagRecord, PhotoRecord } from "./db/schema.js";
import {
  getAuthMode,
  isAdminUser,
  listClerkUserCreatedTimestamps,
  requireAdmin,
  requireAuth,
  type AppVariables,
} from "./middleware/auth.js";
import {
  ALL_LEVELS,
  LEVEL_BY_ID,
  buildObservatoryState,
  generateEndlessQuestion,
  generateLevelSession,
  getDeckCardById,
} from "./observatoryCurriculum.js";
import { analyzeWithHfSpace, isHfConfigured } from "./services/hfClient.js";
import { getMediaStorage } from "./services/storage.js";

const MAX_EDGE = 1600;
const THUMB_EDGE = 640;

const patchSchema = z.object({
  title: z.string().min(1).max(160).optional(),
  captured_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

const reanalyzeSchema = z.object({
  threshold: z.number().min(0.15).max(0.85).optional(),
});

function serializePhoto(row: PhotoRecord, includeGuide = false) {
  const clouds = includeGuide
    ? row.clouds.map((c) => ({
        ...c,
        guide: CLOUD_BY_ID.get(c.taxonomy_id) ?? null,
      }))
    : row.clouds;

  return {
    id: row.id,
    title: row.title,
    original_filename: row.originalFilename,
    captured_date: row.capturedDate,
    uploaded_at: row.uploadedAt,
    width: row.width,
    height: row.height,
    color_mood: row.colorMood,
    color_mood_label: row.colorMoodLabel,
    color_mood_hex: row.colorMoodHex,
    dominant_hue: row.dominantHue,
    warmth: row.warmth,
    palette: row.palette,
    primary_cloud_id: row.primaryCloudId,
    primary_cloud_code: row.primaryCloudCode,
    total_cloud_cover: row.totalCloudCover,
    clouds,
    global_top3: row.globalTop3,
    engine_mode: row.engineMode,
    image_url: `/api/media/${row.id}/original`,
    thumb_url: `/api/media/${row.id}/thumb`,
    mask_url: `/api/media/${row.id}/mask`,
  };
}

function titleFromFilename(filename: string): string {
  const stem = path.parse(filename).name.replace(/[_-]+/g, " ").trim();
  if (!stem) return "Untitled Sky";
  return stem === stem.toLowerCase()
    ? stem.replace(/\b\w/g, (ch) => ch.toUpperCase())
    : stem;
}

async function extractCaptureDate(raw: Buffer): Promise<string> {
  try {
    const parsed = await exifr.parse(raw, ["DateTimeOriginal", "CreateDate", "ModifyDate"]);
    const dt = parsed?.DateTimeOriginal ?? parsed?.CreateDate ?? parsed?.ModifyDate;
    if (dt instanceof Date && !Number.isNaN(dt.getTime())) {
      return dt.toISOString().slice(0, 10);
    }
  } catch {
    // Fallback to today
  }
  return new Date().toISOString().slice(0, 10);
}

export const app = new Hono<{ Variables: AppVariables }>();

app.use("/api/*", cors());

app.get("/api/health", (c) => {
  return c.json({
    status: "ok",
    db_mode: getPhotoRepo().mode,
    storage_mode: getMediaStorage().mode,
    auth_mode: getAuthMode(),
    hf_space_configured: isHfConfigured(),
  });
});

app.get("/api/catalog", (c) => {
  return c.json({
    clouds: CLOUD_CATALOG,
    color_moods: COLOR_MOODS,
    excluded_mask_ids: EXCLUDED_MASK_IDS,
  });
});

// Media proxy (same-origin so <canvas> getImageData never hits CORS taint!)
app.get("/api/media/:id/:kind", async (c) => {
  const id = c.req.param("id");
  const kind = c.req.param("kind");
  if (!["original", "thumb", "mask"].includes(kind)) {
    return c.json({ error: "Invalid media kind" }, 400);
  }

  const row = await getPhotoRepo().getByIdAnyOwner(id);
  if (!row) return c.json({ error: "Not found" }, 404);

  const key = kind === "original" ? row.imageKey : kind === "thumb" ? row.thumbKey : row.maskKey;
  const buf = await getMediaStorage().getObject(key);
  if (!buf) return c.json({ error: "Object missing in storage" }, 404);

  const contentType = kind === "mask" ? "image/png" : "image/jpeg";
  const cacheControl =
    kind === "mask" ? "no-store, max-age=0" : "public, max-age=86400, immutable";

  return new Response(new Uint8Array(buf), {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Cache-Control": cacheControl,
    },
  });
});

// Protected per-user endpoints
app.get("/api/photos", requireAuth, async (c) => {
  const userId = c.get("userId");
  const cloudCodes = (c.req.query("cloud") || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const moodKeys = (c.req.query("color_mood") || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const q = c.req.query("q")?.trim().toLowerCase() || "";

  const allRows = await getPhotoRepo().listByUser(userId);
  const filtered = allRows.filter((row) => {
    if (cloudCodes.length > 0 && !row.clouds.some((cl) => cloudCodes.includes(cl.code))) return false;
    if (moodKeys.length > 0 && !moodKeys.includes(row.colorMood)) return false;
    if (q) {
      const hay = [
        row.title,
        row.colorMoodLabel,
        row.capturedDate,
        ...row.clouds.map((cl) => `${cl.code} ${cl.name}`),
      ]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return c.json({
    count: filtered.length,
    total_in_library: allRows.length,
    photos: filtered.map((r) => serializePhoto(r, false)),
  });
});

app.post("/api/photos/upload", requireAuth, async (c) => {
  const userId = c.get("userId");
  const form = await c.req.parseBody({ all: true });
  const rawFiles = form["files"];
  const fileList = (Array.isArray(rawFiles) ? rawFiles : rawFiles ? [rawFiles] : []).filter(
    (item): item is File => item instanceof File
  );
  if (fileList.length === 0) {
    return c.json({ error: "No image files provided." }, 400);
  }
  const explicitDate =
    typeof form["captured_date"] === "string" && /^\d{4}-\d{2}-\d{2}$/.test(form["captured_date"])
      ? form["captured_date"]
      : null;
  const deferAnalysis = c.req.query("defer_analysis") === "1" || form["defer_analysis"] === "1";

  const repo = getPhotoRepo();
  const storage = getMediaStorage();
  const created = [];
  const errors: { filename: string; error: string }[] = [];

  for (const file of fileList) {
    try {
      const rawBuf = Buffer.from(await file.arrayBuffer());
      const capturedDate = explicitDate ?? (await extractCaptureDate(rawBuf));

      const oriented = sharp(rawBuf).rotate();
      const origBuf = await oriented
        .clone()
        .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: "inside", withoutEnlargement: true })
        .jpeg({ quality: 92, mozjpeg: true })
        .toBuffer();
      const meta = await sharp(origBuf).metadata();
      const w = meta.width ?? 0;
      const h = meta.height ?? 0;

      const thumbBuf = await oriented
        .clone()
        .resize({ width: THUMB_EDGE, height: THUMB_EDGE, fit: "inside", withoutEnlargement: true })
        .jpeg({ quality: 85 })
        .toBuffer();

      const id = randomUUID().replace(/-/g, "").slice(0, 12);
      const imageKey = `users/${userId}/originals/${id}.jpg`;
      const thumbKey = `users/${userId}/thumbs/${id}.jpg`;
      const maskKey = `users/${userId}/masks/${id}.png`;

      if (deferAnalysis) {
        await Promise.all([
          storage.putObject(imageKey, origBuf, "image/jpeg"),
          storage.putObject(thumbKey, thumbBuf, "image/jpeg"),
        ]);

        const row = await repo.insert({
          id,
          userId,
          title: titleFromFilename(file.name),
          originalFilename: file.name,
          capturedDate,
          uploadedAt: new Date().toISOString(),
          width: w,
          height: h,
          colorMood: "pending",
          colorMoodLabel: "Analyzing…",
          colorMoodHex: "#E5C683",
          dominantHue: 0,
          warmth: 0,
          palette: [],
          primaryCloudId: null,
          primaryCloudCode: null,
          totalCloudCover: 0,
          clouds: [],
          globalTop3: [],
          engineMode: "pending",
          imageKey,
          thumbKey,
          maskKey,
        });

        created.push(serializePhoto(row, true));
        continue;
      }

      const analysis = await analyzeWithHfSpace(origBuf, "image/jpeg", 0.5);

      await Promise.all([
        storage.putObject(imageKey, origBuf, "image/jpeg"),
        storage.putObject(thumbKey, thumbBuf, "image/jpeg"),
        storage.putObject(maskKey, analysis.maskBuffer, "image/png"),
      ]);

      const row = await repo.insert({
        id,
        userId,
        title: titleFromFilename(file.name),
        originalFilename: file.name,
        capturedDate,
        uploadedAt: new Date().toISOString(),
        width: w || analysis.width,
        height: h || analysis.height,
        colorMood: analysis.color_mood,
        colorMoodLabel: analysis.color_mood_label,
        colorMoodHex: analysis.color_mood_hex,
        dominantHue: analysis.dominant_hue,
        warmth: analysis.warmth,
        palette: analysis.palette,
        primaryCloudId: analysis.primary_cloud_id,
        primaryCloudCode: analysis.primary_cloud_code,
        totalCloudCover: analysis.total_cloud_cover,
        clouds: analysis.clouds,
        globalTop3: analysis.global_top3,
        engineMode: analysis.engine_mode,
        imageKey,
        thumbKey,
        maskKey,
      });

      created.push(serializePhoto(row, true));
    } catch (err) {
      errors.push({
        filename: file.name,
        error: err instanceof Error ? err.message : "Upload failed",
      });
    }
  }

  if (created.length === 0 && errors.length > 0) {
    return c.json({ error: errors[0].error, errors }, 400);
  }
  return c.json({ created, errors });
});

app.get("/api/photos/:id", requireAuth, async (c) => {
  const row = await getPhotoRepo().getById(c.req.param("id")!, c.get("userId"));
  if (!row) return c.json({ error: "Photo not found" }, 404);
  return c.json(serializePhoto(row, true));
});

app.patch("/api/photos/:id", requireAuth, async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "Invalid update payload" }, 400);

  const row = await getPhotoRepo().updateMeta(c.req.param("id")!, c.get("userId"), {
    title: parsed.data.title,
    capturedDate: parsed.data.captured_date,
  });
  if (!row) return c.json({ error: "Photo not found" }, 404);
  return c.json(serializePhoto(row, true));
});

app.post("/api/photos/:id/reanalyze", requireAuth, async (c) => {
  const userId = c.get("userId");
  const id = c.req.param("id")!;
  const body = await c.req.json().catch(() => ({}));
  const parsed = reanalyzeSchema.safeParse(body);
  const threshold = parsed.success && parsed.data.threshold ? parsed.data.threshold : 0.5;

  const repo = getPhotoRepo();
  const storage = getMediaStorage();
  const existing = await repo.getById(id, userId);
  if (!existing) return c.json({ error: "Photo not found" }, 404);

  const origBuf = await storage.getObject(existing.imageKey);
  if (!origBuf) return c.json({ error: "Original image missing from storage" }, 404);

  const analysis = await analyzeWithHfSpace(origBuf, "image/jpeg", threshold);
  await storage.putObject(existing.maskKey, analysis.maskBuffer, "image/png");

  const updated = await repo.updateAnalysis(id, userId, {
    colorMood: analysis.color_mood,
    colorMoodLabel: analysis.color_mood_label,
    colorMoodHex: analysis.color_mood_hex,
    dominantHue: analysis.dominant_hue,
    warmth: analysis.warmth,
    palette: analysis.palette,
    primaryCloudId: analysis.primary_cloud_id,
    primaryCloudCode: analysis.primary_cloud_code,
    totalCloudCover: analysis.total_cloud_cover,
    clouds: analysis.clouds,
    globalTop3: analysis.global_top3,
    engineMode: analysis.engine_mode,
  });
  if (!updated) return c.json({ error: "Photo not found" }, 404);
  return c.json(serializePhoto(updated, true));
});

app.delete("/api/photos/:id", requireAuth, async (c) => {
  const removed = await getPhotoRepo().remove(c.req.param("id")!, c.get("userId"));
  if (!removed) return c.json({ error: "Photo not found" }, 404);
  await getMediaStorage().deleteObjects([removed.imageKey, removed.thumbKey, removed.maskKey]);
  return c.json({ deleted: true, id: removed.id });
});

// ---------------------------------------------------------------------------
// Observatory (Educational Cloud Guessing Journey & Endless Sanctuary)
// ---------------------------------------------------------------------------

const completeLevelSchema = z.object({
  score: z.number().int().min(0).max(20),
  total: z.number().int().min(1).max(20),
  results: z
    .array(
      z.object({
        cloud_id: z.number().int().min(1).max(11),
        correct: z.boolean(),
      })
    )
    .default([]),
});

const endlessAnswerSchema = z.object({
  cloud_id: z.number().int().min(1).max(11),
  correct: z.boolean(),
});

app.get("/api/observatory/image/:cardId", async (c) => {
  const card = getDeckCardById(c.req.param("cardId"));
  if (!card) return c.json({ error: "Card not found" }, 404);

  const buf = await getMediaStorage().getObject(card.key);
  if (!buf) return c.json({ error: "Card image missing in storage" }, 404);

  return new Response(new Uint8Array(buf), {
    status: 200,
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
});

app.get("/api/observatory/state", requireAuth, async (c) => {
  const progress = await getObservatoryRepo().getByUser(c.get("userId"));
  return c.json(buildObservatoryState(progress));
});

app.post("/api/observatory/levels/:levelId/session", requireAuth, async (c) => {
  const levelId = c.req.param("levelId")!;
  const level = LEVEL_BY_ID.get(levelId);
  if (!level) return c.json({ error: "Level not found" }, 404);

  const progress = await getObservatoryRepo().getByUser(c.get("userId"));
  const state = buildObservatoryState(progress);
  const flatLevel = state.chapters.flatMap((ch) => ch.levels).find((l) => l.id === levelId);
  if (!flatLevel?.unlocked) {
    return c.json({ error: "Complete the previous level first to unlock this horizon." }, 403);
  }

  const session = generateLevelSession(levelId);
  if (!session) return c.json({ error: "Could not build level session" }, 500);
  return c.json(session);
});

app.post("/api/observatory/levels/:levelId/complete", requireAuth, async (c) => {
  const levelId = c.req.param("levelId")!;
  const level = LEVEL_BY_ID.get(levelId);
  if (!level) return c.json({ error: "Level not found" }, 404);

  const body = await c.req.json().catch(() => ({}));
  const parsed = completeLevelSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "Invalid completion payload" }, 400);

  const { score, total, results } = parsed.data;
  const clampedScore = Math.min(score, total);
  const stars =
    clampedScore >= total ? 3 : clampedScore >= Math.max(level.passScore + 1, total - 1) ? 2 : clampedScore >= level.passScore ? 1 : 0;
  const passed = stars >= 1;

  const repo = getObservatoryRepo();
  const progress = await repo.getByUser(c.get("userId"));
  const prevState = buildObservatoryState(progress);
  const wasCompleted = Boolean(progress.completedLevels[levelId]?.stars >= 1);

  const nextMastery = { ...progress.cloudMastery };
  for (const r of results) {
    const key = String(r.cloud_id);
    const curr = nextMastery[key] ?? { seen: 0, correct: 0 };
    nextMastery[key] = {
      seen: curr.seen + 1,
      correct: curr.correct + (r.correct ? 1 : 0),
    };
  }

  const nextCompleted = { ...progress.completedLevels };
  if (passed) {
    const existing = nextCompleted[levelId];
    nextCompleted[levelId] = {
      stars: Math.max(existing?.stars ?? 0, stars),
      bestScore: Math.max(existing?.bestScore ?? 0, clampedScore),
      total,
      completedAt: new Date().toISOString(),
    };
  }

  const updated = await repo.upsert({
    ...progress,
    completedLevels: nextCompleted,
    cloudMastery: nextMastery,
  });

  const nextState = buildObservatoryState(updated);
  const nextLevel = ALL_LEVELS.find((l) => l.order === level.order + 1);
  const newlyUnlockedLevelId = passed && !wasCompleted && nextLevel ? nextLevel.id : null;
  const unlockedEndless = !prevState.endless_unlocked && nextState.endless_unlocked;

  return c.json({
    passed,
    stars,
    newly_unlocked_level_id: newlyUnlockedLevelId,
    unlocked_endless: unlockedEndless,
    state: nextState,
  });
});

app.get("/api/observatory/endless/question", requireAuth, async (c) => {
  const progress = await getObservatoryRepo().getByUser(c.get("userId"));
  const state = buildObservatoryState(progress);
  if (!state.endless_unlocked) {
    return c.json({ error: "Complete all 11 journey levels to unlock the Open Sky Sanctuary." }, 403);
  }

  const exclude = (c.req.query("exclude") || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  return c.json(generateEndlessQuestion(exclude));
});

app.post("/api/observatory/endless/answer", requireAuth, async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const parsed = endlessAnswerSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "Invalid answer payload" }, 400);

  const repo = getObservatoryRepo();
  const progress = await repo.getByUser(c.get("userId"));
  const key = String(parsed.data.cloud_id);
  const currMastery = progress.cloudMastery[key] ?? { seen: 0, correct: 0 };
  const nextStreak = parsed.data.correct ? progress.endlessStreak + 1 : 0;

  const updated = await repo.upsert({
    ...progress,
    endlessAnswered: progress.endlessAnswered + 1,
    endlessCorrect: progress.endlessCorrect + (parsed.data.correct ? 1 : 0),
    endlessStreak: nextStreak,
    endlessBestStreak: Math.max(progress.endlessBestStreak, nextStreak),
    cloudMastery: {
      ...progress.cloudMastery,
      [key]: {
        seen: currMastery.seen + 1,
        correct: currMastery.correct + (parsed.data.correct ? 1 : 0),
      },
    },
  });

  return c.json({ state: buildObservatoryState(updated) });
});

// ---------------------------------------------------------------------------
// User Identity, Flag Mistake, Bug Reports & Admin Console
// ---------------------------------------------------------------------------

const flagPhotoSchema = z.object({
  suggested_cloud: z.string().trim().max(80).optional().nullable(),
  comment: z.string().trim().min(2).max(1000),
});

const bugReportSchema = z.object({
  category: z.enum(["ui", "upload_mask", "observatory", "other"]).default("other"),
  description: z.string().trim().min(3).max(1500),
  page_path: z.string().trim().max(240).default("/"),
  user_agent: z.string().trim().max(400).optional().nullable(),
});

const feedbackStatusSchema = z.object({
  status: z.enum(["open", "resolved"]),
});

function serializePhotoFlag(row: PhotoFlagRecord) {
  return {
    id: row.id,
    photo_id: row.photoId,
    user_id: row.userId,
    suggested_cloud: row.suggestedCloud,
    comment: row.comment,
    status: row.status as FeedbackStatus,
    created_at: row.createdAt,
    resolved_at: row.resolvedAt,
  };
}

function serializeBugReport(row: BugReportRecord) {
  return {
    id: row.id,
    user_id: row.userId,
    category: row.category as "ui" | "upload_mask" | "observatory" | "other",
    description: row.description,
    page_path: row.pagePath,
    user_agent: row.userAgent,
    status: row.status as FeedbackStatus,
    created_at: row.createdAt,
    resolved_at: row.resolvedAt,
  };
}

function parseTimestamp(iso: string): number {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

function parseStatusQuery(raw: string | undefined): FeedbackStatus | undefined {
  if (raw === "open" || raw === "resolved") return raw;
  return undefined;
}

app.get("/api/me", requireAuth, async (c) => {
  const userId = c.get("userId");
  return c.json({
    user_id: userId,
    is_admin: await isAdminUser(userId),
  });
});

app.post("/api/photos/:id/flag", requireAuth, async (c) => {
  const userId = c.get("userId");
  const photoId = c.req.param("id")!;
  const body = await c.req.json().catch(() => ({}));
  const parsed = flagPhotoSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: "Please include a short note describing what looks wrong." }, 400);
  }

  const photo = await getPhotoRepo().getById(photoId, userId);
  if (!photo) return c.json({ error: "Photo not found" }, 404);

  const created = await getFeedbackRepo().createPhotoFlag({
    id: randomUUID().replace(/-/g, "").slice(0, 12),
    photoId,
    userId,
    suggestedCloud: parsed.data.suggested_cloud?.trim() || null,
    comment: parsed.data.comment,
    status: "open",
    createdAt: new Date().toISOString(),
    resolvedAt: null,
  });

  return c.json(serializePhotoFlag(created), 201);
});

app.post("/api/bugs", requireAuth, async (c) => {
  const userId = c.get("userId");
  const body = await c.req.json().catch(() => ({}));
  const parsed = bugReportSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: "Please include a brief description of the bug." }, 400);
  }

  const created = await getFeedbackRepo().createBugReport({
    id: randomUUID().replace(/-/g, "").slice(0, 12),
    userId,
    category: parsed.data.category,
    description: parsed.data.description,
    pagePath: parsed.data.page_path || "/",
    userAgent: parsed.data.user_agent?.trim() || null,
    status: "open",
    createdAt: new Date().toISOString(),
    resolvedAt: null,
  });

  return c.json(serializeBugReport(created), 201);
});

app.get("/api/admin/overview", requireAuth, requireAdmin, async (c) => {
  const [allPhotos, allProgress, allFlags, allBugs, clerkCreatedTimestamps] = await Promise.all([
    getPhotoRepo().listAll(),
    getObservatoryRepo().listAll(),
    getFeedbackRepo().listPhotoFlags(),
    getFeedbackRepo().listBugReports(),
    listClerkUserCreatedTimestamps(),
  ]);

  const now = Date.now();
  const dayMs = 86_400_000;
  const cutoff7d = now - 7 * dayMs;
  const cutoff30d = now - 30 * dayMs;
  const lowConfThreshold = 0.7;

  // Users (Clerk source when available, fallback to earliest DB activity per user)
  let totalUsers = 0;
  let usersLast7d = 0;
  let usersLast30d = 0;
  let usersSource: "clerk" | "activity" = "activity";
  let userJoinTimestamps: number[] = [];

  if (clerkCreatedTimestamps !== null) {
    usersSource = "clerk";
    userJoinTimestamps = clerkCreatedTimestamps;
    totalUsers = clerkCreatedTimestamps.length;
    usersLast7d = clerkCreatedTimestamps.filter((ts) => ts >= cutoff7d).length;
    usersLast30d = clerkCreatedTimestamps.filter((ts) => ts >= cutoff30d).length;
  } else {
    const earliestByUser = new Map<string, number>();
    for (const p of allPhotos) {
      const ts = parseTimestamp(p.uploadedAt);
      if (ts > 0) {
        const prev = earliestByUser.get(p.userId);
        if (prev === undefined || ts < prev) earliestByUser.set(p.userId, ts);
      }
    }
    for (const pr of allProgress) {
      const ts = parseTimestamp(pr.updatedAt);
      if (ts > 0) {
        const prev = earliestByUser.get(pr.userId);
        if (prev === undefined || ts < prev) earliestByUser.set(pr.userId, ts);
      }
    }
    userJoinTimestamps = Array.from(earliestByUser.values());
    totalUsers = userJoinTimestamps.length;
    usersLast7d = userJoinTimestamps.filter((ts) => ts >= cutoff7d).length;
    usersLast30d = userJoinTimestamps.filter((ts) => ts >= cutoff30d).length;
  }

  const activeUsers7dSet = new Set<string>();
  const activeUsers30dSet = new Set<string>();
  for (const p of allPhotos) {
    const ts = parseTimestamp(p.uploadedAt);
    if (ts >= cutoff30d) activeUsers30dSet.add(p.userId);
    if (ts >= cutoff7d) activeUsers7dSet.add(p.userId);
  }
  for (const pr of allProgress) {
    const ts = parseTimestamp(pr.updatedAt);
    if (ts >= cutoff30d) activeUsers30dSet.add(pr.userId);
    if (ts >= cutoff7d) activeUsers7dSet.add(pr.userId);
  }

  // Images & model confidence stats
  let imagesLast7d = 0;
  let imagesLast30d = 0;
  let lowConfidenceImages = 0;
  let confSum = 0;
  let confCount = 0;

  const cloudAgg = new Map<number, { count: number; confSum: number; lowCount: number }>();
  for (const cl of CLOUD_CATALOG) {
    cloudAgg.set(cl.id, { count: 0, confSum: 0, lowCount: 0 });
  }

  for (const p of allPhotos) {
    const ts = parseTimestamp(p.uploadedAt);
    if (ts >= cutoff30d) imagesLast30d++;
    if (ts >= cutoff7d) imagesLast7d++;

    if (p.engineMode !== "pending" && p.clouds.length > 0) {
      let minConf = 1;
      for (const cl of p.clouds) {
        confSum += cl.confidence;
        confCount++;
        if (cl.confidence < minConf) minConf = cl.confidence;
        const agg = cloudAgg.get(cl.taxonomy_id);
        if (agg) {
          agg.count++;
          agg.confSum += cl.confidence;
          if (cl.confidence < lowConfThreshold) agg.lowCount++;
        }
      }
      if (minConf < lowConfThreshold) lowConfidenceImages++;
    }
  }

  // Feedback counts
  const openFlags = allFlags.filter((f) => f.status === "open").length;
  const flagsLast7d = allFlags.filter((f) => parseTimestamp(f.createdAt) >= cutoff7d).length;
  const flagsLast30d = allFlags.filter((f) => parseTimestamp(f.createdAt) >= cutoff30d).length;

  const openBugs = allBugs.filter((b) => b.status === "open").length;
  const bugsLast7d = allBugs.filter((b) => parseTimestamp(b.createdAt) >= cutoff7d).length;
  const bugsLast30d = allBugs.filter((b) => parseTimestamp(b.createdAt) >= cutoff30d).length;

  // 30-day UTC daily series
  const todayUtc = new Date();
  todayUtc.setUTCHours(0, 0, 0, 0);
  const dailyMap = new Map<string, { date: string; images: number; users: number; flags: number }>();
  const dailySeries: { date: string; images: number; users: number; flags: number }[] = [];
  for (let i = 29; i >= 0; i--) {
    const d = new Date(todayUtc.getTime() - i * dayMs);
    const key = d.toISOString().slice(0, 10);
    const entry = { date: key, images: 0, users: 0, flags: 0 };
    dailyMap.set(key, entry);
    dailySeries.push(entry);
  }
  for (const p of allPhotos) {
    const bucket = dailyMap.get(p.uploadedAt.slice(0, 10));
    if (bucket) bucket.images++;
  }
  for (const ts of userJoinTimestamps) {
    const bucket = dailyMap.get(new Date(ts).toISOString().slice(0, 10));
    if (bucket) bucket.users++;
  }
  for (const f of allFlags) {
    const bucket = dailyMap.get(f.createdAt.slice(0, 10));
    if (bucket) bucket.flags++;
  }

  const cloudStats = CLOUD_CATALOG.map((cl) => {
    const agg = cloudAgg.get(cl.id) ?? { count: 0, confSum: 0, lowCount: 0 };
    return {
      taxonomy_id: cl.id,
      name: cl.name,
      count: agg.count,
      avg_confidence: agg.count > 0 ? Number((agg.confSum / agg.count).toFixed(3)) : null,
      low_confidence_count: agg.lowCount,
    };
  }).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  return c.json({
    total_users: totalUsers,
    users_last_7d: usersLast7d,
    users_last_30d: usersLast30d,
    active_users_7d: activeUsers7dSet.size,
    active_users_30d: activeUsers30dSet.size,
    users_source: usersSource,
    total_images: allPhotos.length,
    images_last_7d: imagesLast7d,
    images_last_30d: imagesLast30d,
    low_confidence_images: lowConfidenceImages,
    low_confidence_threshold: lowConfThreshold,
    avg_confidence: confCount > 0 ? Number((confSum / confCount).toFixed(3)) : null,
    open_flags: openFlags,
    total_flags: allFlags.length,
    flags_last_7d: flagsLast7d,
    flags_last_30d: flagsLast30d,
    open_bugs: openBugs,
    total_bugs: allBugs.length,
    bugs_last_7d: bugsLast7d,
    bugs_last_30d: bugsLast30d,
    daily_series: dailySeries,
    cloud_stats: cloudStats,
  });
});

app.get("/api/admin/photos", requireAuth, requireAdmin, async (c) => {
  const filter = (c.req.query("filter") || "all") as "all" | "low_confidence" | "flagged";
  const sort = (c.req.query("sort") || "confidence_asc") as "confidence_asc" | "newest" | "flagged";
  const rawThreshold = Number(c.req.query("threshold") ?? "0.7");
  const threshold = Number.isFinite(rawThreshold) ? Math.min(1, Math.max(0.1, rawThreshold)) : 0.7;

  const [allPhotos, allFlags] = await Promise.all([
    getPhotoRepo().listAll(),
    getFeedbackRepo().listPhotoFlags(),
  ]);

  const flagsByPhoto = new Map<string, ReturnType<typeof serializePhotoFlag>[]>();
  for (const f of allFlags) {
    const arr = flagsByPhoto.get(f.photoId) ?? [];
    arr.push(serializePhotoFlag(f));
    flagsByPhoto.set(f.photoId, arr);
  }

  let items = allPhotos.map((row) => {
    const base = serializePhoto(row, true);
    const flags = flagsByPhoto.get(row.id) ?? [];
    const minConfidence =
      row.clouds.length > 0 ? Math.min(...row.clouds.map((cl) => cl.confidence)) : null;
    const avgConfidence =
      row.clouds.length > 0
        ? row.clouds.reduce((acc, cl) => acc + cl.confidence, 0) / row.clouds.length
        : null;
    const openFlagCount = flags.filter((f) => f.status === "open").length;
    return {
      ...base,
      user_id: row.userId,
      min_confidence: minConfidence !== null ? Number(minConfidence.toFixed(3)) : null,
      avg_confidence: avgConfidence !== null ? Number(avgConfidence.toFixed(3)) : null,
      flags,
      open_flag_count: openFlagCount,
    };
  });

  if (filter === "low_confidence") {
    items = items.filter((p) => p.min_confidence !== null && p.min_confidence < threshold);
  } else if (filter === "flagged") {
    items = items.filter((p) => p.flags.length > 0);
  }

  items.sort((a, b) => {
    if (sort === "newest") {
      return b.uploaded_at.localeCompare(a.uploaded_at);
    }
    if (sort === "flagged") {
      if (b.open_flag_count !== a.open_flag_count) return b.open_flag_count - a.open_flag_count;
      if (b.flags.length !== a.flags.length) return b.flags.length - a.flags.length;
    }
    const aConf = a.min_confidence ?? Number.POSITIVE_INFINITY;
    const bConf = b.min_confidence ?? Number.POSITIVE_INFINITY;
    if (aConf !== bConf) return aConf - bConf;
    return b.uploaded_at.localeCompare(a.uploaded_at);
  });

  return c.json({
    count: items.length,
    threshold,
    photos: items,
  });
});

app.get("/api/admin/flags", requireAuth, requireAdmin, async (c) => {
  const status = parseStatusQuery(c.req.query("status"));
  const [allFlags, allPhotos] = await Promise.all([
    getFeedbackRepo().listPhotoFlags(status),
    getPhotoRepo().listAll(),
  ]);
  const photoById = new Map(allPhotos.map((p) => [p.id, p]));

  const rows = allFlags.map((f) => {
    const p = photoById.get(f.photoId);
    return {
      ...serializePhotoFlag(f),
      photo_exists: Boolean(p),
      photo_title: p?.title ?? "Removed photo",
      photo_thumb_url: p ? `/api/media/${p.id}/thumb` : null,
      photo_clouds: p
        ? p.clouds.map((cl) => ({
            taxonomy_id: cl.taxonomy_id,
            name: cl.name,
            confidence: cl.confidence,
          }))
        : [],
    };
  });

  return c.json({ count: rows.length, flags: rows });
});

app.patch("/api/admin/flags/:id", requireAuth, requireAdmin, async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const parsed = feedbackStatusSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "Invalid status payload" }, 400);

  const updated = await getFeedbackRepo().updatePhotoFlagStatus(
    c.req.param("id")!,
    parsed.data.status
  );
  if (!updated) return c.json({ error: "Flag not found" }, 404);
  return c.json(serializePhotoFlag(updated));
});

app.get("/api/admin/bugs", requireAuth, requireAdmin, async (c) => {
  const status = parseStatusQuery(c.req.query("status"));
  const bugs = await getFeedbackRepo().listBugReports(status);
  return c.json({
    count: bugs.length,
    bugs: bugs.map(serializeBugReport),
  });
});

app.patch("/api/admin/bugs/:id", requireAuth, requireAdmin, async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const parsed = feedbackStatusSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "Invalid status payload" }, 400);

  const updated = await getFeedbackRepo().updateBugReportStatus(
    c.req.param("id")!,
    parsed.data.status
  );
  if (!updated) return c.json({ error: "Bug report not found" }, 404);
  return c.json(serializeBugReport(updated));
});

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { neon } from "@neondatabase/serverless";
import { desc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-http";
import {
  bugReports,
  photoFlags,
  type BugReportRecord,
  type NewBugReportRecord,
  type NewPhotoFlagRecord,
  type PhotoFlagRecord,
} from "./schema.js";

export type FeedbackStatus = "open" | "resolved";

export interface FeedbackRepository {
  readonly mode: "neon" | "local-json";
  createPhotoFlag(record: NewPhotoFlagRecord): Promise<PhotoFlagRecord>;
  listPhotoFlags(status?: FeedbackStatus): Promise<PhotoFlagRecord[]>;
  listPhotoFlagsByPhotoId(photoId: string): Promise<PhotoFlagRecord[]>;
  updatePhotoFlagStatus(id: string, status: FeedbackStatus): Promise<PhotoFlagRecord | null>;
  createBugReport(record: NewBugReportRecord): Promise<BugReportRecord>;
  listBugReports(status?: FeedbackStatus): Promise<BugReportRecord[]>;
  updateBugReportStatus(id: string, status: FeedbackStatus): Promise<BugReportRecord | null>;
}

function createNeonFeedbackRepo(databaseUrl: string): FeedbackRepository {
  const sql = neon(databaseUrl);
  const db = drizzle(sql, { schema: { photoFlags, bugReports } });

  return {
    mode: "neon",
    async createPhotoFlag(record) {
      const [row] = await db.insert(photoFlags).values(record).returning();
      return row;
    },
    async listPhotoFlags(status) {
      if (status) {
        return db
          .select()
          .from(photoFlags)
          .where(eq(photoFlags.status, status))
          .orderBy(desc(photoFlags.createdAt));
      }
      return db.select().from(photoFlags).orderBy(desc(photoFlags.createdAt));
    },
    async listPhotoFlagsByPhotoId(photoId) {
      return db
        .select()
        .from(photoFlags)
        .where(eq(photoFlags.photoId, photoId))
        .orderBy(desc(photoFlags.createdAt));
    },
    async updatePhotoFlagStatus(id, status) {
      const [row] = await db
        .update(photoFlags)
        .set({
          status,
          resolvedAt: status === "resolved" ? new Date().toISOString() : null,
        })
        .where(eq(photoFlags.id, id))
        .returning();
      return row ?? null;
    },
    async createBugReport(record) {
      const [row] = await db.insert(bugReports).values(record).returning();
      return row;
    },
    async listBugReports(status) {
      if (status) {
        return db
          .select()
          .from(bugReports)
          .where(eq(bugReports.status, status))
          .orderBy(desc(bugReports.createdAt));
      }
      return db.select().from(bugReports).orderBy(desc(bugReports.createdAt));
    },
    async updateBugReportStatus(id, status) {
      const [row] = await db
        .update(bugReports)
        .set({
          status,
          resolvedAt: status === "resolved" ? new Date().toISOString() : null,
        })
        .where(eq(bugReports.id, id))
        .returning();
      return row ?? null;
    },
  };
}

function createLocalJsonFeedbackRepo(): FeedbackRepository {
  const flagsPath = path.resolve(process.cwd(), ".local-storage", "photo_flags.json");
  const bugsPath = path.resolve(process.cwd(), ".local-storage", "bug_reports.json");

  async function readJson<T>(filePath: string): Promise<T[]> {
    try {
      const raw = await readFile(filePath, "utf8");
      return JSON.parse(raw) as T[];
    } catch {
      return [];
    }
  }

  async function writeJson<T>(filePath: string, rows: T[]): Promise<void> {
    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(filePath, JSON.stringify(rows, null, 2), "utf8");
  }

  return {
    mode: "local-json",
    async createPhotoFlag(record) {
      const rows = await readJson<PhotoFlagRecord>(flagsPath);
      const row: PhotoFlagRecord = {
        ...record,
        suggestedCloud: record.suggestedCloud ?? null,
        status: record.status ?? "open",
        resolvedAt: record.resolvedAt ?? null,
      };
      rows.push(row);
      await writeJson(flagsPath, rows);
      return row;
    },
    async listPhotoFlags(status) {
      const rows = await readJson<PhotoFlagRecord>(flagsPath);
      return rows
        .filter((r) => !status || r.status === status)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    async listPhotoFlagsByPhotoId(photoId) {
      const rows = await readJson<PhotoFlagRecord>(flagsPath);
      return rows
        .filter((r) => r.photoId === photoId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    async updatePhotoFlagStatus(id, status) {
      const rows = await readJson<PhotoFlagRecord>(flagsPath);
      const idx = rows.findIndex((r) => r.id === id);
      if (idx === -1) return null;
      rows[idx] = {
        ...rows[idx],
        status,
        resolvedAt: status === "resolved" ? new Date().toISOString() : null,
      };
      await writeJson(flagsPath, rows);
      return rows[idx];
    },
    async createBugReport(record) {
      const rows = await readJson<BugReportRecord>(bugsPath);
      const row: BugReportRecord = {
        ...record,
        userAgent: record.userAgent ?? null,
        status: record.status ?? "open",
        resolvedAt: record.resolvedAt ?? null,
      };
      rows.push(row);
      await writeJson(bugsPath, rows);
      return row;
    },
    async listBugReports(status) {
      const rows = await readJson<BugReportRecord>(bugsPath);
      return rows
        .filter((r) => !status || r.status === status)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    async updateBugReportStatus(id, status) {
      const rows = await readJson<BugReportRecord>(bugsPath);
      const idx = rows.findIndex((r) => r.id === id);
      if (idx === -1) return null;
      rows[idx] = {
        ...rows[idx],
        status,
        resolvedAt: status === "resolved" ? new Date().toISOString() : null,
      };
      await writeJson(bugsPath, rows);
      return rows[idx];
    },
  };
}

let cachedRepo: FeedbackRepository | null = null;

export function getFeedbackRepo(): FeedbackRepository {
  if (cachedRepo) return cachedRepo;
  const dbUrl = process.env.DATABASE_URL?.trim();
  if (dbUrl) {
    cachedRepo = createNeonFeedbackRepo(dbUrl);
  } else {
    cachedRepo = createLocalJsonFeedbackRepo();
  }
  return cachedRepo;
}

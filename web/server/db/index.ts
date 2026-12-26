import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { neon } from "@neondatabase/serverless";
import { and, desc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-http";
import { photos, type NewPhotoRecord, type PhotoRecord } from "./schema.js";

export interface PhotoRepository {
  readonly mode: "neon" | "local-json";
  listAll(): Promise<PhotoRecord[]>;
  listByUser(userId: string): Promise<PhotoRecord[]>;
  getById(id: string, userId: string): Promise<PhotoRecord | null>;
  getByIdAnyOwner(id: string): Promise<PhotoRecord | null>;
  insert(record: NewPhotoRecord): Promise<PhotoRecord>;
  updateMeta(id: string, userId: string, patch: { title?: string; capturedDate?: string }): Promise<PhotoRecord | null>;
  updateAnalysis(id: string, userId: string, patch: Partial<NewPhotoRecord>): Promise<PhotoRecord | null>;
  remove(id: string, userId: string): Promise<PhotoRecord | null>;
}

function createNeonRepo(databaseUrl: string): PhotoRepository {
  const sql = neon(databaseUrl);
  const db = drizzle(sql, { schema: { photos } });

  return {
    mode: "neon",
    async listAll() {
      return db
        .select()
        .from(photos)
        .orderBy(desc(photos.uploadedAt));
    },
    async listByUser(userId) {
      return db
        .select()
        .from(photos)
        .where(eq(photos.userId, userId))
        .orderBy(desc(photos.capturedDate), desc(photos.uploadedAt));
    },
    async getById(id, userId) {
      const [row] = await db
        .select()
        .from(photos)
        .where(and(eq(photos.id, id), eq(photos.userId, userId)));
      return row ?? null;
    },
    async getByIdAnyOwner(id) {
      const [row] = await db.select().from(photos).where(eq(photos.id, id));
      return row ?? null;
    },
    async insert(record) {
      const [row] = await db.insert(photos).values(record).returning();
      return row;
    },
    async updateMeta(id, userId, patch) {
      const updates: Partial<NewPhotoRecord> = {};
      if (patch.title !== undefined && patch.title.trim()) updates.title = patch.title.trim();
      if (patch.capturedDate !== undefined && patch.capturedDate.trim()) updates.capturedDate = patch.capturedDate.trim();
      if (Object.keys(updates).length === 0) return this.getById(id, userId);
      const [row] = await db
        .update(photos)
        .set(updates)
        .where(and(eq(photos.id, id), eq(photos.userId, userId)))
        .returning();
      return row ?? null;
    },
    async updateAnalysis(id, userId, patch) {
      const [row] = await db
        .update(photos)
        .set(patch)
        .where(and(eq(photos.id, id), eq(photos.userId, userId)))
        .returning();
      return row ?? null;
    },
    async remove(id, userId) {
      const [row] = await db
        .delete(photos)
        .where(and(eq(photos.id, id), eq(photos.userId, userId)))
        .returning();
      return row ?? null;
    },
  };
}

function createLocalJsonRepo(): PhotoRepository {
  const filePath = path.resolve(process.cwd(), ".local-storage", "photos.json");

  async function readAll(): Promise<PhotoRecord[]> {
    try {
      const raw = await readFile(filePath, "utf8");
      return JSON.parse(raw) as PhotoRecord[];
    } catch {
      return [];
    }
  }

  async function writeAll(rows: PhotoRecord[]): Promise<void> {
    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(filePath, JSON.stringify(rows, null, 2), "utf8");
  }

  return {
    mode: "local-json",
    async listAll() {
      const rows = await readAll();
      return rows.sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
    },
    async listByUser(userId) {
      const rows = await readAll();
      return rows
        .filter((r) => r.userId === userId)
        .sort((a, b) => (b.capturedDate + b.uploadedAt).localeCompare(a.capturedDate + a.uploadedAt));
    },
    async getById(id, userId) {
      const rows = await readAll();
      return rows.find((r) => r.id === id && r.userId === userId) ?? null;
    },
    async getByIdAnyOwner(id) {
      const rows = await readAll();
      return rows.find((r) => r.id === id) ?? null;
    },
    async insert(record) {
      const rows = await readAll();
      const row: PhotoRecord = {
        ...record,
        primaryCloudId: record.primaryCloudId ?? null,
        primaryCloudCode: record.primaryCloudCode ?? null,
      };
      rows.push(row);
      await writeAll(rows);
      return row;
    },
    async updateMeta(id, userId, patch) {
      const rows = await readAll();
      const idx = rows.findIndex((r) => r.id === id && r.userId === userId);
      if (idx === -1) return null;
      if (patch.title !== undefined && patch.title.trim()) rows[idx].title = patch.title.trim();
      if (patch.capturedDate !== undefined && patch.capturedDate.trim()) rows[idx].capturedDate = patch.capturedDate.trim();
      await writeAll(rows);
      return rows[idx];
    },
    async updateAnalysis(id, userId, patch) {
      const rows = await readAll();
      const idx = rows.findIndex((r) => r.id === id && r.userId === userId);
      if (idx === -1) return null;
      rows[idx] = { ...rows[idx], ...patch };
      await writeAll(rows);
      return rows[idx];
    },
    async remove(id, userId) {
      const rows = await readAll();
      const idx = rows.findIndex((r) => r.id === id && r.userId === userId);
      if (idx === -1) return null;
      const [removed] = rows.splice(idx, 1);
      await writeAll(rows);
      return removed;
    },
  };
}

let cachedRepo: PhotoRepository | null = null;

export function getPhotoRepo(): PhotoRepository {
  if (cachedRepo) return cachedRepo;
  const dbUrl = process.env.DATABASE_URL?.trim();
  if (dbUrl) {
    cachedRepo = createNeonRepo(dbUrl);
  } else {
    cachedRepo = createLocalJsonRepo();
  }
  return cachedRepo;
}

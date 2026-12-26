import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { neon } from "@neondatabase/serverless";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-http";
import { observatoryProgress, type ObservatoryProgressRecord } from "./schema.js";

export function emptyObservatoryProgress(userId: string): ObservatoryProgressRecord {
  return {
    userId,
    completedLevels: {},
    endlessAnswered: 0,
    endlessCorrect: 0,
    endlessStreak: 0,
    endlessBestStreak: 0,
    cloudMastery: {},
    updatedAt: new Date().toISOString(),
  };
}

export interface ObservatoryRepository {
  readonly mode: "neon" | "local-json";
  listAll(): Promise<ObservatoryProgressRecord[]>;
  getByUser(userId: string): Promise<ObservatoryProgressRecord>;
  upsert(record: ObservatoryProgressRecord): Promise<ObservatoryProgressRecord>;
}

function createNeonObservatoryRepo(databaseUrl: string): ObservatoryRepository {
  const sql = neon(databaseUrl);
  const db = drizzle(sql, { schema: { observatoryProgress } });

  return {
    mode: "neon",
    async listAll() {
      return db.select().from(observatoryProgress);
    },
    async getByUser(userId) {
      const [row] = await db
        .select()
        .from(observatoryProgress)
        .where(eq(observatoryProgress.userId, userId));
      return row ?? emptyObservatoryProgress(userId);
    },
    async upsert(record) {
      const payload: ObservatoryProgressRecord = {
        ...record,
        updatedAt: new Date().toISOString(),
      };
      const [row] = await db
        .insert(observatoryProgress)
        .values(payload)
        .onConflictDoUpdate({
          target: observatoryProgress.userId,
          set: {
            completedLevels: payload.completedLevels,
            endlessAnswered: payload.endlessAnswered,
            endlessCorrect: payload.endlessCorrect,
            endlessStreak: payload.endlessStreak,
            endlessBestStreak: payload.endlessBestStreak,
            cloudMastery: payload.cloudMastery,
            updatedAt: payload.updatedAt,
          },
        })
        .returning();
      return row;
    },
  };
}

function createLocalObservatoryRepo(): ObservatoryRepository {
  const filePath = path.resolve(process.cwd(), ".local-storage", "observatory_progress.json");

  async function readAll(): Promise<Record<string, ObservatoryProgressRecord>> {
    try {
      const raw = await readFile(filePath, "utf8");
      return JSON.parse(raw) as Record<string, ObservatoryProgressRecord>;
    } catch {
      return {};
    }
  }

  async function writeAll(map: Record<string, ObservatoryProgressRecord>): Promise<void> {
    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(filePath, JSON.stringify(map, null, 2), "utf8");
  }

  return {
    mode: "local-json",
    async listAll() {
      const map = await readAll();
      return Object.values(map);
    },
    async getByUser(userId) {
      const map = await readAll();
      return map[userId] ?? emptyObservatoryProgress(userId);
    },
    async upsert(record) {
      const map = await readAll();
      const payload: ObservatoryProgressRecord = {
        ...record,
        updatedAt: new Date().toISOString(),
      };
      map[record.userId] = payload;
      await writeAll(map);
      return payload;
    },
  };
}

let cachedRepo: ObservatoryRepository | null = null;

export function getObservatoryRepo(): ObservatoryRepository {
  if (cachedRepo) return cachedRepo;
  const dbUrl = process.env.DATABASE_URL?.trim();
  if (dbUrl) {
    cachedRepo = createNeonObservatoryRepo(dbUrl);
  } else {
    cachedRepo = createLocalObservatoryRepo();
  }
  return cachedRepo;
}

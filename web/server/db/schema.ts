import {
  index,
  integer,
  jsonb,
  pgTable,
  real,
  text,
} from "drizzle-orm/pg-core";

export interface DetectedCloudRow {
  taxonomy_id: number;
  code: string;
  name: string;
  coverage_pct: number;
  cloud_share_pct: number;
  confidence: number;
  centroid_xy: [number, number];
}

export interface GlobalTop3Row {
  taxonomy_id: number;
  code: string;
  confidence: number;
}

export const photos = pgTable(
  "photos",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    title: text("title").notNull(),
    originalFilename: text("original_filename").notNull(),
    capturedDate: text("captured_date").notNull(),
    uploadedAt: text("uploaded_at").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    colorMood: text("color_mood").notNull(),
    colorMoodLabel: text("color_mood_label").notNull(),
    colorMoodHex: text("color_mood_hex").notNull(),
    dominantHue: real("dominant_hue").notNull(),
    warmth: real("warmth").notNull(),
    palette: jsonb("palette").$type<string[]>().notNull(),
    primaryCloudId: integer("primary_cloud_id"),
    primaryCloudCode: text("primary_cloud_code"),
    totalCloudCover: real("total_cloud_cover").notNull(),
    clouds: jsonb("clouds").$type<DetectedCloudRow[]>().notNull(),
    globalTop3: jsonb("global_top3").$type<GlobalTop3Row[]>().notNull(),
    engineMode: text("engine_mode").notNull(),
    imageKey: text("image_key").notNull(),
    thumbKey: text("thumb_key").notNull(),
    maskKey: text("mask_key").notNull(),
  },
  (table) => [
    index("photos_user_date_idx").on(table.userId, table.capturedDate),
    index("photos_user_mood_idx").on(table.userId, table.colorMood),
  ]
);

export type PhotoRecord = typeof photos.$inferSelect;
export type NewPhotoRecord = typeof photos.$inferInsert;

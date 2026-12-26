export interface CloudCatalogEntry {
  id: number;
  code: string;
  name: string;
  latin: string;
  altitude_band: string;
  altitude_range: string;
  summary: string;
  formation: string;
  weather_signal: string;
  sky_tip: string;
  pattern_key: string;
  pattern_name: string;
  accent_hex: string;
  accent_soft: string;
}

export interface ColorMoodEntry {
  key: string;
  label: string;
  subtitle: string;
  swatch_hex: string;
  order: number;
}

export interface CatalogResponse {
  clouds: CloudCatalogEntry[];
  color_moods: ColorMoodEntry[];
  excluded_mask_ids: number[];
}

export interface DetectedCloud {
  taxonomy_id: number;
  code: string;
  name: string;
  coverage_pct: number;
  cloud_share_pct: number;
  confidence: number;
  centroid_xy: [number, number];
  guide?: CloudCatalogEntry | null;
}

export type UploadStage = "uploading" | "analyzing" | "error";

export interface SkyPhoto {
  id: string;
  title: string;
  original_filename: string;
  captured_date: string;
  uploaded_at: string;
  width: number;
  height: number;
  color_mood: string;
  color_mood_label: string;
  color_mood_hex: string;
  dominant_hue: number;
  warmth: number;
  palette: string[];
  primary_cloud_id: number | null;
  primary_cloud_code: string | null;
  total_cloud_cover: number;
  clouds: DetectedCloud[];
  global_top3: { taxonomy_id: number; code: string; confidence: number }[];
  engine_mode: string;
  image_url: string;
  thumb_url: string;
  mask_url: string;
  upload_stage?: UploadStage;
  upload_error?: string;
}

export interface SkyState {
  hour: number;
  formattedTime: string;
  isLive: boolean;
  phase: "sunrise" | "midday" | "sunset" | "night";
  label: string;
  icon: string;
  nightFactor: number;
}

export type ViewMode = "gallery" | "date" | "color" | "cloud";

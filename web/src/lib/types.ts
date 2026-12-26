export interface CloudCatalogEntry {
  id: number;
  code: string;
  name: string;
  latin: string;
  latin_explanation?: string;
  visual_description?: string;
  visual_cues?: string[];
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
export type AppSection = "journal" | "observatory";

export interface ObservatoryLevel {
  id: string;
  order: number;
  chapter_id: string;
  mode: "binary" | "choice";
  focus_cloud_id: number;
  cloud_name: string;
  latin: string;
  latin_explanation?: string;
  visual_description?: string;
  visual_cues?: string[];
  altitude_band: string;
  altitude_range: string;
  tagline: string;
  question_count: number;
  pass_score: number;
  unlocked: boolean;
  completed: boolean;
  stars: number;
  best_score: number;
  mastery_seen: number;
  mastery_correct: number;
}

export interface ObservatoryChapter {
  id: string;
  roman: string;
  title: string;
  subtitle: string;
  levels: ObservatoryLevel[];
}

export interface ObservatoryState {
  chapters: ObservatoryChapter[];
  total_levels: number;
  completed_levels: number;
  total_stars: number;
  max_stars: number;
  endless_unlocked: boolean;
  endless: {
    answered: number;
    correct: number;
    streak: number;
    best_streak: number;
    accuracy_pct: number;
  };
  all_clouds: {
    id: number;
    name: string;
    latin: string;
    altitude_band: string;
  }[];
}

export interface ObservatoryOption {
  value: string;
  label: string;
  cloud_id?: number;
}

export interface ObservatoryQuestion {
  index: number;
  card_id: string;
  image_url: string;
  mode: "binary" | "choice";
  prompt: string;
  target_cloud_id: number;
  target_cloud_name: string;
  answer_cloud_id: number;
  answer_cloud_name: string;
  answer_is_yes?: boolean;
  hint: string;
  explanation: string;
  options: ObservatoryOption[];
}

export interface ObservatorySession {
  level: {
    id: string;
    order: number;
    mode: "binary" | "choice";
    focus_cloud_id: number;
    cloud_name: string;
    latin: string;
    latin_explanation: string;
    visual_description: string;
    visual_cues: string[];
    altitude_band: string;
    altitude_range: string;
    summary: string;
    formation: string;
    sky_tip: string;
    weather_signal: string;
    tagline: string;
    question_count: number;
    pass_score: number;
  };
  questions: ObservatoryQuestion[];
}

export interface LevelCompleteResponse {
  passed: boolean;
  stars: number;
  newly_unlocked_level_id: string | null;
  unlocked_endless: boolean;
  state: ObservatoryState;
}

export interface EndlessQuestion {
  card_id: string;
  image_url: string;
  prompt: string;
  answer_cloud_id: number;
  answer_cloud_name: string;
  altitude_band: string;
  latin: string;
  hint: string;
  explanation: string;
  options_4: ObservatoryOption[];
  options_all: ObservatoryOption[];
}

export interface MeResponse {
  user_id: string;
  is_admin: boolean;
}

export type FeedbackStatus = "open" | "resolved";
export type BugCategory = "ui" | "upload_mask" | "observatory" | "other";

export interface PhotoFlagItem {
  id: string;
  photo_id: string;
  user_id: string;
  suggested_cloud: string | null;
  comment: string;
  status: FeedbackStatus;
  created_at: string;
  resolved_at: string | null;
}

export interface AdminPhotoFlagRow extends PhotoFlagItem {
  photo_exists: boolean;
  photo_title: string;
  photo_thumb_url: string | null;
  photo_clouds: {
    taxonomy_id: number;
    name: string;
    confidence: number;
  }[];
}

export interface BugReportItem {
  id: string;
  user_id: string;
  category: BugCategory;
  description: string;
  page_path: string;
  user_agent: string | null;
  status: FeedbackStatus;
  created_at: string;
  resolved_at: string | null;
}

export interface AdminDailyPoint {
  date: string;
  images: number;
  users: number;
  flags: number;
}

export interface AdminCloudStat {
  taxonomy_id: number;
  name: string;
  count: number;
  avg_confidence: number | null;
  low_confidence_count: number;
}

export interface AdminOverview {
  total_users: number;
  users_last_7d: number;
  users_last_30d: number;
  active_users_7d: number;
  active_users_30d: number;
  users_source: "clerk" | "activity";
  total_images: number;
  images_last_7d: number;
  images_last_30d: number;
  low_confidence_images: number;
  low_confidence_threshold: number;
  avg_confidence: number | null;
  open_flags: number;
  total_flags: number;
  flags_last_7d: number;
  flags_last_30d: number;
  open_bugs: number;
  total_bugs: number;
  bugs_last_7d: number;
  bugs_last_30d: number;
  daily_series: AdminDailyPoint[];
  cloud_stats: AdminCloudStat[];
}

export interface AdminPhotoItem extends SkyPhoto {
  user_id: string;
  min_confidence: number | null;
  avg_confidence: number | null;
  flags: PhotoFlagItem[];
  open_flag_count: number;
}

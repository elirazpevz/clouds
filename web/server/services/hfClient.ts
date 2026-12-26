import { Client } from "@gradio/client";
import type { DetectedCloudRow, GlobalTop3Row } from "../db/schema.js";

export interface HfAnalysisResult {
  width: number;
  height: number;
  total_cloud_cover: number;
  primary_cloud_id: number | null;
  primary_cloud_code: string | null;
  clouds: DetectedCloudRow[];
  global_top3: GlobalTop3Row[];
  engine_mode: string;
  color_mood: string;
  color_mood_label: string;
  color_mood_hex: string;
  dominant_hue: number;
  warmth: number;
  palette: string[];
  maskBuffer: Buffer;
}

export function isHfConfigured(): boolean {
  return Boolean(process.env.HF_SPACE_ID?.trim());
}

/**
 * Calls the Hugging Face ZeroGPU Gradio Space (`/analyze`) using `@gradio/client`.
 * Uses a single 10s `@spaces.GPU` reservation per call on the Space side.
 */
export async function analyzeWithHfSpace(
  imageBuffer: Buffer,
  contentType: string,
  threshold = 0.5
): Promise<HfAnalysisResult> {
  const spaceId = process.env.HF_SPACE_ID?.trim();
  if (!spaceId) {
    throw new Error(
      "HF_SPACE_ID is not configured. Deploy deploy/hf-space to Hugging Face ZeroGPU and set HF_SPACE_ID."
    );
  }

  const hfToken = process.env.HF_TOKEN?.trim() || undefined;
  const apiKey = process.env.HF_INFERENCE_API_KEY?.trim() || "";

  const client = await Client.connect(
    spaceId,
    hfToken ? { hf_token: hfToken as `hf_${string}` } : undefined
  );

  const blob = new Blob([new Uint8Array(imageBuffer)], { type: contentType || "image/jpeg" });
  const result = await client.predict("/analyze", [blob, threshold, apiKey]);
  const outputs = result.data as unknown[];

  // Gradio returns [preview_image_meta, analysis_json]
  const payload = (outputs?.[1] ?? outputs?.[0]) as Record<string, unknown> | undefined;
  if (!payload || typeof payload !== "object" || typeof payload.mask_png_b64 !== "string") {
    throw new Error("Unexpected response from Hugging Face Space /analyze endpoint.");
  }

  const maskBuffer = Buffer.from(payload.mask_png_b64, "base64");

  return {
    width: Number(payload.width),
    height: Number(payload.height),
    total_cloud_cover: Number(payload.total_cloud_cover ?? 0),
    primary_cloud_id:
      payload.primary_cloud_id === null || payload.primary_cloud_id === undefined
        ? null
        : Number(payload.primary_cloud_id),
    primary_cloud_code:
      typeof payload.primary_cloud_code === "string" ? payload.primary_cloud_code : null,
    clouds: (payload.clouds as DetectedCloudRow[]) ?? [],
    global_top3: (payload.global_top3 as GlobalTop3Row[]) ?? [],
    engine_mode: String(payload.engine_mode ?? "hf_zerogpu_seg3_cls_v1"),
    color_mood: String(payload.color_mood ?? "warm_ivory"),
    color_mood_label: String(payload.color_mood_label ?? "Warm Ivory"),
    color_mood_hex: String(payload.color_mood_hex ?? "#EDE0D2"),
    dominant_hue: Number(payload.dominant_hue ?? 210),
    warmth: Number(payload.warmth ?? 0),
    palette: (payload.palette as string[]) ?? ["#F4E2D8"],
    maskBuffer,
  };
}

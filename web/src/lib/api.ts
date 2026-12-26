import type {
  CatalogResponse,
  EndlessQuestion,
  LevelCompleteResponse,
  ObservatorySession,
  ObservatoryState,
  SkyPhoto,
} from "./types";

export type TokenGetter = () => Promise<string | null>;

async function authedFetch(
  url: string,
  getToken: TokenGetter,
  init?: RequestInit
): Promise<Response> {
  let token: string | null = null;
  try {
    token = await getToken();
  } catch {
    token = null;
  }
  const headers = new Headers(init?.headers);
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  return fetch(url, { ...init, headers });
}

export async function fetchCatalog(): Promise<CatalogResponse> {
  const res = await fetch("/api/catalog");
  if (!res.ok) throw new Error("Failed to load cloud catalog");
  return res.json();
}

export async function fetchPhotos(
  getToken: TokenGetter,
  filters: { cloud?: string[]; colorMood?: string[]; q?: string }
): Promise<{ count: number; total_in_library: number; photos: SkyPhoto[] }> {
  const params = new URLSearchParams();
  if (filters.cloud && filters.cloud.length > 0) params.set("cloud", filters.cloud.join(","));
  if (filters.colorMood && filters.colorMood.length > 0) params.set("color_mood", filters.colorMood.join(","));
  if (filters.q) params.set("q", filters.q);
  const url = "/api/photos" + (params.toString() ? `?${params}` : "");
  const res = await authedFetch(url, getToken);
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: "Failed to load sky gallery" }));
    throw new Error(err.error || "Failed to load sky gallery");
  }
  return res.json();
}

export async function fetchPhotoDetail(
  getToken: TokenGetter,
  id: string
): Promise<SkyPhoto> {
  const res = await authedFetch(`/api/photos/${encodeURIComponent(id)}`, getToken);
  if (!res.ok) throw new Error("Could not load photo details");
  return res.json();
}

export async function uploadSkyFiles(
  getToken: TokenGetter,
  files: File[],
  options?: { deferAnalysis?: boolean }
): Promise<{ created: SkyPhoto[]; errors: { filename: string; error: string }[] }> {
  const form = new FormData();
  files.forEach((f) => form.append("files", f));
  const url = options?.deferAnalysis
    ? "/api/photos/upload?defer_analysis=1"
    : "/api/photos/upload";
  const res = await authedFetch(url, getToken, {
    method: "POST",
    body: form,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: "Upload failed" }));
    throw new Error(err.error || "Upload failed");
  }
  return res.json();
}

export async function patchPhotoMeta(
  getToken: TokenGetter,
  id: string,
  patch: { title?: string; captured_date?: string }
): Promise<SkyPhoto> {
  const res = await authedFetch(`/api/photos/${encodeURIComponent(id)}`, getToken, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
  if (!res.ok) throw new Error("Failed to save changes");
  return res.json();
}

export async function reanalyzePhoto(
  getToken: TokenGetter,
  id: string,
  threshold = 0.5
): Promise<SkyPhoto> {
  const res = await authedFetch(`/api/photos/${encodeURIComponent(id)}/reanalyze`, getToken, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ threshold }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: "Re-analysis failed" }));
    throw new Error(err.error || "Re-analysis failed");
  }
  return res.json();
}

export async function deletePhoto(getToken: TokenGetter, id: string): Promise<void> {
  const res = await authedFetch(`/api/photos/${encodeURIComponent(id)}`, getToken, {
    method: "DELETE",
  });
  if (!res.ok) throw new Error("Delete failed");
}

export async function fetchObservatoryState(getToken: TokenGetter): Promise<ObservatoryState> {
  const res = await authedFetch("/api/observatory/state", getToken);
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: "Failed to load Observatory" }));
    throw new Error(err.error || "Failed to load Observatory");
  }
  return res.json();
}

export async function startObservatoryLevel(
  getToken: TokenGetter,
  levelId: string
): Promise<ObservatorySession> {
  const res = await authedFetch(
    `/api/observatory/levels/${encodeURIComponent(levelId)}/session`,
    getToken,
    { method: "POST" }
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: "Could not start level" }));
    throw new Error(err.error || "Could not start level");
  }
  return res.json();
}

export async function completeObservatoryLevel(
  getToken: TokenGetter,
  levelId: string,
  payload: { score: number; total: number; results: { cloud_id: number; correct: boolean }[] }
): Promise<LevelCompleteResponse> {
  const res = await authedFetch(
    `/api/observatory/levels/${encodeURIComponent(levelId)}/complete`,
    getToken,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: "Could not save progress" }));
    throw new Error(err.error || "Could not save progress");
  }
  return res.json();
}

export async function fetchEndlessQuestion(
  getToken: TokenGetter,
  excludeIds: string[] = []
): Promise<EndlessQuestion> {
  const qs = excludeIds.length > 0 ? `?exclude=${encodeURIComponent(excludeIds.join(","))}` : "";
  const res = await authedFetch(`/api/observatory/endless/question${qs}`, getToken);
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: "Could not load random sky" }));
    throw new Error(err.error || "Could not load random sky");
  }
  return res.json();
}

export async function submitEndlessAnswer(
  getToken: TokenGetter,
  payload: { cloud_id: number; correct: boolean }
): Promise<{ state: ObservatoryState }> {
  const res = await authedFetch("/api/observatory/endless/answer", getToken, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: "Could not save answer" }));
    throw new Error(err.error || "Could not save answer");
  }
  return res.json();
}

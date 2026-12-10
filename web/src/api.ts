export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(path, {
    method: opts.method ?? (opts.body ? "POST" : "GET"),
    headers: opts.body ? { "content-type": "application/json" } : undefined,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    credentials: "same-origin",
  });
  const data = res.headers.get("content-type")?.includes("json") ? await res.json() : null;
  if (!res.ok) {
    if (res.status === 401 && !location.pathname.startsWith("/login") && !location.pathname.startsWith("/p/")) location.href = "/login";
    throw new ApiError(res.status, data?.error ?? `Request failed (${res.status})`);
  }
  return data as T;
}

/** Uploads a file straight to storage with a signed URL, reporting progress 0–1. */
export function upload(url: string, file: Blob, contentType: string, onProgress: (p: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("content-type", contentType);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => (xhr.status < 300 ? resolve() : reject(new Error(`Upload failed (${xhr.status})`)));
    xhr.onerror = () => reject(new Error("Upload failed — check your connection and try again."));
    xhr.send(file);
  });
}

export interface Fields {
  name: string; sets: string; reps: string; hold: string; tempo: string; frequency: string; cues: string[]; notes: string;
}
export type Processing = "awaiting_upload" | "transcribing" | "extracting" | "ready" | "error";
export interface VideoItem extends Fields {
  id: string;
  videoKey: string | null;
  videoUrl: string | null;
  processing: Processing;
  processingError?: string;
  transcript?: string;
  uncertain: string[];
  extractedBy?: string;
  createdAt: string;
  updatedAt: string;
}
export interface Exercise extends VideoItem {
  clientId: string;
  sessionId: string;
  status: "draft" | "active" | "retired";
  order: number;
  libraryId: string | null;
  keepVideo: boolean;
  videoExpiresAt?: string;
  videoExpired?: boolean;
  activatedAt?: string;
  retiredAt?: string;
  history: { at: string; type: string; detail?: string }[];
}
export interface Client {
  id: string; name: string; email: string; accessToken: string; archived: boolean; createdAt: string; lastSentAt?: string;
}
export interface Session { id: string; clientId: string; createdAt: string; sentAt?: string; janeSummary?: string }

export const FIELD_LABELS: [keyof Fields, string, string][] = [
  ["sets", "Sets", "3"],
  ["reps", "Reps", "10 each side"],
  ["hold", "Hold", "5 sec"],
  ["tempo", "Tempo", "2 up / 4 down"],
  ["frequency", "Frequency", "Daily"],
];

export function dosage(f: Fields): string {
  const p: string[] = [];
  const reps = /^\d+(\s*[–-]\s*\d+)?$/.test(f.reps) ? `${f.reps} reps` : f.reps;
  if (f.sets && f.reps) p.push(`${f.sets} sets × ${reps}`);
  else if (f.sets) p.push(`${f.sets} sets`);
  else if (f.reps) p.push(reps);
  if (f.hold) p.push(`Hold ${f.hold}`);
  if (f.tempo) p.push(`Tempo ${f.tempo}`);
  if (f.frequency) p.push(f.frequency);
  return p.join(" · ");
}

export const fmtDate = (iso?: string) =>
  iso ? new Date(iso).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" }) : "";

export async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

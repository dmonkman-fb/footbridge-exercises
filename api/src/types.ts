export type Processing = "awaiting_upload" | "transcribing" | "extracting" | "ready" | "error";

/** The fields the physio reviews for every exercise. Strings keep it flexible ("10 each side", "30 s"). */
export interface ExerciseFields {
  name: string;
  sets: string;
  reps: string;
  hold: string;
  tempo: string;
  frequency: string;
  cues: string[];
  notes: string;
}

export const EMPTY_FIELDS: ExerciseFields = {
  name: "", sets: "", reps: "", hold: "", tempo: "", frequency: "", cues: [], notes: "",
};

/** Shared by client exercises and library items: a video that gets transcribed and turned into fields. */
export interface VideoItem extends ExerciseFields {
  id: string;
  videoKey: string | null;
  videoType: string | null;
  processing: Processing;
  processingError?: string;
  transcribeJob?: string;
  transcript?: string;
  /** Field names the AI was unsure about; highlighted in the review screen. */
  uncertain: string[];
  /** "claude" | "rules" | "manual" */
  extractedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface HistoryEntry {
  at: string;
  type: "added" | "updated" | "retired" | "reactivated" | "sent";
  detail?: string;
}

export interface ClientExercise extends VideoItem {
  pk: string;
  sk: string;
  kind: "exercise";
  clientId: string;
  sessionId: string;
  status: "draft" | "active" | "retired";
  order: number;
  libraryId: string | null;
  keepVideo: boolean;
  videoExpiresAt?: string;
  activatedAt?: string;
  retiredAt?: string;
  history: HistoryEntry[];
}

export interface LibraryItem extends VideoItem {
  pk: string;
  sk: string;
  kind: "library";
}

export interface Client {
  pk: string;
  sk: string;
  kind: "client";
  id: string;
  name: string;
  email: string;
  /** Secret for the private program link. */
  accessToken: string;
  archived: boolean;
  /** When the physio confirmed the client's consent to filming and storage. */
  consentAt?: string;
  createdAt: string;
  updatedAt: string;
  lastSentAt?: string;
}

export interface Session {
  pk: string;
  sk: string;
  kind: "session";
  id: string;
  clientId: string;
  createdAt: string;
  sentAt?: string;
  janeSummary?: string;
}

export const FIELD_KEYS = ["name", "sets", "reps", "hold", "tempo", "frequency", "cues", "notes"] as const;

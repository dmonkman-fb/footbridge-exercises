import { randomBytes, createHash } from "node:crypto";

export const now = () => new Date().toISOString();
export const newId = () => randomBytes(9).toString("base64url");
export const newToken = () => randomBytes(24).toString("base64url");
export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export function addDays(iso: string, days: number): string {
  return new Date(new Date(iso).getTime() + days * 86400_000).toISOString();
}

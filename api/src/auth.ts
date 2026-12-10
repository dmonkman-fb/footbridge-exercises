import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { store } from "./store.js";
import { newToken, sha256 } from "./util.js";

/** Sign-in is by emailed one-time link; no passwords. Sessions are HMAC-signed cookies. */
export interface SessionData { role: "admin" | "client"; clientId?: string; exp: number }

export const COOKIE = "fb_session";
const SESSION_DAYS = { admin: 30, client: 180 };

let secretCache: string | undefined;
async function secret(): Promise<string> {
  if (secretCache) return secretCache;
  const fresh = randomBytes(32).toString("base64url");
  await store.put({ pk: "SETTINGS", sk: "SECRET", value: fresh }, { ifNotExists: true });
  const item = await store.get<{ pk: string; sk: string; value: string }>("SETTINGS", "SECRET");
  return (secretCache = item!.value);
}

export async function makeSessionCookie(data: Omit<SessionData, "exp">, secure: boolean): Promise<string> {
  const days = SESSION_DAYS[data.role];
  const payload = Buffer.from(JSON.stringify({ ...data, exp: Math.floor(Date.now() / 1000) + days * 86400 })).toString("base64url");
  const sig = createHmac("sha256", await secret()).update(payload).digest("base64url");
  return `${COOKIE}=${payload}.${sig}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${days * 86400}${secure ? "; Secure" : ""}`;
}

export function clearCookie(secure: boolean) {
  return `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? "; Secure" : ""}`;
}

export async function readSession(cookieHeader: string | undefined): Promise<SessionData | null> {
  const raw = cookieHeader?.split(/;\s*/).find((c) => c.startsWith(COOKIE + "="))?.slice(COOKIE.length + 1);
  if (!raw) return null;
  const [payload, sig] = raw.split(".");
  if (!payload || !sig) return null;
  const expected = createHmac("sha256", await secret()).update(payload).digest();
  const given = Buffer.from(sig, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const data = JSON.parse(Buffer.from(payload, "base64url").toString()) as SessionData;
  return data.exp > Date.now() / 1000 ? data : null;
}

/** Creates a one-time sign-in token, valid for 20 minutes. Only its hash is stored. */
export async function createLoginToken(data: Omit<SessionData, "exp">): Promise<string> {
  const token = newToken();
  await store.put({ pk: `LOGIN#${sha256(token)}`, sk: "T", ...data, ttl: Math.floor(Date.now() / 1000) + 20 * 60 });
  return token;
}

export async function consumeLoginToken(token: string): Promise<Omit<SessionData, "exp"> | null> {
  const pk = `LOGIN#${sha256(token)}`;
  const item = await store.get<{ pk: string; sk: string; role: "admin" | "client"; clientId?: string; ttl: number }>(pk, "T");
  if (!item || item.ttl < Date.now() / 1000) return null;
  await store.delete(pk, "T");
  return { role: item.role, clientId: item.clientId };
}

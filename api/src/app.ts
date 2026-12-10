import { config } from "./config.js";
import { store } from "./store.js";
import { blob } from "./blob.js";
import { transcriber } from "./transcribe.js";
import { extractExercise } from "./extract.js";
import { sendMail } from "./email.js";
import { programEmail, programPdf, janeSummary } from "./render.js";
import { readSession, makeSessionCookie, clearCookie, createLoginToken, consumeLoginToken, type SessionData } from "./auth.js";
import {
  EMPTY_FIELDS, FIELD_KEYS, type Client, type ClientExercise, type ExerciseFields, type LibraryItem, type Session, type VideoItem,
} from "./types.js";
import { HttpError, addDays, escapeHtml, newId, newToken, now } from "./util.js";

export interface Req {
  method: string;
  path: string;
  query: Record<string, string>;
  headers: Record<string, string | undefined>;
  body: string;
}
export interface Res {
  status: number;
  headers?: Record<string, string>;
  cookies?: string[];
  body?: string | Buffer;
}

const json = (status: number, data: unknown, cookies?: string[]): Res => ({
  status, headers: { "content-type": "application/json", "cache-control": "no-store" }, body: JSON.stringify(data), cookies,
});
const secure = config.appUrl.startsWith("https");

// ---------- keys ----------
const K = {
  client: (id: string) => ({ pk: "CLIENTS", sk: id }),
  exercise: (cid: string, eid: string) => ({ pk: `CLIENT#${cid}`, sk: `EX#${eid}` }),
  session: (cid: string, sid: string) => ({ pk: `CLIENT#${cid}`, sk: `SESSION#${sid}` }),
  library: (id: string) => ({ pk: "LIBRARY", sk: id }),
  token: (t: string) => ({ pk: `ACCESS#${t}`, sk: "T" }),
};

async function getClient(id: string) {
  const c = await store.get<Client>(K.client(id).pk, K.client(id).sk);
  if (!c) throw new HttpError(404, "Client not found");
  return c;
}
async function getExercise(cid: string, eid: string) {
  const k = K.exercise(cid, eid);
  const e = await store.get<ClientExercise>(k.pk, k.sk);
  if (!e) throw new HttpError(404, "Exercise not found");
  return e;
}
async function getLibrary(id: string) {
  const k = K.library(id);
  const l = await store.get<LibraryItem>(k.pk, k.sk);
  if (!l) throw new HttpError(404, "Library item not found");
  return l;
}
async function getSession(cid: string, sid: string) {
  const k = K.session(cid, sid);
  const s = await store.get<Session>(k.pk, k.sk);
  if (!s) throw new HttpError(404, "Session not found");
  return s;
}
const clientExercises = (cid: string) => store.query<ClientExercise>(`CLIENT#${cid}`, "EX#");

function pickFields(body: Record<string, unknown>): Partial<ExerciseFields> {
  const out: Partial<ExerciseFields> = {};
  for (const k of FIELD_KEYS) {
    if (!(k in body)) continue;
    if (k === "cues") out.cues = Array.isArray(body.cues) ? body.cues.map(String).map((s) => s.trim()).filter(Boolean) : [];
    else (out as Record<string, string>)[k] = String(body[k] ?? "").trim();
  }
  return out;
}
const fieldsOf = (e: ExerciseFields): ExerciseFields => ({
  name: e.name, sets: e.sets, reps: e.reps, hold: e.hold, tempo: e.tempo, frequency: e.frequency, cues: e.cues, notes: e.notes,
});

function describeChange(before: ExerciseFields, after: ExerciseFields): string {
  const changes: string[] = [];
  for (const k of ["name", "sets", "reps", "hold", "tempo", "frequency"] as const) {
    if (before[k] !== after[k]) changes.push(`${k}: ${before[k] || "—"} → ${after[k] || "—"}`);
  }
  if (before.cues.join("|") !== after.cues.join("|")) changes.push("cues updated");
  if (before.notes !== after.notes) changes.push("notes updated");
  return changes.join("; ");
}

// ---------- video pipeline (shared by client exercises and library items) ----------
const ALLOWED_VIDEO = /^(video\/(mp4|quicktime|webm)|audio\/(mp4|m4a|x-m4a|webm|wav))$/;

function videoKeyFor(prefix: string, id: string, contentType: string) {
  const ext = contentType.includes("webm") ? "webm" : contentType.includes("quicktime") ? "mov" : "mp4";
  return `${prefix}/${id}-${Date.now()}.${ext}`;
}

async function startProcessing(item: VideoItem) {
  if (!item.videoKey || !item.videoType) throw new HttpError(400, "No video uploaded");
  const job = `fb-${item.id}-${Date.now()}`.replace(/[^0-9a-zA-Z._-]/g, "");
  await transcriber.start(job, item.videoKey, item.videoType);
  item.transcribeJob = job;
  item.processing = "transcribing";
  item.processingError = undefined;
  item.updatedAt = now();
}

/** Moves an item along: transcribing → extracting → ready. Called each time the app polls. */
async function advance<T extends VideoItem & { pk: string; sk: string }>(item: T): Promise<T> {
  if (item.processing === "transcribing" && item.transcribeJob) {
    const st = await transcriber.check(item.transcribeJob);
    if (st.state === "failed") {
      item.processing = "error";
      item.processingError = `Transcription failed: ${st.reason}`;
    } else if (st.state === "done") {
      item.transcript = st.transcript;
      item.processing = "extracting";
    } else return item;
    item.updatedAt = now();
    await store.put(item as never);
  }
  if (item.processing === "extracting") {
    await applyExtraction(item, item.transcript ?? "");
    await store.put(item as never);
  }
  return item;
}

async function applyExtraction(item: VideoItem, transcript: string) {
  const r = await extractExercise(transcript);
  // Don't overwrite anything the physio already typed in.
  for (const k of ["name", "sets", "reps", "hold", "tempo", "frequency"] as const) {
    if (!item[k]) item[k] = r.fields[k];
  }
  if (!item.cues.length) item.cues = r.fields.cues;
  item.uncertain = r.uncertain;
  item.extractedBy = r.by;
  item.processing = "ready";
  item.updatedAt = now();
}

async function withVideoUrl<T extends VideoItem>(item: T, libraryVideo?: { key: string | null }) {
  const key = item.videoKey ?? libraryVideo?.key ?? null;
  return { ...item, videoUrl: key ? await blob.downloadUrl(key) : null };
}

async function presentExercise(e: ClientExercise) {
  let libKey: string | null = null;
  if (!e.videoKey && e.libraryId) {
    const lib = await store.get<LibraryItem>(K.library(e.libraryId).pk, K.library(e.libraryId).sk);
    libKey = lib?.videoKey ?? null;
  }
  const expired = !!e.videoExpiresAt && !e.keepVideo && e.videoExpiresAt < now();
  const out = await withVideoUrl(e, { key: libKey });
  return { ...out, videoUrl: expired ? null : out.videoUrl, videoExpired: expired };
}

// ---------- program email ----------
async function sendProgram(c: Client, exercises: ClientExercise[]) {
  const programUrl = `${config.appUrl}/p/${c.accessToken}`;
  const fields = exercises.map(fieldsOf);
  const mail = programEmail(c.name, fields, programUrl);
  const pdf = await programPdf(c.name, fields, programUrl);
  await sendMail({ to: c.email, ...mail, attachments: [{ filename: "home-exercises.pdf", contentType: "application/pdf", data: pdf }] });
}

const activeSorted = (list: ClientExercise[]) =>
  list.filter((e) => e.status === "active").sort((a, b) => (a.activatedAt ?? "").localeCompare(b.activatedAt ?? "") || a.order - b.order);

// ---------- routing ----------
type Handler = (req: Req, p: Record<string, string>, s: SessionData | null) => Promise<Res>;
const routes: { method: string; re: RegExp; keys: string[]; role: "admin" | "any"; h: Handler }[] = [];
function route(method: string, pattern: string, role: "admin" | "any", h: Handler) {
  const keys: string[] = [];
  const re = new RegExp("^" + pattern.replace(/:(\w+)/g, (_, k) => (keys.push(k), "([^/]+)")) + "$");
  routes.push({ method, re, keys, role, h });
}
const body = (req: Req): Record<string, unknown> => {
  try { return req.body ? JSON.parse(req.body) : {}; } catch { throw new HttpError(400, "Invalid JSON"); }
};

// --- auth ---
route("POST", "/api/auth/request", "any", async (req) => {
  const email = String(body(req).email ?? "").trim().toLowerCase();
  if (!email) throw new HttpError(400, "Email required");
  let session: Omit<SessionData, "exp"> | null = null;
  if (email === config.adminEmail) session = { role: "admin" };
  else {
    const c = (await store.query<Client>("CLIENTS")).find((c) => c.email.toLowerCase() === email && !c.archived);
    if (c) session = { role: "client", clientId: c.id };
  }
  let demoLink: string | undefined;
  if (session) {
    const t = await createLoginToken(session);
    const link = `${config.appUrl}/api/auth/verify?t=${t}`;
    if (config.mode === "local") demoLink = link;
    await sendMail({
      to: email,
      subject: `Sign in to ${config.clinicName}`,
      text: `Use this link to sign in (valid for 20 minutes):\n\n${link}\n\nIf you didn't ask for this, you can ignore this email.`,
      html: `<p>Tap to sign in to ${escapeHtml(config.clinicName)} (link valid for 20 minutes):</p><p><a href="${link}" style="display:inline-block;background:#0f766e;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">Sign in</a></p><p style="color:#6b7280">If you didn't ask for this, you can ignore this email.</p>`,
    });
  }
  // Same answer either way, so the form doesn't reveal who is a client. (Demo mode shows the link.)
  return json(200, { ok: true, demoLink });
});

route("GET", "/api/auth/verify", "any", async (req) => {
  const s = await consumeLoginToken(req.query.t ?? "");
  if (!s) return { status: 302, headers: { location: "/login?expired=1" } };
  return { status: 302, headers: { location: s.role === "admin" ? "/" : "/p/me" }, cookies: [await makeSessionCookie(s, secure)] };
});

route("POST", "/api/auth/logout", "any", async () => json(200, { ok: true }, [clearCookie(secure)]));
route("GET", "/api/me", "any", async (_r, _p, s) => json(200, { role: s?.role ?? null, demo: config.mode === "local", banner: process.env.APP_BANNER || null }));

// --- clients ---
route("GET", "/api/clients", "admin", async () => {
  const clients = await store.query<Client>("CLIENTS");
  return json(200, clients.sort((a, b) => a.name.localeCompare(b.name)));
});

route("POST", "/api/clients", "admin", async (req) => {
  const b = body(req);
  const name = String(b.name ?? "").trim(), email = String(b.email ?? "").trim().toLowerCase();
  if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, "Name and a valid email are required");
  if (b.consent !== true) throw new HttpError(400, "Please confirm the client's consent to filming");
  const c: Client = {
    ...K.client(newId()), kind: "client", id: "", name, email, accessToken: newToken(), archived: false,
    consentAt: now(), createdAt: now(), updatedAt: now(),
  };
  c.id = c.sk;
  await store.put(c as never);
  await store.put({ ...K.token(c.accessToken), clientId: c.id });
  return json(201, c);
});

route("GET", "/api/clients/:cid", "admin", async (_req, p) => {
  const c = await getClient(p.cid);
  const items = await store.query<ClientExercise | Session>(`CLIENT#${p.cid}`);
  const exercises = await Promise.all(items.filter((i): i is ClientExercise => i.kind === "exercise" && i.status !== "draft").map(presentExercise));
  const sessions = items.filter((i): i is Session => i.kind === "session").sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return json(200, { client: c, exercises, sessions });
});

route("PATCH", "/api/clients/:cid", "admin", async (req, p) => {
  const c = await getClient(p.cid);
  const b = body(req);
  if (typeof b.name === "string" && b.name.trim()) c.name = b.name.trim();
  if (typeof b.email === "string" && b.email.includes("@")) c.email = b.email.trim().toLowerCase();
  if (typeof b.archived === "boolean") c.archived = b.archived;
  if (b.rotateLink === true) {
    await store.delete(K.token(c.accessToken).pk, "T");
    c.accessToken = newToken();
    await store.put({ ...K.token(c.accessToken), clientId: c.id });
  }
  c.updatedAt = now();
  await store.put(c as never);
  return json(200, c);
});

route("POST", "/api/clients/:cid/resend", "admin", async (_req, p) => {
  const c = await getClient(p.cid);
  const active = activeSorted(await clientExercises(c.id));
  if (!active.length) throw new HttpError(400, "No current exercises to send");
  await sendProgram(c, active);
  c.lastSentAt = now();
  await store.put(c as never);
  return json(200, { ok: true, janeSummary: janeSummary(active.map(fieldsOf), { emailedTo: c.email }) });
});

// --- sessions ---
route("POST", "/api/clients/:cid/sessions", "admin", async (_req, p) => {
  await getClient(p.cid);
  const s: Session = { ...K.session(p.cid, newId()), kind: "session", id: "", clientId: p.cid, createdAt: now() };
  s.id = s.sk.slice("SESSION#".length);
  await store.put(s as never);
  return json(201, s);
});

route("GET", "/api/clients/:cid/sessions/:sid", "admin", async (_req, p) => {
  const [c, s] = await Promise.all([getClient(p.cid), getSession(p.cid, p.sid)]);
  const all = await clientExercises(p.cid);
  const mine = all.filter((e) => e.sessionId === p.sid).sort((a, b) => a.order - b.order);
  // Advance any in-flight processing so the review screen updates as the app polls.
  const advanced = await Promise.all(mine.map((e) => advance(e).catch((err) => {
    console.error(err);
    return { ...e, processing: "error", processingError: String(err?.message ?? err) } as ClientExercise;
  })));
  return json(200, { client: c, session: s, exercises: await Promise.all(advanced.map(presentExercise)) });
});

route("POST", "/api/clients/:cid/sessions/:sid/exercises", "admin", async (req, p) => {
  await getSession(p.cid, p.sid);
  const b = body(req);
  const existing = (await clientExercises(p.cid)).filter((e) => e.sessionId === p.sid);
  const id = newId();
  const e: ClientExercise = {
    ...K.exercise(p.cid, id), kind: "exercise", id, clientId: p.cid, sessionId: p.sid, status: "draft",
    order: existing.length, libraryId: null, keepVideo: false, history: [],
    ...EMPTY_FIELDS, cues: [], videoKey: null, videoType: null, processing: "awaiting_upload", uncertain: [],
    createdAt: now(), updatedAt: now(),
  };
  let uploadUrl: string | null = null;
  if (typeof b.libraryId === "string") {
    const lib = await getLibrary(b.libraryId);
    Object.assign(e, fieldsOf(lib), { libraryId: lib.id, processing: "ready", extractedBy: "library", cues: [...lib.cues] });
  } else {
    const type = String(b.contentType ?? "video/mp4");
    if (!ALLOWED_VIDEO.test(type)) throw new HttpError(400, "Unsupported video type");
    e.videoType = type;
    e.videoKey = videoKeyFor(`clients/${p.cid}`, id, type);
    uploadUrl = await blob.uploadUrl(e.videoKey, type);
  }
  await store.put(e as never);
  return json(201, { exercise: await presentExercise(e), uploadUrl });
});

route("POST", "/api/clients/:cid/sessions/:sid/send", "admin", async (req, p) => {
  const [c, s] = await Promise.all([getClient(p.cid), getSession(p.cid, p.sid)]);
  const order = (body(req).order as string[] | undefined) ?? [];
  const all = await clientExercises(p.cid);
  const drafts = all.filter((e) => e.sessionId === p.sid && e.status === "draft");
  if (!drafts.length) throw new HttpError(400, "Add at least one exercise first");
  if (drafts.some((e) => e.processing !== "ready" && e.processing !== "error")) throw new HttpError(409, "Some videos are still processing");
  if (drafts.some((e) => !e.name)) throw new HttpError(400, "Every exercise needs a name");
  const rank = (id: string) => (order.indexOf(id) === -1 ? 999 : order.indexOf(id));
  drafts.sort((a, b) => rank(a.id) - rank(b.id) || a.order - b.order);
  const t = now();
  for (const [i, e] of drafts.entries()) {
    e.status = "active";
    e.order = i;
    e.activatedAt = t;
    if (e.videoKey) e.videoExpiresAt = addDays(t, config.videoRetentionDays);
    e.history.push({ at: t, type: "added", detail: `Added in session` });
    await store.put(e as never);
    if (e.videoKey) await blob.setRetention(e.videoKey, false).catch((err) => console.error("tagging failed", err));
  }
  const active = activeSorted(await clientExercises(p.cid));
  await sendProgram(c, active);
  s.sentAt = t;
  s.janeSummary = janeSummary(drafts.map(fieldsOf), { emailedTo: c.email });
  await store.put(s as never);
  c.lastSentAt = t;
  await store.put(c as never);
  return json(200, { ok: true, janeSummary: s.janeSummary, sentTo: c.email, totalActive: active.length });
});

route("GET", "/api/clients/:cid/preview", "admin", async (req, p) => {
  const c = await getClient(p.cid);
  const all = await clientExercises(p.cid);
  const sid = req.query.session;
  const list = [...activeSorted(all), ...all.filter((e) => sid && e.sessionId === sid && e.status === "draft").sort((a, b) => a.order - b.order)];
  const mail = programEmail(c.name, list.map(fieldsOf), `${config.appUrl}/p/${c.accessToken}`);
  return { status: 200, headers: { "content-type": "text/html; charset=utf-8" }, body: mail.html };
});

// --- exercises ---
route("POST", "/api/clients/:cid/exercises/:eid/process", "admin", async (_req, p) => {
  const e = await getExercise(p.cid, p.eid);
  // Tag client videos so the storage lifecycle rule deletes them after the retention period.
  if (e.videoKey) await blob.setRetention(e.videoKey, e.keepVideo).catch((err) => console.error("tagging failed", err));
  await startProcessing(e);
  await store.put(e as never);
  return json(200, await presentExercise(e));
});

route("GET", "/api/clients/:cid/exercises/:eid", "admin", async (_req, p) => {
  return json(200, await presentExercise(await advance(await getExercise(p.cid, p.eid))));
});

route("PATCH", "/api/clients/:cid/exercises/:eid", "admin", async (req, p) => {
  const e = await getExercise(p.cid, p.eid);
  const b = body(req);
  const before = fieldsOf(e);
  Object.assign(e, pickFields(b));
  e.uncertain = e.uncertain.filter((k) => !(k in b));
  if (typeof b.order === "number") e.order = b.order;
  if (typeof b.keepVideo === "boolean" && e.videoKey) {
    e.keepVideo = b.keepVideo;
    await blob.setRetention(e.videoKey, b.keepVideo).catch((err) => console.error("tagging failed", err));
  }
  if (e.status !== "draft") {
    const change = describeChange(before, fieldsOf(e));
    if (change) e.history.push({ at: now(), type: "updated", detail: change });
    if (b.status === "retired" && e.status === "active") { e.status = "retired"; e.retiredAt = now(); e.history.push({ at: now(), type: "retired" }); }
    if (b.status === "active" && e.status === "retired") { e.status = "active"; e.retiredAt = undefined; e.history.push({ at: now(), type: "reactivated" }); }
  }
  e.updatedAt = now();
  await store.put(e as never);
  return json(200, await presentExercise(e));
});

route("POST", "/api/clients/:cid/exercises/:eid/reextract", "admin", async (req, p) => {
  const e = await getExercise(p.cid, p.eid);
  const transcript = String(body(req).transcript ?? e.transcript ?? "");
  e.transcript = transcript;
  Object.assign(e, { ...EMPTY_FIELDS, cues: [], notes: e.notes });
  await applyExtraction(e, transcript);
  await store.put(e as never);
  return json(200, await presentExercise(e));
});

route("POST", "/api/clients/:cid/exercises/:eid/save-to-library", "admin", async (_req, p) => {
  const e = await getExercise(p.cid, p.eid);
  const id = newId();
  // The client's own video is never copied into the library; only the text fields.
  const lib: LibraryItem = {
    ...K.library(id), kind: "library", id, ...fieldsOf(e), cues: [...e.cues], videoKey: null, videoType: null,
    processing: "ready", uncertain: [], createdAt: now(), updatedAt: now(),
  };
  await store.put(lib as never);
  return json(201, lib);
});

route("DELETE", "/api/clients/:cid/exercises/:eid", "admin", async (_req, p) => {
  const e = await getExercise(p.cid, p.eid);
  if (e.videoKey) await blob.remove(e.videoKey).catch(() => {});
  await store.delete(e.pk, e.sk);
  return json(200, { ok: true });
});

// --- library ---
route("GET", "/api/library", "admin", async () => {
  const items = await store.query<LibraryItem>("LIBRARY");
  const advanced = await Promise.all(items.map((i) => advance(i).catch(() => i)));
  return json(200, await Promise.all(advanced.sort((a, b) => a.name.localeCompare(b.name)).map((i) => withVideoUrl(i))));
});

route("POST", "/api/library", "admin", async (req) => {
  const b = body(req);
  const id = newId();
  const lib: LibraryItem = {
    ...K.library(id), kind: "library", id, ...EMPTY_FIELDS, cues: [], ...pickFields(b),
    videoKey: null, videoType: null, processing: "ready", uncertain: [], createdAt: now(), updatedAt: now(),
  };
  let uploadUrl: string | null = null;
  if (typeof b.contentType === "string") {
    if (!ALLOWED_VIDEO.test(b.contentType)) throw new HttpError(400, "Unsupported video type");
    lib.videoType = b.contentType;
    lib.videoKey = videoKeyFor("library", id, b.contentType);
    lib.processing = "awaiting_upload";
    uploadUrl = await blob.uploadUrl(lib.videoKey, b.contentType);
  }
  await store.put(lib as never);
  return json(201, { item: lib, uploadUrl });
});

route("GET", "/api/library/:id", "admin", async (_req, p) => json(200, await withVideoUrl(await advance(await getLibrary(p.id)))));

route("POST", "/api/library/:id/process", "admin", async (_req, p) => {
  const lib = await getLibrary(p.id);
  await startProcessing(lib);
  await store.put(lib as never);
  return json(200, await withVideoUrl(lib));
});

route("POST", "/api/library/:id/video", "admin", async (req, p) => {
  const lib = await getLibrary(p.id);
  const type = String(body(req).contentType ?? "");
  if (!ALLOWED_VIDEO.test(type)) throw new HttpError(400, "Unsupported video type");
  if (lib.videoKey) await blob.remove(lib.videoKey).catch(() => {});
  lib.videoType = type;
  lib.videoKey = videoKeyFor("library", lib.id, type);
  lib.processing = "awaiting_upload";
  await store.put(lib as never);
  return json(200, { item: lib, uploadUrl: await blob.uploadUrl(lib.videoKey, type) });
});

route("PATCH", "/api/library/:id", "admin", async (req, p) => {
  const lib = await getLibrary(p.id);
  const b = body(req);
  Object.assign(lib, pickFields(b));
  lib.uncertain = lib.uncertain.filter((k) => !(k in b));
  lib.updatedAt = now();
  await store.put(lib as never);
  return json(200, await withVideoUrl(lib));
});

route("POST", "/api/library/:id/reextract", "admin", async (req, p) => {
  const lib = await getLibrary(p.id);
  lib.transcript = String(body(req).transcript ?? lib.transcript ?? "");
  Object.assign(lib, { ...EMPTY_FIELDS, cues: [], notes: lib.notes });
  await applyExtraction(lib, lib.transcript);
  await store.put(lib as never);
  return json(200, await withVideoUrl(lib));
});

route("DELETE", "/api/library/:id", "admin", async (_req, p) => {
  const lib = await getLibrary(p.id);
  if (lib.videoKey) await blob.remove(lib.videoKey).catch(() => {});
  await store.delete(lib.pk, lib.sk);
  return json(200, { ok: true });
});

// --- client-facing program page ---
async function resolvePortalClient(token: string, s: SessionData | null): Promise<Client> {
  if (token === "me") {
    if (s?.role === "client" && s.clientId) return getClient(s.clientId);
    throw new HttpError(401, "Please sign in");
  }
  const t = await store.get<{ pk: string; sk: string; clientId: string }>(K.token(token).pk, "T");
  if (!t) throw new HttpError(404, "This link is no longer valid. Please contact your physiotherapist.");
  const c = await getClient(t.clientId);
  if (c.archived) throw new HttpError(404, "This link is no longer valid. Please contact your physiotherapist.");
  return c;
}

route("GET", "/api/portal/:token", "any", async (_req, p, s) => {
  const c = await resolvePortalClient(p.token, s);
  const active = await Promise.all(activeSorted(await clientExercises(c.id)).map(presentExercise));
  return json(200, {
    clinicName: config.clinicName,
    therapistName: config.therapistName,
    clientFirstName: c.name.split(" ")[0],
    updatedAt: c.lastSentAt,
    exercises: active.map((e) => ({ id: e.id, ...fieldsOf(e), videoUrl: e.videoUrl, videoExpired: e.videoExpired })),
  });
});

route("GET", "/api/portal/:token/program.pdf", "any", async (_req, p, s) => {
  const c = await resolvePortalClient(p.token, s);
  const active = activeSorted(await clientExercises(c.id));
  const pdf = await programPdf(c.name, active.map(fieldsOf), `${config.appUrl}/p/${c.accessToken}`);
  return { status: 200, headers: { "content-type": "application/pdf", "content-disposition": 'inline; filename="home-exercises.pdf"', "cache-control": "no-store" }, body: pdf };
});

export async function handle(req: Req): Promise<Res> {
  try {
    if (process.env.ORIGIN_VERIFY && req.headers["x-origin-verify"] !== process.env.ORIGIN_VERIFY) {
      // Only accept requests that came through our CloudFront distribution.
      throw new HttpError(403, "Forbidden");
    }
    for (const r of routes) {
      if (r.method !== req.method) continue;
      const m = req.path.match(r.re);
      if (!m) continue;
      const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
      const session = await readSession(req.headers.cookie);
      if (r.role === "admin" && session?.role !== "admin") throw new HttpError(401, "Please sign in");
      if (req.method !== "GET" && r.role === "admin") {
        // CSRF guard: state-changing admin calls must come from our own pages.
        const origin = req.headers.origin;
        if (origin && config.mode === "aws" && origin !== config.appUrl) throw new HttpError(403, "Bad origin");
      }
      return await r.h(req, params, session);
    }
    throw new HttpError(404, "Not found");
  } catch (e) {
    if (e instanceof HttpError) return json(e.status, { error: e.message });
    console.error(e);
    return json(500, { error: "Something went wrong. Please try again." });
  }
}

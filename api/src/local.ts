/**
 * Local demo server: runs the same API on http://localhost:8787 with data stored in .local-data/.
 * No AWS needed. Emails are written to .local-data/outbox/ and sign-in links are printed here.
 */
import { createServer } from "node:http";
import { handle } from "./app.js";
import { blob, LocalBlob } from "./blob.js";
import { config } from "./config.js";

const PORT = Number(process.env.PORT ?? 8787);

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const raw = Buffer.concat(chunks);

  if (url.pathname.startsWith("/local-blob/")) {
    const key = decodeURIComponent(url.pathname.slice("/local-blob/".length));
    const local = blob as LocalBlob;
    const ok = local.verify(req.method!, key, Number(url.searchParams.get("exp")), url.searchParams.get("sig") ?? "");
    if (!ok) { res.writeHead(403).end("forbidden"); return; }
    if (req.method === "PUT") { local.write(key, raw); res.writeHead(200).end(); return; }
    const data = await local.read(key);
    if (!data) { res.writeHead(404).end(); return; }
    const type = key.endsWith(".webm") ? "video/webm" : key.endsWith(".mov") ? "video/quicktime" : "video/mp4";
    const range = req.headers.range?.match(/bytes=(\d*)-(\d*)/);
    if (range) {
      const start = Number(range[1] || 0), end = range[2] ? Number(range[2]) : data.length - 1;
      res.writeHead(206, { "content-type": type, "content-range": `bytes ${start}-${end}/${data.length}`, "accept-ranges": "bytes", "content-length": end - start + 1 });
      res.end(data.subarray(start, end + 1));
    } else {
      res.writeHead(200, { "content-type": type, "accept-ranges": "bytes", "content-length": data.length }).end(data);
    }
    return;
  }

  const headers: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(req.headers)) headers[k] = Array.isArray(v) ? v.join(", ") : v;
  const out = await handle({
    method: req.method ?? "GET",
    path: url.pathname,
    query: Object.fromEntries(url.searchParams),
    headers,
    body: raw.toString("utf8"),
  });
  const h: Record<string, string | string[]> = { ...(out.headers ?? {}) };
  if (out.cookies?.length) h["set-cookie"] = out.cookies;
  res.writeHead(out.status, h).end(out.body ?? "");
}).listen(PORT, () => {
  console.log(`API (demo mode) on http://localhost:${PORT} — data in ${config.localDataDir}/`);
});

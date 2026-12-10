import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import { config } from "./config.js";
import type { ExerciseFields } from "./types.js";
import { escapeHtml } from "./util.js";

/** "3 sets × 10 reps · Hold 5 sec · Tempo 2 up / 4 down · Daily" */
export function dosage(f: ExerciseFields): string[] {
  const parts: string[] = [];
  const reps = /^\d+(\s*[–-]\s*\d+)?$/.test(f.reps) ? `${f.reps} reps` : f.reps;
  if (f.sets && f.reps) parts.push(`${f.sets} sets × ${reps}`);
  else if (f.sets) parts.push(`${f.sets} sets`);
  else if (f.reps) parts.push(reps);
  if (f.hold) parts.push(`Hold ${f.hold}`);
  if (f.tempo) parts.push(`Tempo ${f.tempo}`);
  if (f.frequency) parts.push(f.frequency);
  return parts;
}

const longDate = (d = new Date()) => d.toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric", timeZone: "America/Vancouver" });

export function programEmail(clientName: string, exercises: ExerciseFields[], programUrl: string) {
  const first = clientName.split(" ")[0];
  const rows = exercises.map((e, i) => `
    <tr><td style="padding:16px 0;border-top:1px solid #e5e7eb">
      <div style="font-size:17px;font-weight:600;color:#111827">${i + 1}. ${escapeHtml(e.name || "Exercise")}</div>
      <div style="margin-top:4px;color:#0f766e;font-weight:600">${escapeHtml(dosage(e).join(" · "))}</div>
      ${e.cues.length ? `<ul style="margin:8px 0 0;padding-left:20px;color:#374151">${e.cues.map((c) => `<li style="margin:2px 0">${escapeHtml(c)}</li>`).join("")}</ul>` : ""}
      ${e.notes ? `<div style="margin-top:6px;color:#4b5563;font-style:italic">${escapeHtml(e.notes)}</div>` : ""}
    </td></tr>`).join("");
  const html = `<!doctype html><html><body style="margin:0;background:#f3f4f6;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f3f4f6;padding:24px 12px"><tr><td align="center">
  <table width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:12px;padding:28px">
    <tr><td style="font-size:13px;letter-spacing:.06em;text-transform:uppercase;color:#0f766e;font-weight:700">${escapeHtml(config.clinicName)}</td></tr>
    <tr><td style="padding-top:8px;font-size:22px;font-weight:700;color:#111827">Your home exercise program</td></tr>
    <tr><td style="padding:8px 0 16px;color:#374151;font-size:15px">Hi ${escapeHtml(first)}, here are your exercises from today (${longDate()}). Tap the button to watch the videos.</td></tr>
    <tr><td align="center" style="padding-bottom:12px"><a href="${programUrl}" style="display:inline-block;background:#0f766e;color:#fff;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:8px">View my exercises and videos</a></td></tr>
    ${rows}
    <tr><td style="padding-top:20px;border-top:1px solid #e5e7eb;color:#6b7280;font-size:13px">A printable PDF is attached. If anything causes pain or you have questions, reply to this email.<br><br>${escapeHtml(config.therapistName)}<br>${escapeHtml(config.clinicName)}</td></tr>
  </table>
  <div style="max-width:560px;color:#9ca3af;font-size:11px;padding:12px">This link is private to you. Please don't forward this email.</div>
  </td></tr></table></body></html>`;
  const text = [
    `${config.clinicName} — Your home exercise program (${longDate()})`,
    "",
    `Hi ${first},`,
    "",
    `Watch your exercise videos here: ${programUrl}`,
    "",
    ...exercises.flatMap((e, i) => [
      `${i + 1}. ${e.name || "Exercise"}`,
      `   ${dosage(e).join(" · ")}`,
      ...e.cues.map((c) => `   - ${c}`),
      ...(e.notes ? [`   Note: ${e.notes}`] : []),
      "",
    ]),
    "A printable PDF is attached. If anything causes pain or you have questions, reply to this email.",
    "",
    config.therapistName,
    config.clinicName,
  ].join("\n");
  return { subject: `Your home exercises from ${config.clinicName}`, html, text };
}

/** Short bullet summary to paste into the Jane chart note. */
export function janeSummary(exercises: ExerciseFields[], opts: { emailedTo?: string } = {}): string {
  const lines = [`HEP${opts.emailedTo ? " (emailed to client with videos)" : ""}:`];
  for (const e of exercises) {
    const d = dosage(e).join(", ");
    lines.push(`- ${e.name || "Exercise"}${d ? `: ${d}` : ""}`);
  }
  return lines.join("\n");
}

/** pdf-lib's standard fonts only support WinAnsi characters. */
const safe = (s: string) => s
  .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/×/g, "x").replace(/·/g, "|")
  .replace(/[^\x20-\x7e\xa0-\xff]/g, "");

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of safe(text).split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) > width && line) { out.push(line); line = word; } else line = next;
  }
  if (line) out.push(line);
  return out;
}

export async function programPdf(clientName: string, exercises: ExerciseFields[], programUrl: string): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const teal = rgb(0.06, 0.46, 0.43), grey = rgb(0.3, 0.3, 0.33);
  const W = 612, H = 792, M = 54, maxW = W - 2 * M;
  let page = pdf.addPage([W, H]);
  let y = H - M;
  const ensure = (h: number) => { if (y - h < M) { page = pdf.addPage([W, H]); y = H - M; } };
  const draw = (t: string, f: PDFFont, size: number, color = rgb(0.07, 0.09, 0.15), indent = 0) => {
    for (const l of wrap(t, f, size, maxW - indent)) {
      ensure(size + 4);
      page.drawText(l, { x: M + indent, y: y - size, size, font: f, color });
      y -= size + 4;
    }
  };
  draw(config.clinicName.toUpperCase(), bold, 10, teal);
  y -= 4;
  draw("Home Exercise Program", bold, 20);
  draw(`${clientName}  |  ${longDate()}`, font, 11, grey);
  draw(`Videos: ${programUrl}`, font, 9, grey);
  y -= 10;
  exercises.forEach((e, i) => {
    ensure(60);
    page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.5, color: rgb(0.85, 0.86, 0.88) });
    y -= 10;
    draw(`${i + 1}. ${e.name || "Exercise"}`, bold, 13);
    const d = dosage(e).join("  |  ");
    if (d) draw(d, bold, 10.5, teal);
    for (const c of e.cues) draw(`•  ${c}`.replace("•", "-"), font, 10.5, grey, 10);
    if (e.notes) draw(`Note: ${e.notes}`, font, 10.5, grey, 10);
    y -= 8;
  });
  y -= 6;
  draw("Stop and contact your physiotherapist if an exercise causes sharp or increasing pain.", font, 9, grey);
  return Buffer.from(await pdf.save());
}

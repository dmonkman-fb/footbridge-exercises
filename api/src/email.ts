import { SESv2Client, SendEmailCommand } from "@aws-sdk/client-sesv2";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { config } from "./config.js";

export interface Mail {
  to: string;
  subject: string;
  html: string;
  text: string;
  attachments?: { filename: string; contentType: string; data: Buffer }[];
}

const b64 = (s: string | Buffer) => Buffer.from(s).toString("base64").replace(/.{76}/g, "$&\r\n");
const encodeHeader = (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s).toString("base64")}?=`);

export function buildMime(m: Mail): string {
  const mixed = "mixed_" + randomBytes(8).toString("hex");
  const alt = "alt_" + randomBytes(8).toString("hex");
  const from = `${encodeHeader(config.clinicName)} <${config.fromEmail}>`;
  const lines = [
    `From: ${from}`,
    `To: ${m.to}`,
    `Reply-To: ${config.fromEmail}`,
    `Subject: ${encodeHeader(m.subject)}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/mixed; boundary="${mixed}"`,
    "",
    `--${mixed}`,
    `Content-Type: multipart/alternative; boundary="${alt}"`,
    "",
    `--${alt}`,
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    b64(m.text),
    `--${alt}`,
    "Content-Type: text/html; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    b64(m.html),
    `--${alt}--`,
  ];
  for (const a of m.attachments ?? []) {
    lines.push(
      `--${mixed}`,
      `Content-Type: ${a.contentType}; name="${a.filename}"`,
      `Content-Disposition: attachment; filename="${a.filename}"`,
      "Content-Transfer-Encoding: base64",
      "",
      b64(a.data),
    );
  }
  lines.push(`--${mixed}--`, "");
  return lines.join("\r\n");
}

export async function sendMail(m: Mail): Promise<void> {
  const raw = buildMime(m);
  if (config.mode === "aws") {
    const ses = new SESv2Client({ region: config.region });
    await ses.send(new SendEmailCommand({ Content: { Raw: { Data: Buffer.from(raw) } } }));
    return;
  }
  // Local/demo mode: write the email to disk instead of sending it.
  const dir = join(config.localDataDir, "outbox");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${Date.now()}-${m.to.replace(/[^a-z0-9@.]/gi, "_")}.eml`);
  writeFileSync(file, raw);
  writeFileSync(file.replace(/\.eml$/, ".html"), m.html);
  console.log(`[email] to=${m.to} subject="${m.subject}" saved to ${file}`);
}

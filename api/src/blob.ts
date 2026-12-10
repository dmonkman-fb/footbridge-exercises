import { S3Client, GetObjectCommand, PutObjectCommand, PutObjectTaggingCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { createHmac } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { config } from "./config.js";

/** Video storage. Browsers upload and play videos directly via short-lived signed URLs. */
export interface Blob {
  uploadUrl(key: string, contentType: string): Promise<string>;
  downloadUrl(key: string, opts?: { filename?: string }): Promise<string>;
  read(key: string): Promise<Buffer | undefined>;
  /** retention=standard (auto-deleted after the retention period) or retention=keep. */
  setRetention(key: string, keep: boolean): Promise<void>;
  remove(key: string): Promise<void>;
}

class S3Blob implements Blob {
  private s3 = new S3Client({ region: config.region });
  constructor(private bucket: string) {}
  uploadUrl(key: string, contentType: string) {
    return getSignedUrl(this.s3, new PutObjectCommand({ Bucket: this.bucket, Key: key, ContentType: contentType }), { expiresIn: 3600 });
  }
  downloadUrl(key: string, opts?: { filename?: string }) {
    return getSignedUrl(this.s3, new GetObjectCommand({
      Bucket: this.bucket,
      Key: key,
      ResponseContentDisposition: opts?.filename ? `attachment; filename="${opts.filename}"` : undefined,
    }), { expiresIn: 6 * 3600 });
  }
  async read(key: string) {
    try {
      const r = await this.s3.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
      return Buffer.from(await r.Body!.transformToByteArray());
    } catch (e) {
      if ((e as Error).name === "NoSuchKey") return undefined;
      throw e;
    }
  }
  async setRetention(key: string, keep: boolean) {
    await this.s3.send(new PutObjectTaggingCommand({
      Bucket: this.bucket, Key: key,
      Tagging: { TagSet: [{ Key: "retention", Value: keep ? "keep" : "standard" }] },
    }));
  }
  async remove(key: string) {
    await this.s3.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }
}

/** Local disk storage, served by the local dev server at /local-blob/... with HMAC-signed URLs. */
export class LocalBlob implements Blob {
  constructor(private dir: string, private secret = "local-dev-secret") {}
  private path(key: string) {
    if (key.includes("..")) throw new Error("bad key");
    return join(this.dir, "blobs", key);
  }
  sign(method: string, key: string, exp: number) {
    return createHmac("sha256", this.secret).update(`${method}:${key}:${exp}`).digest("base64url");
  }
  verify(method: string, key: string, exp: number, sig: string) {
    return exp > Date.now() / 1000 && this.sign(method, key, exp) === sig;
  }
  private url(method: string, key: string) {
    const exp = Math.floor(Date.now() / 1000) + 6 * 3600;
    return `/local-blob/${key}?exp=${exp}&sig=${this.sign(method, key, exp)}`;
  }
  async uploadUrl(key: string) { return this.url("PUT", key); }
  async downloadUrl(key: string) { return this.url("GET", key); }
  async read(key: string) { return existsSync(this.path(key)) ? readFileSync(this.path(key)) : undefined; }
  write(key: string, data: Buffer) {
    mkdirSync(dirname(this.path(key)), { recursive: true });
    writeFileSync(this.path(key), data);
  }
  async setRetention() {}
  async remove(key: string) { rmSync(this.path(key), { force: true }); }
}

export const blob: Blob = config.mode === "aws" ? new S3Blob(config.bucketName) : new LocalBlob(config.localDataDir);

import { TranscribeClient, StartTranscriptionJobCommand, GetTranscriptionJobCommand, type MediaFormat } from "@aws-sdk/client-transcribe";
import { config } from "./config.js";
import { blob } from "./blob.js";

export type JobStatus = { state: "running" } | { state: "done"; transcript: string } | { state: "failed"; reason: string };

export interface Transcriber {
  start(jobName: string, videoKey: string, contentType: string): Promise<void>;
  check(jobName: string): Promise<JobStatus>;
}

function mediaFormat(contentType: string): MediaFormat {
  if (contentType.includes("webm")) return "webm";
  if (contentType.includes("ogg")) return "ogg";
  if (contentType.includes("wav")) return "wav";
  if (contentType.includes("m4a") || contentType.includes("x-m4a")) return "m4a";
  // iPhone recordings (video/mp4 and video/quicktime) use the MPEG-4 container.
  return "mp4";
}

/** Amazon Transcribe in ca-central-1: audio stays in Canada. */
class AwsTranscriber implements Transcriber {
  private client = new TranscribeClient({ region: config.region });

  async start(jobName: string, videoKey: string, contentType: string) {
    await this.client.send(new StartTranscriptionJobCommand({
      TranscriptionJobName: jobName,
      LanguageCode: (process.env.TRANSCRIBE_LANGUAGE ?? "en-US") as "en-US",
      MediaFormat: mediaFormat(contentType),
      Media: { MediaFileUri: `s3://${config.bucketName}/${videoKey}` },
      OutputBucketName: config.bucketName,
      OutputKey: `transcripts/${jobName}.json`,
    }));
  }

  async check(jobName: string): Promise<JobStatus> {
    const r = await this.client.send(new GetTranscriptionJobCommand({ TranscriptionJobName: jobName }));
    const job = r.TranscriptionJob;
    if (job?.TranscriptionJobStatus === "FAILED") return { state: "failed", reason: job.FailureReason ?? "Transcription failed" };
    if (job?.TranscriptionJobStatus !== "COMPLETED") return { state: "running" };
    const raw = await blob.read(`transcripts/${jobName}.json`);
    if (!raw) return { state: "failed", reason: "Transcript file missing" };
    const json = JSON.parse(raw.toString("utf8"));
    const text: string = (json.results?.transcripts ?? []).map((t: { transcript: string }) => t.transcript).join(" ");
    return { state: "done", transcript: text.trim() };
  }
}

/**
 * Local/demo stand-in: no speech recognition, returns a sample transcript after a short delay
 * so the full flow can be tried. Edit the transcript in the review screen to test the AI.
 */
class DemoTranscriber implements Transcriber {
  private started = new Map<string, number>();
  async start(jobName: string) { this.started.set(jobName, Date.now()); }
  async check(jobName: string): Promise<JobStatus> {
    const t = this.started.get(jobName) ?? 0;
    if (Date.now() - t < 2500) return { state: "running" };
    const samples = [
      "Okay so this is a glute bridge. Feet flat, squeeze your bum and lift up, hold it at the top for about five seconds and lower slowly. Let's do three sets of ten, once a day. Keep your ribs down, don't arch your back.",
      "Next one is a clamshell, lying on your side, knees bent. Lift the top knee, keep your feet together. Two to three sets of fifteen on each side, every other day. Slow on the way down, about three seconds. Don't let your hips roll back.",
      "This is a calf raise on the step. Up on two, down slow for four. Three sets of twelve, twice a day. Hold the rail for balance and go all the way down to get the stretch.",
    ];
    return { state: "done", transcript: samples[Math.abs(hash(jobName)) % samples.length] };
  }
}

function hash(s: string) {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0;
  return h;
}

export const transcriber: Transcriber = config.mode === "aws" ? new AwsTranscriber() : new DemoTranscriber();

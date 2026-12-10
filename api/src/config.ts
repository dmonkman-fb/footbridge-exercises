/** Runtime configuration. In AWS these come from Lambda environment variables set by the CDK stack. */
const env = process.env;

export const config = {
  /** "aws" in Lambda; "local" for the laptop/demo server. */
  mode: (env.APP_MODE ?? "local") as "aws" | "local",
  region: env.AWS_REGION ?? "ca-central-1",
  tableName: env.TABLE_NAME ?? "",
  bucketName: env.BUCKET_NAME ?? "",
  /** Public base URL of the app, e.g. https://exercises.footbridgeclinic.com */
  appUrl: (env.APP_URL ?? "http://localhost:5173").replace(/\/$/, ""),
  /** Only this address can sign in as the physiotherapist. */
  adminEmail: (env.ADMIN_EMAIL ?? "dmonkman@footbridgeclinic.com").toLowerCase(),
  fromEmail: env.FROM_EMAIL ?? "dmonkman@footbridgeclinic.com",
  clinicName: env.CLINIC_NAME ?? "Footbridge Clinic",
  therapistName: env.THERAPIST_NAME ?? "Your physiotherapist",
  /** Claude on Amazon Bedrock (Mantle endpoint). */
  claudeModel: env.CLAUDE_MODEL ?? "anthropic.claude-opus-5-5",
  claudeFallbackModel: env.CLAUDE_FALLBACK_MODEL ?? "anthropic.claude-opus-4-8",
  /** Set to "off" to skip Claude and use only the built-in rule-based extractor. */
  claudeEnabled: (env.CLAUDE_ENABLED ?? (env.APP_MODE === "aws" ? "on" : "off")) === "on",
  videoRetentionDays: Number(env.VIDEO_RETENTION_DAYS ?? 365),
  localDataDir: env.LOCAL_DATA_DIR ?? ".local-data",
};

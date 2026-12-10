import { AnthropicBedrockMantle } from "@anthropic-ai/bedrock-sdk";
import Anthropic, { betaRefusalFallbackMiddleware, BetaFallbackState } from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import * as z from "zod/v4";
import { config } from "./config.js";
import { extractWithRules } from "./rules.js";
import type { ExerciseFields } from "./types.js";

const Schema = z.object({
  name: z.string().describe("Exercise name, Title Case, e.g. 'Glute Bridge'. Empty if not said."),
  sets: z.string().describe("e.g. '3' or '2–3'. Empty if not said."),
  reps: z.string().describe("e.g. '10', '10 each side', '8–12'. Empty if not said."),
  hold: z.string().describe("e.g. '5 sec', '30 sec'. Empty if not said."),
  tempo: z.string().describe("e.g. '2 up / 4 down', 'slow lowering, 3 sec'. Empty if not said."),
  frequency: z.string().describe("e.g. 'Daily', '2x per day', 'Every other day', '3x per week'. Empty if not said."),
  cues: z.array(z.string()).describe("Short coaching cues for the client, 2–6 bullet points, written to the client ('Keep your ribs down')."),
  uncertain: z.array(z.enum(["name", "sets", "reps", "hold", "tempo", "frequency", "cues"]))
    .describe("Fields you guessed, inferred loosely, or could not find."),
});

const SYSTEM = `You help a physiotherapist turn what they said while filming an exercise demonstration into a home exercise card for their client.

The input is an automatic speech-to-text transcript recorded in a clinic, so expect casual speech, filler words, background noise and transcription mistakes (for example "said" for "set", "rep" heard as "rap"). Interpret it the way a physiotherapist would.

Rules:
- Only include parameters the physiotherapist actually stated or clearly implied. Leave a field as an empty string rather than inventing a typical value, and list it in "uncertain".
- Also list a field in "uncertain" if you had to interpret unclear wording.
- Normalise numbers to digits and use the example formats given for each field.
- Cues are short, plain-language instructions addressed to the client, based on what was said. Do not add medical advice that was not said.
- Never include anyone's name or other personal details in any field.`;

let client: AnthropicBedrockMantle | null = null;
function getClient() {
  client ??= new AnthropicBedrockMantle({
    awsRegion: config.region,
    // If Claude declines (very unlikely for exercise text), retry once on another model.
    middleware: [betaRefusalFallbackMiddleware([{ model: config.claudeFallbackModel }])],
  });
  return client;
}

async function extractWithClaude(transcript: string) {
  const response = await getClient().beta.messages.parse(
    {
      model: config.claudeModel,
      max_tokens: 4000,
      system: SYSTEM,
      output_config: { effort: "low", format: betaZodOutputFormat(Schema) },
      messages: [{ role: "user", content: `Transcript:\n<transcript>\n${transcript}\n</transcript>` }],
    },
    { fallbackState: new BetaFallbackState() },
  );
  if (response.stop_reason === "refusal" || !response.parsed_output) return null;
  return response.parsed_output;
}

export interface Extraction { fields: Omit<ExerciseFields, "notes">; uncertain: string[]; by: "claude" | "rules" }

export async function extractExercise(transcript: string): Promise<Extraction> {
  if (config.claudeEnabled && transcript.trim()) {
    try {
      const out = await extractWithClaude(transcript);
      if (out) {
        const { uncertain, ...fields } = out;
        return { fields, uncertain, by: "claude" };
      }
    } catch (e) {
      if (e instanceof Anthropic.APIError) console.error(`Claude API error ${e.status}: ${e.message}`);
      else console.error("Claude extraction failed", e);
    }
  }
  const r = extractWithRules(transcript);
  const { notes: _notes, ...fields } = r.fields;
  return { fields, uncertain: r.uncertain, by: "rules" };
}

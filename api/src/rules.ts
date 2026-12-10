import { EMPTY_FIELDS, type ExerciseFields } from "./types.js";

/**
 * Rule-based extractor. Used as a safety net when the AI step is unavailable, and in local demo mode.
 * It only catches clearly stated numbers; everything it can't find is left blank and flagged.
 */
const WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19, twenty: 20, "twenty five": 25, thirty: 30, forty: 40, "forty five": 45, fifty: 50, sixty: 60,
};
const NUM = `(\\d+|${Object.keys(WORDS).sort((a, b) => b.length - a.length).join("|")})`;
const toNum = (s: string) => (/^\d+$/.test(s) ? s : String(WORDS[s.toLowerCase()] ?? s));
const RANGE = `${NUM}(?:\\s*(?:to|-|or)\\s*${NUM})?`;
const fmt = (a: string, b?: string) => (b ? `${toNum(a)}–${toNum(b)}` : toNum(a));

export function extractWithRules(transcript: string): { fields: ExerciseFields; uncertain: string[] } {
  const t = " " + transcript.toLowerCase().replace(/[,.!?]/g, " ").replace(/\s+/g, " ") + " ";
  const f: ExerciseFields = { ...EMPTY_FIELDS, cues: [] };
  let m: RegExpMatchArray | null;

  if ((m = t.match(new RegExp(`${RANGE} sets? (?:of )?${RANGE}`))))
    { f.sets = fmt(m[1], m[2]); f.reps = fmt(m[3], m[4]); }
  else if ((m = t.match(new RegExp(`${RANGE} by ${RANGE}`)))) { f.sets = fmt(m[1], m[2]); f.reps = fmt(m[3], m[4]); }
  else {
    if ((m = t.match(new RegExp(`${RANGE} sets?`)))) f.sets = fmt(m[1], m[2]);
    if ((m = t.match(new RegExp(`${RANGE} (?:reps?|repetitions|times)`)))) f.reps = fmt(m[1], m[2]);
  }
  if (f.reps && /(each|per|every) (side|leg|arm)/.test(t)) f.reps += " each side";

  if ((m = t.match(new RegExp(`hold(?: it| that)?(?: [a-z]+){0,4}? (?:for )?(?:about |around )?${RANGE} ?(seconds?|secs?|s|minutes?)`))))
    f.hold = `${fmt(m[1], m[2])} ${m[3].startsWith("m") ? "min" : "sec"}`;

  if ((m = t.match(new RegExp(`up (?:on |for )?${NUM}[^0-9]{0,25}down (?:on |for |slow (?:for )?)?${NUM}`))))
    f.tempo = `${toNum(m[1])} up / ${toNum(m[2])} down`;
  else if ((m = t.match(new RegExp(`(?:slow|lower)[a-z ]{0,25}?${NUM} seconds?`)))) f.tempo = `${toNum(m[1])} sec lowering`;

  const freq: [RegExp, string][] = [
    [/three times (?:a|per) day/, "3x per day"], [/twice (?:a|per) day|two times (?:a|per) day/, "2x per day"],
    [/once (?:a|per) day|every day|daily|one time (?:a|per) day/, "Daily"], [/every other day/, "Every other day"],
    [new RegExp(`${NUM} times (?:a|per) week`), "$1x per week"], [/once (?:a|per) week/, "1x per week"],
  ];
  for (const [re, label] of freq) {
    if ((m = t.match(re))) { f.frequency = label.replace("$1", m[1] ? toNum(m[1]) : ""); break; }
  }

  const nm = transcript.match(/(?:this is|this one is|next one is|next is|called|we're doing|let's do) (?:a |an |the |your |some )?([a-z' -]{3,40}?)(?=[.,]| on | with | for | where | lying| standing| sitting|$)/i);
  if (nm && !/\d|sets?\b|reps?\b/.test(nm[1])) f.name = nm[1].trim().replace(/\b\w/g, (c) => c.toUpperCase());

  const sentences = transcript.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
  f.cues = sentences
    .filter((s) => /\b(keep|don't|do not|make sure|squeeze|slow|avoid|feel|try to|remember|go all the way|hold the)\b/i.test(s))
    .map((s) => s.replace(/[.!]+$/, ""))
    .slice(0, 5);

  const uncertain = (["name", "sets", "reps", "hold", "tempo", "frequency"] as const).filter((k) => !f[k]);
  return { fields: f, uncertain };
}

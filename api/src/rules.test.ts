import { test } from "node:test";
import assert from "node:assert/strict";
import { extractWithRules } from "./rules.js";
import { janeSummary, programPdf, programEmail } from "./render.js";

test("bridge transcript", () => {
  const { fields: f } = extractWithRules("Okay so this is a glute bridge. Feet flat, squeeze your bum and lift up, hold it at the top for about five seconds and lower slowly. Let's do three sets of ten, once a day. Keep your ribs down, don't arch your back.");
  assert.equal(f.name, "Glute Bridge");
  assert.equal(f.sets, "3");
  assert.equal(f.reps, "10");
  assert.equal(f.hold, "5 sec");
  assert.equal(f.frequency, "Daily");
  assert.ok(f.cues.some((c) => c.includes("ribs down")));
});

test("clamshell transcript", () => {
  const { fields: f } = extractWithRules("Next one is a clamshell, lying on your side, knees bent. Two to three sets of fifteen on each side, every other day. Slow on the way down, about three seconds.");
  assert.equal(f.name, "Clamshell");
  assert.equal(f.sets, "2–3");
  assert.equal(f.reps, "15 each side");
  assert.equal(f.frequency, "Every other day");
});

test("calf raise tempo", () => {
  const { fields: f } = extractWithRules("This is a calf raise on the step. Up on two, down slow for four. Three sets of twelve, twice a day.");
  assert.equal(f.name, "Calf Raise");
  assert.equal(f.tempo, "2 up / 4 down");
  assert.equal(f.frequency, "2x per day");
});

test("unclear speech leaves blanks flagged", () => {
  const r = extractWithRules("yeah just keep doing that one like we did");
  assert.ok(r.uncertain.includes("sets"));
  assert.equal(r.fields.sets, "");
});

test("summary, email and pdf render", async () => {
  const ex = [{ name: "Glute Bridge", sets: "3", reps: "10", hold: "5 sec", tempo: "", frequency: "Daily", cues: ["Keep ribs down – don’t arch"], notes: "" }];
  assert.equal(janeSummary(ex, { emailedTo: "a@b.c" }), "HEP (emailed to client with videos):\n- Glute Bridge: 3 sets × 10 reps, Hold 5 sec, Daily");
  assert.ok(programEmail("Sam Lee", ex, "https://x/p/t").html.includes("Hi Sam"));
  const pdf = await programPdf("Sam Lee", ex, "https://x/p/t");
  assert.equal(pdf.subarray(0, 4).toString(), "%PDF");
});

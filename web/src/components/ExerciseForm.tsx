import { useEffect, useState } from "react";
import { FIELD_LABELS, type Fields } from "../api";

/** Editable exercise fields. Saves each field when you leave it. Fields the AI was unsure about are highlighted. */
export function ExerciseForm({ value, uncertain = [], onSave, disabled }: {
  value: Fields;
  uncertain?: string[];
  onSave: (patch: Partial<Fields>) => void;
  disabled?: boolean;
}) {
  const [f, setF] = useState(value);
  const [cuesText, setCuesText] = useState(value.cues.join("\n"));
  useEffect(() => { setF(value); setCuesText(value.cues.join("\n")); }, [value]);

  const flag = (k: string) => (uncertain.includes(k) ? " uncertain" : "");
  const commit = (k: keyof Fields) => { if (f[k] !== value[k]) onSave({ [k]: f[k] }); };

  return (
    <div className="form">
      <label className={"field" + flag("name")}>
        <span>Exercise name</span>
        <input value={f.name} disabled={disabled} placeholder="e.g. Glute bridge"
          onChange={(e) => setF({ ...f, name: e.target.value })} onBlur={() => commit("name")} />
      </label>
      <div className="grid">
        {FIELD_LABELS.map(([k, label, ph]) => (
          <label key={k} className={"field" + flag(k)}>
            <span>{label}</span>
            <input value={f[k] as string} disabled={disabled} placeholder={uncertain.includes(k) ? "Not mentioned" : `e.g. ${ph}`}
              onChange={(e) => setF({ ...f, [k]: e.target.value })} onBlur={() => commit(k)} />
          </label>
        ))}
      </div>
      <label className={"field" + flag("cues")}>
        <span>Cues <em>(one per line)</em></span>
        <textarea rows={Math.max(3, cuesText.split("\n").length)} value={cuesText} disabled={disabled}
          placeholder={"Keep your ribs down\nSlow on the way down"}
          onChange={(e) => setCuesText(e.target.value)}
          onBlur={() => {
            const cues = cuesText.split("\n").map((s) => s.replace(/^[-•*]\s*/, "").trim()).filter(Boolean);
            if (cues.join("\n") !== value.cues.join("\n")) onSave({ cues });
          }} />
      </label>
      <label className="field">
        <span>Note to client <em>(optional)</em></span>
        <input value={f.notes} disabled={disabled} placeholder="e.g. Stop if pain goes above 3/10"
          onChange={(e) => setF({ ...f, notes: e.target.value })} onBlur={() => commit("notes")} />
      </label>
      {uncertain.length > 0 && <p className="hint uncertain-hint">Highlighted fields: the AI wasn't sure. Please check them.</p>}
    </div>
  );
}

export function Transcript({ text, onRerun }: { text?: string; onRerun: (t: string) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [t, setT] = useState(text ?? "");
  const [busy, setBusy] = useState(false);
  useEffect(() => setT(text ?? ""), [text]);
  return (
    <details className="transcript" open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary>What the app heard</summary>
      <textarea rows={4} value={t} onChange={(e) => setT(e.target.value)} />
      <div className="row">
        <span className="hint">Fix the wording, then re-run to refill the fields.</span>
        <button className="btn small" disabled={busy} onClick={async () => { setBusy(true); await onRerun(t).finally(() => setBusy(false)); }}>
          {busy ? "Working…" : "Re-run AI"}
        </button>
      </div>
    </details>
  );
}

export function ProcessingBadge({ p, error }: { p: string; error?: string }) {
  if (p === "ready") return null;
  const label: Record<string, string> = {
    awaiting_upload: "Uploading…",
    transcribing: "Listening to the audio…",
    extracting: "Filling in the details…",
    error: error ?? "Something went wrong",
  };
  return <div className={"badge " + (p === "error" ? "bad" : "working")}>{p !== "error" && <i className="spinner" />}{label[p] ?? p}</div>;
}

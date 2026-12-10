import { useEffect, useRef, useState } from "react";

/** Full-screen in-app camera. Records a compact MP4 (on iPhone) with sound. */
export function Recorder({ onDone, onCancel }: { onDone: (file: Blob, type: string) => void; onCancel: () => void }) {
  const live = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const [facing, setFacing] = useState<"environment" | "user">("environment");
  const [state, setState] = useState<"starting" | "ready" | "recording" | "review" | "error">("starting");
  const [error, setError] = useState("");
  const [seconds, setSeconds] = useState(0);
  const [result, setResult] = useState<{ blob: Blob; url: string; type: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        stream.current?.getTracks().forEach((t) => t.stop());
        const s = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: { echoCancellation: true, noiseSuppression: true },
        });
        if (cancelled) { s.getTracks().forEach((t) => t.stop()); return; }
        stream.current = s;
        if (live.current) { live.current.srcObject = s; await live.current.play().catch(() => {}); }
        setState("ready");
      } catch (e) {
        setError((e as Error).name === "NotAllowedError"
          ? "Camera access was blocked. Allow camera and microphone for this site in Settings, or use “Choose video” instead."
          : "The camera couldn't start. You can use “Choose video” instead.");
        setState("error");
      }
    })();
    return () => { cancelled = true; };
  }, [facing]);

  useEffect(() => () => stream.current?.getTracks().forEach((t) => t.stop()), []);

  useEffect(() => {
    if (state !== "recording") return;
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [state]);

  function start() {
    if (!stream.current) return;
    const type = ["video/mp4", "video/webm;codecs=vp8,opus", "video/webm"].find((t) => MediaRecorder.isTypeSupported(t)) ?? "";
    const r = new MediaRecorder(stream.current, { mimeType: type || undefined, videoBitsPerSecond: 2_500_000 });
    chunks.current = [];
    r.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
    r.onstop = () => {
      const mime = (r.mimeType || type || "video/mp4").split(";")[0];
      const blob = new Blob(chunks.current, { type: mime });
      setResult({ blob, url: URL.createObjectURL(blob), type: mime });
      setState("review");
    };
    r.start(1000);
    rec.current = r;
    setSeconds(0);
    setState("recording");
  }

  const stop = () => rec.current?.state === "recording" && rec.current.stop();
  const retake = () => { if (result) URL.revokeObjectURL(result.url); setResult(null); setState("ready"); };
  const mmss = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

  return (
    <div className="recorder">
      {state === "review" && result ? (
        <video className="recorder-video" src={result.url} controls playsInline autoPlay />
      ) : (
        <video className="recorder-video" ref={live} muted playsInline autoPlay style={{ transform: facing === "user" ? "scaleX(-1)" : undefined }} />
      )}
      {state === "error" && <div className="recorder-msg">{error}</div>}
      {state === "recording" && <div className="recorder-timer">● {mmss}</div>}
      <div className="recorder-bar">
        {state === "review" ? (
          <>
            <button className="btn ghost light" onClick={retake}>Retake</button>
            <button className="btn primary" onClick={() => {
              stream.current?.getTracks().forEach((t) => t.stop());
              onDone(result!.blob, result!.type);
            }}>Use video</button>
          </>
        ) : (
          <>
            <button className="btn ghost light" onClick={() => { stop(); onCancel(); }}>Cancel</button>
            {state === "recording"
              ? <button className="rec-btn stop" aria-label="Stop recording" onClick={stop}><span /></button>
              : <button className="rec-btn" aria-label="Start recording" disabled={state !== "ready"} onClick={start}><span /></button>}
            <button className="btn ghost light" disabled={state === "recording"} onClick={() => setFacing((f) => (f === "user" ? "environment" : "user"))}>Flip</button>
          </>
        )}
      </div>
    </div>
  );
}

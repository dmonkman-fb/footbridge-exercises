import { useRef, useState } from "react";
import { upload } from "../api";
import { Recorder } from "./Recorder";

/**
 * "Film" / "Choose video" buttons. `create` registers the item and returns where to upload;
 * `process` then starts transcription.
 */
export function AddVideo(props: {
  filmLabel?: string;
  create: (contentType: string) => Promise<{ id: string; uploadUrl: string | null }>;
  process: (id: string) => Promise<void>;
  onCreated?: (id: string) => void;
  extra?: React.ReactNode;
}) {
  const [recording, setRecording] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");
  const pick = useRef<HTMLInputElement>(null);

  async function handle(file: Blob, type: string) {
    setRecording(false);
    setError("");
    setProgress(0);
    try {
      const contentType = (type || "video/mp4").split(";")[0];
      const { id, uploadUrl } = await props.create(contentType);
      props.onCreated?.(id);
      if (uploadUrl) await upload(uploadUrl, file, contentType, setProgress);
      await props.process(id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setProgress(null);
    }
  }

  return (
    <div className="add-video">
      <div className="row wrap">
        <button className="btn primary big" disabled={progress !== null} onClick={() => setRecording(true)}>
          ● {props.filmLabel ?? "Film exercise"}
        </button>
        <button className="btn" disabled={progress !== null} onClick={() => pick.current?.click()}>Choose video</button>
        {props.extra}
        <input ref={pick} type="file" accept="video/*" hidden onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) handle(f, f.type || "video/mp4");
        }} />
      </div>
      {progress !== null && (
        <div className="progress"><div style={{ width: `${Math.round(progress * 100)}%` }} /><span>Uploading… {Math.round(progress * 100)}%</span></div>
      )}
      {error && <p className="error">{error}</p>}
      {recording && <Recorder onDone={handle} onCancel={() => setRecording(false)} />}
    </div>
  );
}

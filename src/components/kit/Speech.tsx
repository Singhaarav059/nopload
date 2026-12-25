"use client";
import { useEffect, useRef, useState } from "react";
export type TimedLine = { start: number; end: number; label: string };
export function saveTranscript(lines: TimedLine[]) {
  const time = (s: number) => new Date(Math.round(1000 * s)).toISOString().slice(11, 23);
  const body = lines
    .map(
      (x) =>
        time(x.start) +
        " --> " +
        time(x.end) +
        "\n" +
        x.label.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replace(/\n+/g, " "),
    )
    .join("\n\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["WEBVTT\n\n", body, "\n"], { type: "text/vtt" }));
  a.download = "transcript.vtt";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
export function Speech({ blob, done }: { blob: Blob; done: (cues: TimedLine[]) => void }) {
  const [language, lang] = useState("en");
  const [message, set] = useState("");
  const [busy, working] = useState(false);
  const active = useRef<Worker | null>(null);
  useEffect(
    () => () => {
      active.current?.terminate();
      active.current = null;
    },
    [blob],
  );
  function stop(note: string) {
    active.current?.terminate();
    active.current = null;
    working(false);
    set(note);
  }
  async function run() {
    if (active.current) return;
    working(true);
    set("Decoding audio…");
    let current: Worker | null = null;
    try {
      const worker = (current = new Worker("/speech/v1/transcribe.js", { type: "module" }));
      active.current = worker;
      const failure =
        "Speech recognition could not start. Check the connection for the first download, or load subtitles.";
      worker.onerror = () => {
        if (active.current === worker) stop(failure);
      };
      worker.onmessage = ({ data }) => {
        if (active.current !== worker) return;
        if (data.status) {
          set(data.status);
          return;
        }
        if (!data.cues) {
          stop(failure);
          return;
        }
        if (data.cues.length) done(data.cues);
        stop(data.cues.length ? "Review the transcript before setting cuts." : "No speech detected.");
      };
      const ctx = new OfflineAudioContext(1, 1, 16000);
      const buffer = await ctx.decodeAudioData(await blob.arrayBuffer());
      if (active.current !== worker) return;
      const samples = new Float32Array(buffer.length);
      for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
        const input = buffer.getChannelData(ch);
        for (let i = 0; i < input.length; i++) samples[i] += input[i] / buffer.numberOfChannels;
      }
      if (!samples.some((x) => Math.abs(x) > 0.0001)) {
        stop("No audible signal detected.");
        return;
      }
      set("Loading Whisper on this device…");
      worker.postMessage({ samples, language }, [samples.buffer]);
    } catch {
      if (active.current === current) stop("Cannot decode this audio. Try a shorter WAV or MP3 file.");
    }
  }
  return (
    <div className="grid gap-2 my-2">
      <p>Whisper runs locally. The first use downloads about 65 MB. Long recordings need more memory.</p>
      <select
        className="field"
        aria-label="Speech language"
        disabled={busy}
        value={language}
        onChange={(e) => lang(e.target.value)}
      >
        {["en", "hi", "bn", "ta", "te", "mr", "ur", "es", "fr", "de", "pt", "ar", "zh", "ja", "ko"].map((code) => (
          <option key={code} value={code}>
            {new Intl.DisplayNames(["en"], { type: "language" }).of(code)}
          </option>
        ))}
      </select>
      <button
        type="button"
        className="btn btn-sm"
        onClick={() => (busy ? stop("Transcription cancelled.") : void run())}
      >
        {busy ? "Cancel transcription" : "Transcribe audio"}
      </button>
      <p role="status">{message}</p>
    </div>
  );
}

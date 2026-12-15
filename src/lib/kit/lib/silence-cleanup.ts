import type { Vals } from "../types";
import { fmt } from "../types";
import { km } from "../msg";
import { makeBuffer } from "./audio";
import { keptParts, joinParts, type PauseOpts } from "./pauses";
import { GATE_LEVELS, gate, normalisePeak, removeHum } from "./voice";

export type SilenceSettings = PauseOpts & { noise: string; hum: string; norm: string };
export function silenceSettings(o: Partial<Vals>): SilenceSettings {
  return { th: +(o.th ?? -45), min: +(o.min ?? 0.6), keep: +(o.keep ?? 0.25), edgesOnly: !!o.edgesOnly, noise: String(o.noise ?? "off"), hum: String(o.hum ?? "off"), norm: String(o.norm ?? "none") };
}

const samples = (b: AudioBuffer) => Array.from({ length: b.numberOfChannels }, (_, c) => b.getChannelData(c));
const checkpoint = async (signal?: AbortSignal) => {
  signal?.throwIfAborted();
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  signal?.throwIfAborted();
};

// Playback and export use the same unencoded samples. Never mutate the original,
// which is still used for the source waveform and before/after listening.
export async function processSilence(original: AudioBuffer, o: SilenceSettings, signal?: AbortSignal) {
  await checkpoint(signal);
  const hz = o.hum === "50" ? 50 : o.hum === "60" ? 60 : 0;
  const reduction = GATE_LEVELS[o.noise as keyof typeof GATE_LEVELS] ?? 0;
  const did: string[] = [];
  let b = original;
  if (hz || reduction) {
    b = makeBuffer(original.numberOfChannels, original.length, original.sampleRate);
    samples(original).forEach((d, c) => b.copyToChannel(d, c));
    const channels = samples(b);
    if (hz) {
      removeHum(channels, b.sampleRate, hz);
      did.push(km("{n} Hz hum removed", { n: String(hz) }));
      await checkpoint(signal);
    }
    if (reduction) {
      gate(channels, b.sampleRate, reduction);
      did.push(km("noise turned down {n} dB", { n: String(reduction) }));
      await checkpoint(signal);
    }
  }
  const kept = keptParts(b, o);
  if (!kept.length) return { kept, audio: null, did };
  await checkpoint(signal);
  const audio = joinParts(b, kept);
  if (o.norm === "peak") {
    if (normalisePeak(samples(audio), -1)) did.push(km("peak at −1 dB"));
  } else if (o.norm === "voice") {
    const { toLoudness } = await import("./loudness");
    signal?.throwIfAborted();
    const r = await toLoudness(audio, -16, -1);
    if (Number.isFinite(r.before.integrated)) did.push(km("{a} → {b} LUFS", { a: fmt(r.before.integrated, 1), b: fmt(r.after.integrated, 1) }));
  }
  await checkpoint(signal);
  return { kept, audio, did };
}


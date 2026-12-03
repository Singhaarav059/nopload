// One table of the file formats the tools write, so every tool offers the same
// list, with the same names and the same per-format choices. What each entry
// needs at run time (encoders, muxers) is loaded only when it's used.

export type ImageFormatId = "jpeg" | "png" | "webp" | "avif" | "jxl" | "gif" | "bmp" | "tiff" | "ico";

// `controls`: the per-format choices a tool shows for it (see imageControls in kit/images.ts).
export type ImageControl = "quality" | "progressive" | "subsample" | "lossless" | "speed" | "effort" | "colors" | "level" | "dither" | "tiffZip" | "target" | "meta";

export const IMAGE_FORMATS: Record<ImageFormatId, { label: string; ext: string; mime: string; alpha: boolean; lossy: boolean; note: string; controls: ImageControl[] }> = {
  jpeg: { label: "JPG", ext: "jpg", mime: "image/jpeg", alpha: false, lossy: true, note: "Photos; opens everywhere. No transparency.", controls: ["quality", "progressive", "subsample", "target", "meta"] },
  png: { label: "PNG", ext: "png", mime: "image/png", alpha: true, lossy: false, note: "Sharp edges, text and transparency; every pixel kept.", controls: ["colors", "dither", "level", "meta"] },
  webp: { label: "WebP", ext: "webp", mime: "image/webp", alpha: true, lossy: true, note: "Smaller than JPG and PNG for the web.", controls: ["quality", "lossless", "target", "meta"] },
  avif: { label: "AVIF", ext: "avif", mime: "image/avif", alpha: true, lossy: true, note: "Smallest for photos; slower to save.", controls: ["quality", "lossless", "speed", "target"] },
  jxl: { label: "JPEG XL", ext: "jxl", mime: "image/jxl", alpha: true, lossy: true, note: "Small and sharp; few browsers show it yet (Safari does).", controls: ["quality", "lossless", "effort", "progressive", "target"] },
  gif: { label: "GIF", ext: "gif", mime: "image/gif", alpha: true, lossy: false, note: "256 colours at most; see-through is on or off.", controls: ["colors", "dither"] },
  bmp: { label: "BMP", ext: "bmp", mime: "image/bmp", alpha: false, lossy: false, note: "Uncompressed, for old software.", controls: [] },
  tiff: { label: "TIFF", ext: "tif", mime: "image/tiff", alpha: true, lossy: false, note: "Print and archive; every pixel kept.", controls: ["tiffZip"] },
  ico: { label: "ICO", ext: "ico", mime: "image/x-icon", alpha: true, lossy: false, note: "Windows and site icons, 16 to 256 px in one file.", controls: [] },
};
export const IMAGE_FORMAT_IDS = Object.keys(IMAGE_FORMATS) as ImageFormatId[];

// Whether this browser can write a format, and if not, why. Everything above
// is written by our own encoders, so only a browser without WebAssembly misses out.
export function imageWritable(f: ImageFormatId): true | string {
  if (f === "jpeg" || f === "png" || f === "bmp" || f === "ico" || f === "gif") return true;
  if (typeof WebAssembly === "undefined") return `This browser can't run the ${IMAGE_FORMATS[f].label} encoder (it has no WebAssembly).`;
  return true;
}

export type AudioFormatId = "wav" | "mp3" | "m4a" | "ogg" | "opus" | "flac" | "aiff" | "webm";
export const AUDIO_FORMATS: Record<AudioFormatId, { label: string; ext: string; mime: string; lossy: boolean; note: string }> = {
  wav: { label: "WAV", ext: "wav", mime: "audio/wav", lossy: false, note: "Uncompressed; opens everywhere." },
  mp3: { label: "MP3", ext: "mp3", mime: "audio/mpeg", lossy: true, note: "Plays on everything." },
  m4a: { label: "AAC (M4A)", ext: "m4a", mime: "audio/mp4", lossy: true, note: "Apple devices and phones; smaller than MP3 at the same quality." },
  ogg: { label: "OGG", ext: "ogg", mime: "audio/ogg", lossy: true, note: "Opus sound in an OGG file. Browsers can't write the older Vorbis kind." },
  opus: { label: "Opus", ext: "opus", mime: "audio/ogg; codecs=opus", lossy: true, note: "Best quality for its size; voice and music." },
  flac: { label: "FLAC", ext: "flac", mime: "audio/flac", lossy: false, note: "Lossless and about half the size of WAV." },
  aiff: { label: "AIFF", ext: "aiff", mime: "audio/aiff", lossy: false, note: "Uncompressed, for Mac audio software." },
  webm: { label: "WebM (Opus)", ext: "webm", mime: "audio/webm", lossy: true, note: "For the web." },
};

export type VideoFormatId = "mp4" | "webm" | "mov" | "mkv";
export const VIDEO_FORMATS: Record<VideoFormatId, { label: string; ext: string; mime: string; note: string }> = {
  mp4: { label: "MP4", ext: "mp4", mime: "video/mp4", note: "Plays everywhere." },
  webm: { label: "WebM", ext: "webm", mime: "video/webm", note: "Open format for the web." },
  mov: { label: "MOV", ext: "mov", mime: "video/quicktime", note: "Apple and editing software." },
  mkv: { label: "MKV", ext: "mkv", mime: "video/x-matroska", note: "Holds any codec; desktop players." },
};

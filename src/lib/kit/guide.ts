// The written part of a kit tool's page: how to use it, why it stays private,
// and common questions. Built from the tool's own definition (its input, its
// options, how it runs), so it always describes what the page really does.
// The kit is English-only, like its tools.
import type { KitTool, Opt } from "./types";

export type KitGuide = { howTo: string; steps: string[]; privacy: string; faq: { q: string; a: string }[] };

// File types a tool takes, in words: ".csv,.tsv" → "CSV and TSV".
function acceptWords(accept = "") {
  const names = new Set<string>();
  for (const a of accept.split(",").map((x) => x.trim()).filter(Boolean)) {
    if (a === "image/*") names.add("images (JPG, PNG, WebP, GIF, AVIF, HEIC and more)");
    else if (a === "audio/*") names.add("audio files (MP3, WAV, M4A, OGG, FLAC and more)");
    else if (a === "video/*") names.add("videos (MP4, WebM, MOV and more)");
    else if (a === "application/pdf" || a === ".pdf") names.add("PDF");
    else if (a.startsWith(".")) names.add(a.slice(1).toUpperCase());
  }
  // Wildcards already cover the extensions listed after them.
  const list = [...names];
  const wide = list.filter((x) => x.includes("and more"));
  const shown = wide.length ? wide : list;
  return shown.length > 1 ? `${shown.slice(0, -1).join(", ")} or ${shown[shown.length - 1]}` : shown[0] ?? "";
}

const quote = (o: Opt) => `“${o.label.replace(/\s*\(.*\)$/, "")}”`;

// Screens built for one job: their own first and last steps.
const CUSTOM_STEPS: Record<string, string[]> = {
  recorder: ["Choose the microphone, camera or quality you want, then press Start recording.", "Allow access when your browser asks. Pause, resume or stop whenever you like.", "Play the recording back on the page and download it. It is saved only where you save it."],
  camera: ["Turn the camera on and allow access when your browser asks.", "Pick the camera, mirror and format, then take as many photos as you like.", "Download the ones you want, one by one or together."],
  qrscan: ["Press Scan with camera, or drop, paste or choose a picture of a code.", "Hold the code inside the frame until it is read.", "Copy the text, or open the link after checking where it goes."],
  timer: ["Choose Timer for a countdown in minutes, or Until a date for a day and time.", "Start it, and turn on notifications if you'll be in another tab.", "A chime plays when the time is up."],
  stopwatch: ["Press Start (or Space).", "Press Lap (or L) at each split; the fastest and slowest are marked.", "Copy the laps or save them as a CSV file."],
  pomodoro: ["Set the focus and break lengths, or keep 25 and 5 minutes.", "Press Start and work until the chime.", "Breaks follow on their own; every few rounds you get a long one."],
  worldclock: ["Add the cities or time zones you need.", "Slide the time to plan a call across zones.", "Your list is kept on this device for next time."],
  metronome: ["Set the tempo, or tap it in.", "Choose the beats per bar, the subdivision and the accent.", "Press Start; change anything while it plays."],
  tts: ["Type or paste your text in any language, or open a .txt file.", "Choose the voice's language and the voice. Text in another language is translated into it first; you can read and edit the translation, or turn translation off.", "Set the speed and pitch, then press Play to listen, or save it as an audio file."],
  vframes: ["Drop or choose a video. Play or scrub it; step frame by frame with the arrows (or , and .) and press Grab this frame (G) for the one on screen.", "To take many at once, set the part of the video, then how to pick them: every few seconds or frames, a number spread evenly, keyframes, scene changes or a list of times. Choose the format, size and file names, and skip blurry or repeated frames if you like.", "Press Extract frames. Tick the ones to keep in the gallery and download them one by one or as a ZIP."],
  http: ["Enter the address and method, or paste a cURL command.", "Add headers, a body or sign-in details if the API needs them.", "Send it and read the status, headers and body; copy it as code if you like."],
};

export function kitGuide(tool: KitTool): KitGuide {
  const name = tool.name;
  const opts = (tool.opts ?? []).filter((o) => !o.when);
  const fileIn = tool.input === "file" || tool.input === "files";
  const kinds = acceptWords(tool.accept);
  const action = tool.actionLabel ?? (tool.input === "none" ? "Generate" : fileIn ? `Process ${tool.input === "files" ? "files" : "file"}` : "Run");
  const network = tool.custom === "http";

  let steps: string[];
  if (tool.custom && CUSTOM_STEPS[tool.custom]) steps = CUSTOM_STEPS[tool.custom];
  else {
    steps = [];
    if (tool.input === "text") steps.push(`${tool.inputLabel ? `Type or paste into “${tool.inputLabel}”` : "Type or paste your text into the box"}${tool.sample ? ", or press Sample to see an example" : ""}.`);
    else if (tool.input === "two") steps.push(`Put the first text in “${tool.inputLabel ?? "A"}” and the second in “${tool.input2Label ?? "B"}”.`);
    else if (fileIn) steps.push(`${tool.input === "files" ? "Add your files" : "Add your file"}: drop ${tool.input === "files" ? "them" : "it"} on the page, or press the button to choose ${tool.input === "files" ? "them" : "it"}.`);
    if (opts.length) steps.push(`Set the options${opts.length > 1 ? `: ${opts.slice(0, 4).map(quote).join(", ")}${opts.length > 4 ? " and more" : ""}` : ` (${quote(opts[0])})`}. Reset puts them back.`);
    else if (tool.input === "none") steps.push("There's nothing to set: the result is ready straight away.");
    steps.push(tool.live && !fileIn ? "The result updates as you go. Copy it or download it." : `Press ${action}, then ${fileIn ? "download" : "copy or download"} the result.`);
  }

  // What stays on the device, and whether it reads as plural.
  const SCREEN: Record<string, [string, boolean]> = { recorder: ["your recordings", true], camera: ["your photos", true], qrscan: ["the camera picture and the codes you scan", true], photo: ["your photos", true], redact: ["your pictures", true], folder: ["your folder", false], csv: ["your data", false], playground: ["your code", false], color: ["your picture", false], slides: ["your PDF", false], keyboard: ["what you type", false], vframes: ["your video", false] };
  const [what, many] = (tool.custom && SCREEN[tool.custom]) || (fileIn ? (tool.input === "files" ? ["your files", true] : ["your file", false]) : tool.input === "none" ? ["what you enter", false] : ["your text", false]);
  const privacy = network
    ? `${name} sends the request you build to the address you enter, straight from your browser, and nowhere else. Nopload never sees it, and your history stays on this device.`
    : tool.custom === "tts"
      ? `${name} reads aloud with the voices built into your browser and device, and translates with your browser's built-in translator, so your text stays here. The text is sent only if you pick an online or studio voice, or agree to server translation in a browser that can't translate on the device; the page says so first.`
      : `${name} runs in your browser. ${what[0].toUpperCase()}${what.slice(1)} ${many ? "are" : "is"} never uploaded: the work happens on this device, and it keeps working offline once the page has loaded.`;

  const faq: { q: string; a: string }[] = [
    { q: `Is ${name} free?`, a: "Yes. There's no sign-up, no limit on how often you use it and no watermark." },
    network
      ? { q: "Does Nopload see my requests?", a: "No. Your browser sends each request directly to the address you typed. Some APIs refuse requests from web pages (CORS); the response tells you when that happens." }
      : { q: `${many ? "Are" : "Is"} ${what} uploaded anywhere?`, a: `No. ${name} works on this device only, so ${what} stay${many ? "" : "s"} private. You can even turn off the internet once the page is open.` },
  ];
  if (fileIn && kinds) faq.push({ q: "Which files does it take?", a: `${kinds[0].toUpperCase()}${kinds.slice(1)}.${tool.input === "files" ? " You can add several at once." : ""} Very large files can be slow on older phones, since your own device does the work.` });
  // A custom screen has its own controls, described in its steps.
  if (opts.length > 1 && !tool.custom) faq.push({ q: "What can I change?", a: `${(tool.opts ?? []).length} settings, including ${opts.slice(0, 6).map(quote).join(", ")}. Every setting has a sensible default, and Reset puts them all back.` });
  if (!tool.custom || ["timer", "stopwatch", "pomodoro", "worldclock", "metronome", "tts", "qrscan", "camera", "vframes"].includes(tool.custom)) faq.push({ q: "Does it work on a phone?", a: "Yes, in any current browser on Android, iPhone, iPad and desktop. You can also install Nopload as an app from the browser menu." });
  return { howTo: `How to use ${name}`, steps, privacy, faq };
}

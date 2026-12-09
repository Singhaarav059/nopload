// The site's one worker script: pixel work and models off the page. Each message names its job.
// One script for every job, because the bundler starts all workers from one file and tells
// them apart only by the address's #fragment, and Chrome can hand a second worker the first
// one's fragment (the file comes from its cache): a page with two kinds of worker then had one
// answering for the other, and the image editor's export waited for ever. Don't add another
// `new Worker(new URL(…))` entry: add a job here.
import * as ai from "./kit/lib/ai-worker";
import * as fill from "./kit/lib/inpaint-worker";
import * as lines from "./kit/lib/textfind-worker";
import * as paddle from "./pdf/paddle-worker";
import * as shot from "./kit/lib/shot-vision";

// The PDF editor brings pdf-lib: loaded only when its job is asked for.
const pdfedit = { handle: (d: unknown) => import("./pdf/edit/job").then((m) => m.handle(d as Parameters<typeof m.handle>[0])) };

// The image editor's font matching brings its text drawing: loaded only when asked for too.
const fit = { handle: (d: unknown) => import("@/components/kit/custom/shot/fit-job").then((m) => m.handle(d as Parameters<typeof m.handle>[0])) };

const JOBS = { ai: ai.handle, fill: fill.handle, lines: lines.handle, paddle: paddle.handle, shot: shot.handle, pdfedit: pdfedit.handle, fit: fit.handle };
export type JobName = keyof typeof JOBS;

self.onmessage = ({ data: { job, ...data } }: MessageEvent<{ job: JobName }>) => { void (JOBS[job] as (d: unknown) => unknown)(data); };

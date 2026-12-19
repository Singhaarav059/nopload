// node tests/qa/audio-channel-peaks.mjs --browsers chromium,webkit
import { bundleKit } from "./lib/bundle.mjs";
import { base, engines, ensureServer, launch, must, recorder } from "./lib/common.mjs";
const server = await ensureServer(), r = recorder("audio-channel-peaks"), code = await bundleKit();
const slug = "change-audio-volume", rate = 48000;
const source = (peaks) => {
  const n = peaks.length, samples = rate / 2, data = Buffer.alloc(44 + samples*n*2);
  data.write("RIFF"); data.writeUInt32LE(data.length-8,4); data.write("WAVEfmt ",8); data.writeUInt32LE(16,16); data.writeUInt16LE(1,20);
  data.writeUInt16LE(n,22); data.writeUInt32LE(rate,24); data.writeUInt32LE(rate*n*2,28); data.writeUInt16LE(n*2,32); data.writeUInt16LE(16,34); data.write("data",36); data.writeUInt32LE(data.length-44,40);
  for(let i=0;i<samples;i++) for(let c=0;c<n;c++) data.writeInt16LE(Math.round(32767*peaks[c]*Math.sin(2*Math.PI*400*i/rate)),44+(i*n+c)*2);
  return data;
};
const files = {"uneven.wav":source([0.6,0.15]),"silent-right.wav":source([0.6,0]),"mono.wav":source([0.25])};
const target=10**(-6/20);
const inspect = (data, expected) => {
  must(data.toString("ascii",0,4)==="RIFF" && data.toString("ascii",8,12)==="WAVE","missing WAV header");
  const n=data.readUInt16LE(22), hz=data.readUInt32LE(24), bits=data.readUInt16LE(34);
  must(n===expected.length && [44100,48000].includes(hz) && bits===16,"channel count, sample rate, or PCM depth changed");
  must(Math.abs((data.length-44)/(2*n*hz)-0.5)<0.002,"duration changed");
  const peaks=Array(n).fill(0);
  for(let i=44;i<data.length;i+=n*2) for(let c=0;c<n;c++) peaks[c]=Math.max(peaks[c],Math.abs(data.readInt16LE(i+c*2))/32768);
  must(peaks.every((p,i)=>expected[i]===0?p===0:Math.abs(p-expected[i])<0.002), "unexpected output channel peaks: "+peaks);
  return hz+" Hz, "+bits+"-bit WAV, peaks "+peaks.map(x=>x.toFixed(6)).join("/");
};
const cases = [
  ["linked default", "uneven.wav", false,[target,target/4]],
  ["independent peak", "uneven.wav", true,[target,target]],
  ["silent channel unchanged", "silent-right.wav", true,[target,0]],
  ["mono input", "mono.wav", true,[target]],
];
try {
  for (const engine of engines()) {
    const browser = await launch(engine);
    try {
      const ctx = await browser.newContext({bypassCSP:true});
      try {
        await ctx.route("**/__qa/harness",x=>x.fulfill({body:"<!doctype html><title>Audio Peak QA</title>",contentType:"text/html"}));
        await ctx.route("**/__qa/fx/*.wav",x=>x.fulfill({body:files[new URL(x.request().url()).pathname.split("/").pop()],contentType:"audio/wav"}));
        const page = await ctx.newPage(); await page.goto(base+"/__qa/harness"); await page.addScriptTag({content:code});
        for(const [label,file,channelPeaks,expected] of cases) await r.test(engine,label,async()=>{
          const o={mode:"normalize",target:-6,channelPeaks,limit:true,bits:"16"};
          const got=await page.evaluate(([slug,o,file])=>window.QA.blobs(slug,{o,files:[file]}),[slug,o,file]);
          must(got.files?.length===1,got.error??"missing WAV");
          return {ok:true,slug,optionKeys:Object.keys(o),detail:inspect(Buffer.from(got.files[0].b64,"base64"),expected)};
        });
      } finally { await ctx.close(); }
    } finally { await browser.close(); }
  }
} finally { server?.kill(); }
process.exitCode = r.finish() ? 1 : 0;

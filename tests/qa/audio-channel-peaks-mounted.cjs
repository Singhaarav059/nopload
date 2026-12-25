/* eslint-disable @typescript-eslint/no-require-imports */
// Mounted smoke for exact known preview, not a bundled engine run.
// BASE_URL=https://e10248bc.nopload.pages.dev ENGINE=webkit node tests/qa/audio-channel-peaks-mounted.cjs
// Optional: WEBKIT_PATH, CHROME_PATH, HTTPS_PROXY, PHONE=1.
// On the exact c338478 preview desktop WebKit and Chromium (Chrome for Testing
// 156.0.8078.4) each downloaded three 44100 Hz,
// 16-bit stereo WAVs with a 0.5 s duration at the default -1 dBFS target:
// linked [0.8912353515625, 0.222808837890625], independent
// [0.8912353515625, 0.8912353515625], silent-right [0.8912353515625, 0].
if (!process.env.BASE_URL) throw new Error("Set BASE_URL to the immutable preview being tested.");
const assert=require("node:assert/strict"), fs=require("node:fs"), pw=require("playwright-core");
const src=(peaks)=>{const n=peaks.length, hz=48000, len=24000,d=Buffer.alloc(44+len*n*2);d.write("RIFF");d.writeUInt32LE(d.length-8,4);d.write("WAVEfmt ",8);d.writeUInt32LE(16,16);d.writeUInt16LE(1,20);d.writeUInt16LE(n,22);d.writeUInt32LE(hz,24);d.writeUInt32LE(hz*n*2,28);d.writeUInt16LE(n*2,32);d.writeUInt16LE(16,34);d.write("data",36);d.writeUInt32LE(d.length-44,40);for(let i=0;i<len;i++)for(let c=0;c<n;c++)d.writeInt16LE(Math.round(32767*peaks[c]*Math.sin(2*Math.PI*400*i/hz)),44+(i*n+c)*2);return d;};
(async()=>{const engine=process.env.ENGINE||"webkit", mobile=process.env.PHONE==="1", browser=await pw[engine].launch({executablePath:engine==="webkit"?process.env.WEBKIT_PATH:process.env.CHROME_PATH,...(process.env.HTTPS_PROXY?{proxy:{server:process.env.HTTPS_PROXY}}:{})});
try {for(const [fixture,config,expect] of [["linked",[0.6,0.15],[1,.25]],["independent",[0.6,0.15],[1,1]],["silent-right",[0.6,0],[1,0]]]) {
const p=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1280,height:900},isMobile:mobile,hasTouch:mobile,ignoreHTTPSErrors:true,acceptDownloads:true});p.setDefaultTimeout(24000);
const res=await p.goto(process.env.BASE_URL+"/en/change-audio-volume",{waitUntil:"domcontentloaded",timeout:45000});assert.equal(res.status(),200);
const ws=p.locator('[data-kit-tool="change-audio-volume"]');await ws.waitFor();
await p.waitForFunction(()=>{const i=document.querySelector('[data-kit-tool="change-audio-volume"] #opt-mode');return i&&Object.keys(i).some(k=>k.startsWith("__reactProps"))});
const handle=ws.locator("button.tk-grab"); if(mobile&&await handle.getAttribute("aria-expanded")!=="true") await handle.tap();
await ws.locator("#opt-mode").selectOption("normalize");
const control=ws.getByRole("checkbox",{name:"Normalize channels independently"});
if(fixture!=="linked"){if(mobile) await control.tap();else await control.check();assert.equal(await control.isChecked(),true);}
if(mobile&&await handle.getAttribute("aria-expanded")==="true")await handle.tap();
await ws.locator('[data-tray] input[type=file]:not([webkitdirectory])').first().setInputFiles({name:fixture+".wav",mimeType:"audio/wav",buffer:src(config)});
const download=ws.locator("section.kw-out").getByRole("button",{name:"Download",exact:true});
const [file]=await Promise.all([p.waitForEvent("download",{timeout:35000}),mobile?download.tap():download.click()]);
const d=fs.readFileSync(await file.path()),n=d.readUInt16LE(22), hz=d.readUInt32LE(24);assert(d.toString("ascii",8,12)==="WAVE"&&n===2&&d.readUInt16LE(34)===16);assert([44100,48000].includes(hz));assert(Math.abs((d.length-44)/(4*hz)-.5)<.002);
const peaks=[0,0];for(let i=44;i<d.length;i+=4)for(let c=0;c<n;c++)peaks[c]=Math.max(peaks[c],Math.abs(d.readInt16LE(i+c*2))/32768);
const target=10**(-1/20);assert(peaks.every((v,i)=>expect[i]?Math.abs(v-target*expect[i])<.002:v===0),JSON.stringify(peaks));console.log(engine,mobile?"phone":"desktop",fixture,file.suggestedFilename(),hz,"Hz 16-bit stereo, 0.5 s",peaks);await p.close();
}}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});

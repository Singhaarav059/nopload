// Focused native HEIC regression. With static server running: node tests/qa/heic-orientation-native.mjs webkit
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { suite, open } from "../e2e/kit.mjs";

const source = readFileSync(new URL("../fixtures/photo.heic", import.meta.url));
assert.equal(source.indexOf("irot"), 237);
assert.equal(source.readUInt32BE(233), 9);
assert.equal(source[241], 0);
const rotated = Buffer.from(source);
rotated[241] = 1;
// Independent libheif reference at four separated interior points, rotated 90° CCW.
const reference = [[153,163,201],[39,161,200],[151,29,200],[39,27,199]];
const points = [[12,14],[51,14],[12,81],[51,81]];
async function verifyDownload(download, angle) {
  const chunks = [];
  for await (const part of await download.createReadStream()) chunks.push(part);
  const input = Buffer.concat(chunks);
  const [w,h] = angle ? [64,96] : [96,64];
  assert.equal(download.suggestedFilename(), "orientation-" + angle + ".jpg");
  const dim = execFileSync("ffprobe", ["-v","error","-select_streams","v:0","-show_entries","stream=codec_name,width,height","-of","json","pipe:0"], {input});
  const [stream] = JSON.parse(dim).streams;
  assert.deepEqual(stream, {codec_name:"mjpeg",width:w,height:h});
  const raw = execFileSync("ffmpeg", ["-v","error","-i","pipe:0","-frames:v","1","-f","rawvideo","-pix_fmt","rgb24","pipe:1"], {input});
  assert.equal(raw.length, w*h*3);
  points.forEach(([x,y], i) => {
    const [a,b] = angle ? [x,y] : [95-y,x];
    const n = 3*(b*w+a);
    for (let ch=0;ch<3;ch++) assert.ok(Math.abs(raw[n+ch]-reference[i][ch])<=15, "Unexpected sampled color at "+a+","+b+": "+[...raw.subarray(n,n+3)]);
  });
  return w+"×"+h+" JPEG; four independently decoded colors";
}

await suite(async ({browser,test,name}) => {
  for (const [width,angle] of [[1280,0],[1280,1],[390,1]]) {
    await test("HEIC native "+width+"px angle "+angle, async () => {
      const mobile = width === 390;
      const page = await browser.newPage({ viewport:{width,height:850},acceptDownloads:true,hasTouch:mobile,isMobile:mobile&&name!=="firefox" });
      try {
        await open(page,"/en/heic-to-jpg");
        const fixture = {name:"orientation-"+angle+".heic",mimeType:"image/heic",buffer:angle ? rotated : source};
        await page.locator('[data-kit-tool="heic-to-jpg"] input[type=file]:not([webkitdirectory])').first().setInputFiles(fixture);
        const output = page.locator("section.kw-out").getByRole("button",{name:"Download",exact:true}).first();
        await output.waitFor({timeout:45000});
        const result = page.waitForEvent("download",{timeout:30000});
        result.catch(()=>{});
        try {
          if (mobile) await output.tap({timeout:20000});
          else await output.click({timeout:20000});
          return await verifyDownload(await result,angle);
        } catch (error) {
          // A keyboard result is diagnostic only and cannot turn failed pointer activation into a pass.
          if (!mobile && error.name==="TimeoutError") {
            const keyboard = page.waitForEvent("download",{timeout:15000});
            keyboard.catch(()=>{});
            try {
              await output.press("Enter",{timeout:5000});
              console.log("Fallback keyboard diagnostic",width,angle,await verifyDownload(await keyboard,angle));
            } catch (cause) { console.log("Fallback keyboard diagnostic",width,angle,String(cause)); }
          }
          throw error;
        }
      } finally { await page.close(); }
    });
  }
});

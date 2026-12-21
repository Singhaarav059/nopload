import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium, webkit } from 'playwright-core';
import { nativeReceipt } from './lib/native-receipt.mjs';
const receipt = nativeReceipt();
const engine = process.argv[2], pw = {chromium, webkit}[engine];
assert(pw);
const base = process.env.BASE_URL;
assert(base);
const rate = 48000, frames = 6 * rate, fixture = Buffer.alloc(44 + frames * 4);
fixture.write('RIFF'); fixture.writeUInt32LE(fixture.length-8,4); fixture.write('WAVEfmt ',8);
fixture.writeUInt32LE(16,16); fixture.writeUInt16LE(1,20); fixture.writeUInt16LE(2,22);
fixture.writeUInt32LE(rate,24); fixture.writeUInt32LE(rate*4,28); fixture.writeUInt16LE(4,32); fixture.writeUInt16LE(16,34);
fixture.write('data',36); fixture.writeUInt32LE(frames*4,40);
for(let i=0;i<frames;i++){
  fixture.writeInt16LE(i<frames/2?8192:16384,44+i*4);
  fixture.writeInt16LE(i<frames/2?-4096:-8192,46+i*4);
}
const cases = [
  { slug:'reverse-audio', key:'mode', value:'pal', file:'-reversed.wav', chan:2, duration:12,
    samples:[[0.5,0,.25],[0.5,1,-.125],[4,0,.5],[8,1,-.25],[11.5,0,.25],[11.5,1,-.125]] },
  { slug:'audio-fade', key:'curve', value:'lin', file:'-faded.wav', chan:2, duration:6,
    samples:[[1,0,.125],[1,1,-.0625],[3.1,0,.5*(2.9/3)],[4.5,0,.25],[4.5,1,-.125]] },
  { slug:'stereo-to-mono', key:'op', value:'swap', file:'-swap.wav', chan:2, duration:6,
    samples:[[0.5,0,-.125],[0.5,1,.25],[4,0,-.25],[4,1,.5]] },
];
// Set QA_AUDIO_MONO=1 to include the three actual mono exports.
if (process.env.QA_AUDIO_MONO === '1') cases.push(
  { slug:'stereo-to-mono', key:'op', value:'mono', file:'-mono.wav', chan:1, duration:6,
    samples:[[0.5,0,.0625],[2,0,.0625],[4,0,.125],[5.5,0,.125]] },
  { slug:'stereo-to-mono', key:'op', value:'left', file:'-left.wav', chan:1, duration:6,
    samples:[[0.5,0,.25],[2,0,.25],[4,0,.5],[5.5,0,.5]] },
  { slug:'stereo-to-mono', key:'op', value:'right', file:'-right.wav', chan:1, duration:6,
    samples:[[0.5,0,-.125],[2,0,-.125],[4,0,-.25],[5.5,0,-.25]] },
);
const dir=mkdtempSync(join(tmpdir(),'audio-native-'));
const browser=await pw.launch();
let failed=0;
try {
 for(const width of [1280,390]) for(const c of cases){
  const pg = await browser.newPage({ viewport:{width,height:850}, hasTouch:width===390, acceptDownloads:true });
  try {
   await pg.goto(base+'/en/'+c.slug,{waitUntil:'commit'});
   const app=pg.locator('[data-kit-tool="'+c.slug+'"]');
   const input=app.locator('[data-tray] input[type=file]').first();
   await input.waitFor({state:'attached',timeout:30000});
   await pg.waitForFunction(() => {
    const f=document.querySelector('[data-tray] input[type=file]');
    return f&&Object.keys(f).some(k=>k.startsWith('__reactProps')&&f[k]?.onChange);
   },null,{timeout:30000});
   const browserRate=await pg.evaluate(async()=>{const a=new AudioContext();try{return a.sampleRate;}finally{await a.close();}});
   const handle=app.locator('.kw-panel .tk-grab').first();
   if(await handle.isVisible()&&await handle.getAttribute('aria-expanded')==='false')await handle.click();
   await app.locator('#opt-'+c.key).selectOption(c.value);
   await app.locator('#opt-afmt').selectOption('wav');
   const auto=pg.waitForEvent('download',{timeout:15000}).catch(()=>null);
   await input.setInputFiles({name:'stereo-steps.wav',mimeType:'audio/wav',buffer:fixture});
   await app.locator('.kw-out audio').first().waitFor({state:'attached',timeout:30000});
   if(await handle.isVisible()&&await handle.getAttribute('aria-expanded')==='true')await handle.click();
   let d=await auto;
   if(!d || !d.suggestedFilename().endsWith(c.file)){
    const buttons=app.locator('.kw-out').getByRole('button',{name:'Download',exact:true});
    const btn=buttons.last();
    [d]=await Promise.all([pg.waitForEvent('download',{timeout:15000}),btn.click()]);
   }
   assert.equal(d.suggestedFilename(),'stereo-steps'+c.file);
   const dest=join(dir,width+c.file); await d.saveAs(dest);
   const [stream]=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',dest],{encoding:'utf8'})).streams;
   assert.equal(stream.codec_name,'pcm_s16le'); assert.equal(stream.channels,c.chan);
   const hz=Number(stream.sample_rate); assert.equal(hz,browserRate);
   const pcm=execFileSync('ffmpeg',['-v','error','-i',dest,'-f','f32le','-'],{maxBuffer:12*1024*1024});
   assert.equal(pcm.length,hz*c.duration*c.chan*4);
   for(const [t,ch,v] of c.samples){const x=pcm.readFloatLE((Math.round(t*hz)*c.chan+ch)*4);assert(Math.abs(x-v)<.002,`${t}s ch${ch}: ${x} vs ${v}`);}
   receipt.pass(engine, width, c.slug, "wav:" + ({pal:'forward-backward',lin:'linear',swap:'swap-channels',mono:'mix-to-mono',left:'keep-left',right:'keep-right'}[c.value]));
   console.log(`PASS ${engine} ${width} ${c.slug}/${c.value}: ${hz} Hz, ${c.duration}s, decoded sample/channel assertions`);
  }catch(e){failed++;console.error(`FAIL ${engine} ${width} ${c.slug}/${c.value}: ${e.stack}`);}finally{await pg.close();}
 }
}finally{await browser.close();rmSync(dir,{recursive:true,force:true});}
assert.equal(failed,0);
receipt.write();

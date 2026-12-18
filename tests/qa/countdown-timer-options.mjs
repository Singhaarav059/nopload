import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright-core';

const base = process.env.BASE_URL ?? 'http://localhost:3202';
const browsers = { chromium, webkit };
for (const engine of process.argv.slice(2)) {
  const browser = await browsers[engine].launch({...(process.env.HTTPS_PROXY ? {proxy:{server:process.env.HTTPS_PROXY,bypass:'localhost,127.0.0.1'}} : {}),executablePath: process.env[engine==='chromium'?'CHROME_PATH':'WEBKIT_PATH']});
  try {
    const cx = await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,timezoneId:'UTC',locale:'en-US',ignoreHTTPSErrors:true});
    const page = await cx.newPage();
    const t0=new Date('2031-01-01T12:00:00Z');
    await page.clock.install({time:t0});
    await page.goto(base+'/en/countdown-timer',{waitUntil:'domcontentloaded'});
    const date=page.getByRole('tab',{name:'Until a date'});
    await page.waitForFunction(()=>[...document.querySelectorAll('[role=tab]')].some(el=>Object.keys(el).some(k=>k.startsWith('__reactProps')&&el[k]?.onClick)));
    assert.equal(await date.getAttribute('aria-selected'),'true');
    await page.locator('input[type=datetime-local]').fill('2031-01-02T12:00');
    await page.getByRole('textbox',{name:'Name (optional)'}).fill('Release rehearsal');
    await page.reload({waitUntil:'domcontentloaded'});
    await page.getByText('Until Release rehearsal',{exact:true}).waitFor();
    await page.getByRole('tab',{name:'Timer',exact:true}).tap();
    await page.getByRole('spinbutton',{name:'Minutes'}).fill('0');
    await page.getByRole('spinbutton',{name:'Seconds'}).fill('4');
    await page.getByRole('button',{name:'Start',exact:true}).tap();
    await page.getByRole('button',{name:'Pause',exact:true}).waitFor();
    await page.clock.runFor(150);
    const early = await page.title();
    await page.getByRole('button',{name:'Pause',exact:true}).tap();
    await page.getByRole('button',{name:'Resume',exact:true}).waitFor();
    const face = page.locator('[aria-live=off]').filter({hasText:/^\d\d:\d\d$/});
    const paused = await face.textContent();
    await page.clock.fastForward(2500);
    assert.equal(await face.textContent(),paused,'paused timer must not count down');
    await page.getByRole('button',{name:'Resume',exact:true}).tap();
    await page.clock.fastForward(4000);
    await page.getByText("Time's up",{exact:true}).waitFor();
    assert.equal(await face.textContent(),'00:00');
    await page.keyboard.press('r');
    await page.getByRole('button',{name:'Start',exact:true}).waitFor();
    assert.equal(await face.textContent(),'00:04');
    await page.getByRole('checkbox',{name:'Start again when it ends'}).check();
    await page.getByRole('button',{name:'Start',exact:true}).tap();
    // Deliver the interval callbacks in order across expiry and the first repeat tick.
    // fastForward collapses missed ticks; Pause alone already matches before expiry.
    await page.clock.runFor(4500);
    await page.getByRole('button',{name:'Pause',exact:true}).waitFor();
    await face.filter({hasNotText:'00:00'}).waitFor();
    const repeated = await face.textContent();
    assert.notEqual(repeated,'00:00');
    assert.match(await page.title(), /^00:0[1-4] · Timer$/);
    console.log(engine,{early,paused});
    assert.equal(early,'00:04 · Timer','do not display 3 seconds when more than 3 remain');
    await cx.close();
  } finally { await browser.close(); }
}
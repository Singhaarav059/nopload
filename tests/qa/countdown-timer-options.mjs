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
    assert.equal(early,'00:04 · Timer','do not display 3 seconds when more than 3 remain');
    // A fresh page without a virtual clock gives native timer callbacks and React
    // renders a chance to interleave at expiry, just as they do for a real user.
    const real = await cx.newPage();
    await real.goto(base+'/en/countdown-timer',{waitUntil:'domcontentloaded'});
    await real.getByText('Until Release rehearsal',{exact:true}).waitFor();
    await real.getByRole('tab',{name:'Timer',exact:true}).tap();
    await real.getByRole('spinbutton',{name:'Minutes'}).fill('0');
    await real.getByRole('spinbutton',{name:'Seconds'}).fill('4');
    const repeat = real.getByRole('checkbox',{name:'Start again when it ends'});
    await repeat.check();
    assert.equal(await repeat.isChecked(),true);
    const pageErrors = [];
    real.on('pageerror', error => pageErrors.push(error.message));
    await real.evaluate(() => {
      const face = [...document.querySelectorAll('[aria-live=off]')]
        .find(el => /^\d\d:\d\d$/.test(el.textContent.trim()));
      const root = face?.parentElement?.parentElement;
      if (!face || !root) throw Error('Countdown trace could not find the timer');
      const trace = [];
      let previous = '';
      const sample = () => {
        const state = {face: face.textContent.trim(), title: document.title,
          repeat: root.querySelector('input[type=checkbox]')?.checked,
          controls: [...root.querySelectorAll('button')].slice(-3).map(button => button.textContent.trim()),
          hidden: document.hidden};
        const key = JSON.stringify(state);
        if (key !== previous) {
          previous = key;
          if (trace.length < 100) trace.push({ms: Math.round(performance.now()), ...state});
        }
      };
      globalThis.__allKitCountdownTrace = trace;
      new MutationObserver(sample).observe(root, {subtree:true,childList:true,characterData:true});
      new MutationObserver(sample).observe(document.head.querySelector('title'), {subtree:true,childList:true,characterData:true});
      sample();
    });
    try {
    await real.getByRole('button',{name:'Start',exact:true}).tap();
    const running = real.getByRole('button',{name:'Pause',exact:true});
    await running.waitFor();
    const realFace = real.locator('[aria-live=off]').filter({hasText:/^\d\d:\d\d$/});
    await realFace.filter({hasText:/^00:0[12]$/}).waitFor({timeout:8000});
    await realFace.filter({hasText:'00:04'}).waitFor({timeout:8000});
    assert.equal(await running.isVisible(),true,'the repeat must stay running');
    assert.equal(await real.title(),'00:04 · Timer','the title must restart with the face');
    await realFace.filter({hasText:/^00:0[123]$/}).waitFor({timeout:8000});
    console.log(engine,{early,paused,repeat:'native countdown → reset → countdown'});
    } finally {
      console.log('COUNTDOWN_STATE_TRACE', engine, JSON.stringify({trace: await real.evaluate(() => globalThis.__allKitCountdownTrace), pageErrors}));
    }
    await cx.close();
  } finally { await browser.close(); }
}
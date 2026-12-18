import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright-core';

function slides() {
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  const object = (body) => {
    offsets.push(pdf.length);
    pdf += `${offsets.length - 1} 0 obj\n${body}\nendobj\n`;
  };
  object('<< /Type /Catalog /Pages 2 0 R >>');
  object('<< /Type /Pages /Count 3 /Kids [3 0 R 5 0 R 7 0 R] >>');
  for (const [i, rgb] of ['1 0 0', '0 1 0', '0 0 1'].entries()) {
    const content = `${rgb} rg 0 0 300 180 re f\n`;
    object(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 180] /Contents ${4 + i * 2} 0 R /Resources << >> >>`);
    object(`<< /Length ${content.length} >>\nstream\n${content}endstream`);
  }
  const xref = pdf.length;
  pdf += 'xref\n0 9\n0000000000 65535 f \n';
  for (const offset of offsets.slice(1)) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  return Buffer.from(pdf + `trailer\n<< /Size 9 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
}

const engine = process.argv[2] || 'webkit';
const browser = await ({ chromium, webkit })[engine].launch({
  executablePath: engine === 'webkit' ? process.env.WEBKIT_PATH : process.env.CHROME_PATH,
  ...(process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY } } : {}),
});
try {
  const p = await browser.newPage({ viewport: { width: 390, height: 850 }, isMobile: true, hasTouch: true, ignoreHTTPSErrors: true });
  await p.addInitScript(() => Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', { value: undefined, configurable: true }));
  const res = await p.goto((process.env.BASE_URL || 'http://localhost:3202') + '/en/pdf-slideshow', { waitUntil: 'commit' });
  assert.equal(res.status(), 200);
  const file = p.locator('main input[type=file][accept^="application/pdf"]').first();
  await p.waitForFunction(() => Array.from(document.querySelectorAll('main input[type=file][accept^="application/pdf"]')).some(n => Object.keys(n).some(k => k.startsWith('__reactProps') && n[k]?.onChange)));
  await file.setInputFiles({ name: 'test-slides.pdf', mimeType: 'application/pdf', buffer: slides() });
  const start = p.getByRole('button', { name: 'Present from page 2' });
  const dialog = p.getByRole('dialog', { name: 'Slideshow: test-slides.pdf' });
  const pixels = async (page, rgb) => p.waitForFunction(([page, rgb]) => {
    const c = document.querySelector(`[role=dialog] canvas[aria-label="Page ${page} of 3"]`);
    if (!c || c.width < 21 || c.height < 21) return false;
    const result = c.getContext('2d').getImageData(20, 20, 1, 1).data;
    return rgb.every((v, i) => result[i] === v) && result[3] === 255;
  }, [page, rgb]);
  const previous = dialog.getByRole('button', { name: 'Previous page' });
  const next = dialog.getByRole('button', { name: 'Next page' });
  const close = dialog.getByRole('button', { name: 'End the slideshow' });
  // Use Enter on the original thumbnail to check focus returns to the entry point.
  await start.press('Enter');
  await pixels(2, [0, 255, 0]);
  assert.equal(await dialog.getByRole('button', { name: 'Full screen' }).count(), 0);
  assert.equal(await close.evaluate(button => getComputedStyle(button.closest('[data-controls]')).opacity), '1');
  await p.keyboard.press('ArrowRight');
  await pixels(3, [0, 0, 255]);
  await previous.press('Enter');
  await pixels(2, [0, 255, 0]);
  await previous.press('Space');
  await pixels(1, [255, 0, 0]);
  await next.tap();
  await pixels(2, [0, 255, 0]);
  await close.press('Enter');
  await dialog.waitFor({ state: 'hidden' });
  assert(await start.evaluate(el => document.activeElement === el));
  console.log('PASS', engine, 'native keyboard and touch, RGB slide order, visible controls, no-fullscreen fallback and Return focus');
} finally { await browser.close(); }

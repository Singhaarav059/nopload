import pw from "playwright-core"; const { chromium } = pw;
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH });
for (const slug of ["crop-pdf", "sign-pdf", "redact-pdf"]) {
  const p = await b.newPage();
  await p.goto(`${process.env.BASE}/en/${slug}`); await p.waitForTimeout(2000);
  await p.locator(`input[type=file]:not([webkitdirectory]):not([data-from-file])`).first().setInputFiles(process.argv[2]);
  const a = await p.locator("main [role=alert]").first().textContent({ timeout: 15000 }).catch(() => "NO ALERT");
  console.log(slug, "→", a.trim().slice(0, 120)); await p.close();
}
await b.close();

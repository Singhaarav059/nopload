// Batch 5, Trust: pseudonymise placeholders (redact), the fingerprint QR on a
// visible certificate signature (sign), and CSV mail merge (pdf-forms).
//
//   node tests/trust5.mjs          (OPENSSL sets the openssl binary)
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import jsQR from "jsqr";
import { unzipSync } from "fflate";
import { load, openPdf, check, eq } from "./lib/load.mjs";

const security = await load("security");
const forms = await load("forms");
const edit = await load("edit");
const sign = await load("sign");
const { openCertificate } = await load("p12");
// pdf.js sets its worker up once, before the code under test points it at /vendor.
{
  const d = await PDFDocument.create();
  d.addPage([100, 100]);
  await openPdf(new Uint8Array(await d.save()));
}
const results = { failed: 0 };
const test = check(results);
const must = (c, what) => { if (!c) throw new Error(what); };

// ── Pseudonyms
await test("names become Person A, B, … and the same text keeps its placeholder", () => {
  const p = security.makePseudonymizer();
  eq(p.label("Anna Smith"), "Person A", "first");
  eq(p.label("Raj Patel"), "Person B", "second");
  eq(p.label("anna  smith"), "Person A", "same name, other case and spacing");
  eq(security.letters(25), "Z", "Z");
  eq(security.letters(26), "AA", "AA");
});

await test("presets: emails and dates are numbered, numbers keep their last four", () => {
  const p = security.makePseudonymizer();
  eq(p.label("a@b.co", "emails"), "Email 1", "email");
  eq(p.label("c@d.co", "emails"), "Email 2", "email 2");
  eq(p.label("A@B.co", "emails"), "Email 1", "email, same");
  eq(p.label("4111 1111 1111 1234", "cards"), "XXXXXXXXXXXX1234", "card");
  eq(p.label("4111-1111-1111-1234", "cards"), "XXXXXXXXXXXX1234", "card, other punctuation");
  eq(p.label("5555 5555 5555 1234", "cards"), "XXXXXXXXXXXX1234 (2)", "a different card ending alike stays apart");
  eq(p.label("12/03/2024", "dates"), "Date 1", "date");
  eq(security.maskKeepLast4("AB12 3456"), "XXXX3456", "mask");
});

await test("the key lists every placeholder and a later run can continue from it", async () => {
  const p = security.makePseudonymizer();
  p.label("Anna Smith"); p.label("a@b.co", "emails");
  const key = security.pseudonymKey(p.rows(), "report.pdf");
  eq(key.name, "report-pseudonym-key.json", "name");
  const json = JSON.parse(await key.blob.text());
  eq(json.mapping.length, 2, "rows");
  eq(json.mapping[0].text, "Anna Smith", "original");
  const q = security.makePseudonymizer(json.mapping);
  eq(q.label("Anna Smith"), "Person A", "kept");
  eq(q.label("Raj Patel"), "Person B", "next");
  eq(q.label("c@d.co", "emails"), "Email 2", "next email");
});

// ── Redaction with placeholders: the original is gone, the placeholder is there
{
  const doc = await PDFDocument.create();
  const page = doc.addPage([612, 792]);
  const font = await doc.embedFont("Helvetica");
  page.drawText("Invoice for Anna Smith", { x: 72, y: 700, size: 14, font });
  page.drawText("Contact anna@example.com or Anna Smith again", { x: 72, y: 650, size: 14, font });
  const file = new File([await doc.save()], "inv.pdf", { type: "application/pdf" });
  await test("redactSearches replaces hits with placeholders and removes the original text", async () => {
    const pseudo = security.makePseudonymizer();
    const out = await security.redactSearches(file, [{ pattern: /Anna Smith/g }, { pattern: security.PRESETS.emails, preset: "emails" }], { redactDpi: "100", pseudo });
    eq(pseudo.rows().length, 2, "rows");
    const text = await pdfText(new Uint8Array(await out[0].blob.arrayBuffer()));
    must(!/Anna|Smith|example\.com/.test(text), `original left in: ${text}`);
    must(/Person A/.test(text) && /Email 1/.test(text), `placeholders missing: ${text}`);
  });
}
async function pdfText(bytes) {
  const pdf = await openPdf(bytes.slice());
  let s = "";
  for (let i = 1; i <= pdf.numPages; i++) s += (await (await pdf.getPage(i)).getTextContent()).items.map((x) => x.str).join(" ");
  return s;
}

// ── Fingerprint QR
const hash = createHash("sha256").update("some file").digest("hex");
await test("the fingerprint QR decodes to the SHA-256", () => {
  const ops = sign.fingerprintQr(hash, 0, 0, 200);
  const px = 400, img = new Uint8ClampedArray(px * px * 4).fill(255);
  const paint = (x, y, w, h) => {
    for (let j = Math.floor(px - (y + h) * 2); j < Math.ceil(px - y * 2); j++)
      for (let i = Math.floor(x * 2); i < Math.ceil((x + w) * 2); i++) { const o = (j * px + i) * 4; img[o] = img[o + 1] = img[o + 2] = 0; }
  };
  for (const m of ops.matchAll(/^([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+) re f$/gm)) paint(+m[1], +m[2], +m[3], +m[4]);
  const read = jsQR(img, px, px);
  must(read, "no QR found");
  eq(read.data, sign.fingerprintText(hash), "text");
});

{
  const dir = mkdtempSync(join(tmpdir(), "trust5-"));
  process.on("exit", () => rmSync(dir, { recursive: true, force: true }));
  const pw = randomBytes(12).toString("hex");
  const env = { ...process.env, NOPLOAD_P12: pw };
  const o = (...a) => execFileSync(process.env.OPENSSL ?? "openssl", a, { cwd: dir, env, stdio: ["ignore", "pipe", "pipe"] });
  o("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", "k.key", "-out", "k.pem", "-subj", "/CN=AllKit Test Signer", "-days", "30");
  o("pkcs12", "-export", "-keypbe", "AES-256-CBC", "-certpbe", "AES-256-CBC", "-macalg", "sha256", "-inkey", "k.key", "-in", "k.pem", "-out", "k.p12", "-passout", "env:NOPLOAD_P12");
  const cert = await openCertificate(new Uint8Array(readFileSync(join(dir, "k.p12"))), pw);
  const signer = { key: cert.key, chain: cert.chain };
  const doc = await PDFDocument.create();
  doc.addPage([612, 792]);
  const src = new Uint8Array(await doc.save());
  await test("a visible signature with the fingerprint stays valid and shows the hash start", async () => {
    const out = await sign.signPdf(src, signer, { visible: { page: 0 }, fingerprint: true, reason: "Approved" });
    const [r] = await sign.checkSignatures(out);
    eq(r.status, "valid", "status");
    // The box's appearance stream is plain text in the file.
    const want = createHash("sha256").update(src).digest("hex").slice(0, 16);
    must(Buffer.from(out).includes(`SHA-256 ${want}`), `hash start ${want} not in the box`);
    must(Buffer.from(out).includes(" re f\n"), "no QR modules drawn");
  });
  await test("without the fingerprint the box is as before (no hash line)", async () => {
    const out = await sign.signPdf(src, signer, { visible: { page: 0 } });
    must(!Buffer.from(out).includes("(SHA-256 "), "hash line present");
  });
}

// ── Mail merge
await test("CSV: quotes, line breaks, semicolons, BOM", () => {
  eq(JSON.stringify(forms.parseCsv('﻿Name,Note\r\n"Smith, Anna","said ""hi""\nthere"\n\nRaj,ok\n')), JSON.stringify([["Name", "Note"], ["Smith, Anna", 'said "hi"\nthere'], ["Raj", "ok"]]), "comma");
  eq(JSON.stringify(forms.parseCsv("a;b\n1;2")), JSON.stringify([["a", "b"], ["1", "2"]]), "semicolon");
  eq(JSON.stringify(forms.parseCsv("a\tb\n1\t2")), JSON.stringify([["a", "b"], ["1", "2"]]), "tab");
});

await test("columns match field names loosely; values fit each field type", () => {
  const t = forms.mergeTable("Full Name,AGREE,colour,Tags,,Full Name\nAnna,yes,Red,a|c,x,y");
  eq(JSON.stringify(t.headers), JSON.stringify(["Full Name", "AGREE", "colour", "Tags", "column 5", "Full Name 2"]), "headers");
  const fields = [
    { name: "full_name", type: "text" }, { name: "agree", type: "checkbox" },
    { name: "Colour", type: "dropdown", options: ["red", "blue"] }, { name: "tags", type: "list", options: ["a", "b", "c"] },
    { name: "missing", type: "text" },
  ];
  const cols = forms.matchColumns(t.headers, fields.map((f) => f.name));
  eq(JSON.stringify(cols), JSON.stringify({ full_name: "Full Name", agree: "AGREE", Colour: "colour", tags: "Tags" }), "columns");
  eq(JSON.stringify(forms.rowValues(fields, cols, t.rows[0])), JSON.stringify({ full_name: "Anna", agree: true, Colour: "red", tags: ["a", "c"] }), "values");
});

await test("file names come from a column, are safe and never repeat", () => {
  const used = new Set();
  eq(forms.mergeFileName("form", { n: "Anna/Smith" }, "n", 0, used), "Anna Smith.pdf", "safe");
  eq(forms.mergeFileName("form", { n: "anna smith" }, "n", 1, used), "anna smith-2.pdf", "repeat");
  eq(forms.mergeFileName("form", { n: "" }, "n", 2, used), "form-3.pdf", "empty");
  eq(forms.mergeFileName("form", {}, "", 3, used), "form-4.pdf", "no column");
});

await test("mail merge makes one filled PDF per row in a ZIP", async () => {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([612, 792]);
  const f = pdf.getForm();
  const tf = f.createTextField("name");
  tf.addToPage(page, { x: 50, y: 700, width: 200, height: 24 });
  const cb = f.createCheckBox("agree");
  cb.addToPage(page, { x: 50, y: 650, width: 18, height: 18 });
  const file = new File([await pdf.save()], "form.pdf", { type: "application/pdf" });
  const fields = await edit.readFields(file);
  const table = forms.mergeTable("name,agree,file\nAnna,yes,a1\nRaj,no,r2\nMei,yes,a1");
  const zip = await forms.mailMerge(table, fields, {
    base: "form", nameColumn: "file",
    fill: async (row) => (await edit.fillForm(file, row, [], false))[0].blob,
  });
  eq(zip.name, "form-merged.zip", "zip name");
  const files = unzipSync(new Uint8Array(await zip.blob.arrayBuffer()));
  eq(Object.keys(files).sort().join(","), "a1-2.pdf,a1.pdf,r2.pdf", "entries");
  const back = await PDFDocument.load(files["r2.pdf"]);
  eq(back.getForm().getTextField("name").getText(), "Raj", "row 2 name");
  eq(back.getForm().getCheckBox("agree").isChecked(), false, "row 2 agree");
  eq((await PDFDocument.load(files["a1.pdf"])).getForm().getCheckBox("agree").isChecked(), true, "row 1 agree");
});

process.exit(results.failed ? 1 : 0);

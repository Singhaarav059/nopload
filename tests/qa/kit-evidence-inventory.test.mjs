import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

test("inventory keeps failed, unavailable, unclaimed and native evidence distinct", () => {
  const dir = mkdtempSync(join(tmpdir(), "kit-inventory-"));
  try {
    const write = (name, data) => { const path = join(dir, name); writeFileSync(path, JSON.stringify(data)); return path; };
    const plan = write("plan", [{slug:"a",family:"text"}, {slug:"b",family:"file"}]);
    const raw = write("raw", {registry:[{slug:"a"},{slug:"b"}],results:[{test:"a",browser:"chromium",ok:false},{test:"b",browser:"chromium",ok:"true"}],browsers:["chromium"],viewport:"phone"});
    const report = write("coverage", {browser:"webkit",viewport:"phone",rows:[{slug:"b",evidence:"default-workflow",focusedPasses:[{test:"existing case"}]}]});
    const native = write("native", [
      {slug:"a",browser:"webkit",viewport:"desktop",scope:"browser-ui-decoded-download",test:"PNG",ok:true},
      {slug:"a",browser:"webkit",viewport:"desktop",scope:"browser-ui-decoded-download",test:"skipped",ok:"skip"},
      {slug:"a",browser:"webkit",viewport:"desktop",scope:"browser-ui-decoded-download",test:"  ",ok:true},
      {slug:"b",browser:"webkit",scope:"browser-ui-decoded-download",test:"untagged",ok:true},
      {slug:"unlisted",browser:"webkit",viewport:"desktop",scope:"browser-ui-decoded-download",test:"unknown",ok:true},
    ]);
    const script = fileURLToPath(new URL("./kit-evidence-inventory.mjs", import.meta.url));
    const output = JSON.parse(execFileSync(process.execPath, [script, "--sha", "a".repeat(40), "--run", "123", plan, raw, report, native], {encoding:"utf8"}));
    const [a,b] = output.rows;
    assert.equal(output.catalogued, 2);
    assert.equal(output.provenance.run, "123");
    assert.equal(output.provenance.verification, "operator-declared; source files do not attest their origin");
    assert.throws(() => execFileSync(process.execPath, [script, plan], {stdio:"pipe"}), /Command failed/);
    assert.equal(a.evidence["chromium/phone"].status, "failed");
    assert.equal(b.evidence["chromium/phone"].status, "malformed-status");
    assert.equal(a.evidence["chromium/desktop"].status, "unavailable");
    assert.equal(a.evidence["webkit/phone"].status, "unclaimed");
    assert.deepEqual(a.evidence["webkit/desktop"].nativePasses, ["PNG"]);
    assert.deepEqual(b.evidence["webkit/desktop"].nativePasses, []);
    assert.equal(b.evidence["webkit/phone"].focusedPasses[0].test, "existing case");
    assert.deepEqual(output.unknown, [{slug:"unlisted",context:"webkit/desktop",status:"not-catalogued"}]);
  } finally { rmSync(dir, {recursive:true,force:true}); }
});

test("focus receipts credit phone behavior and native exports without promoting route status", () => {
  const dir = mkdtempSync(join(tmpdir(), "kit-probe-"));
  try {
    const write = (name, data) => { const path = join(dir, name); writeFileSync(path, JSON.stringify(data)); return path; };
    const timer = {slug:"countdown-timer",browser:"webkit",viewport:"phone",scope:"browser-ui-behavior",test:"Countdown pause, resume, expiry, reset and repeat",ok:true};
    const picker = {slug:"image-color-picker",browser:"chromium",viewport:"phone",scope:"browser-ui-decoded-download",test:"Single pixel, edge average, alpha and exact touch CSS download",ok:true};
    const plan = write("plan", [timer, picker]);
    const proofs = write("proofs", [timer, picker, {...timer,browser:"chromium",ok:false}, {...timer,viewport:"desktop"}, {...timer,browser:"chromium",test:"unapproved"}, {...picker,browser:"webkit",ok:"true"}]);
    const script = fileURLToPath(new URL("./kit-evidence-inventory.mjs", import.meta.url));
    const output = JSON.parse(execFileSync(process.execPath, [script, "--sha", "a".repeat(40), "--run", "123", plan, proofs], {encoding:"utf8"}));
    const [a,b] = output.rows;
    assert.deepEqual(a.evidence["webkit/phone"].behaviorPasses, [timer.test]);
    assert.deepEqual(a.evidence["chromium/phone"].behaviorPasses, []);
    assert.deepEqual(a.evidence["webkit/desktop"].behaviorPasses, []);
    assert.deepEqual(a.evidence["webkit/phone"].nativePasses, []);
    assert.deepEqual(b.evidence["chromium/phone"].nativePasses, [picker.test]);
    assert.deepEqual(b.evidence["webkit/phone"].nativePasses, []);
    assert.equal(b.evidence["chromium/phone"].status, "unavailable");
    assert.equal(output.gaps.find(x => x.slug === a.slug).allOptionsVerified, false);
    assert.equal(output.gaps.find(x => x.slug === a.slug).lacksFocusedEvidence.includes("webkit/phone"), false);
  } finally { rmSync(dir, {recursive:true,force:true}); }
});

test("CSS receipts do not credit missing, failed or malformed contexts", async () => {
  const { receipt } = await import("./kit-probe-cases.mjs");
  const dir = mkdtempSync(join(tmpdir(), "css-probe-"));
  try {
    const [phone, desktop] = receipt("css-playground", "chromium");
    const plan = join(dir,"plan"), results = join(dir,"results");
    writeFileSync(plan, JSON.stringify([{slug:phone.slug,family:"design"}]));
    writeFileSync(results, JSON.stringify([phone, desktop, {...phone,browser:"webkit",ok:false},
      {...desktop,browser:"webkit",test:"not the approved case"}, {...phone,viewport:"tablet"}]));
    const script = fileURLToPath(new URL("./kit-evidence-inventory.mjs", import.meta.url));
    const { rows, gaps } = JSON.parse(execFileSync(process.execPath, [script,"--sha","a".repeat(40),"--run","1",plan,results]));
    assert.deepEqual(rows[0].evidence["chromium/phone"].nativePasses,[phone.test]);
    assert.deepEqual(rows[0].evidence["chromium/desktop"].nativePasses,[desktop.test]);
    assert.deepEqual(rows[0].evidence["webkit/phone"].nativePasses,[]);
    assert.deepEqual(rows[0].evidence["webkit/desktop"].nativePasses,[]);
    assert.equal(rows[0].evidence["chromium/desktop"].status,"unavailable");
    assert.equal(gaps[0].allOptionsVerified,false);
  } finally { rmSync(dir,{recursive:true,force:true}); }
});

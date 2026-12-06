// True-size fragments of AllKit's own tools, built in HTML with real labels and numbers (home v2, "the product
// performs"). Each root carries data-ui: inside it the product's own conventions apply (control borders,
// small radii, a shadow on what floats). They are pictures of the product, so they are aria-hidden where
// they repeat what the page text says; the hero tray next to them is the working tool.

const Pdf = ({ c = "#E5484D" }: { c?: string }) => (
  <svg viewBox="0 0 20 24" width="20" height="24" aria-hidden><path d="M2 1h11l5 5v17H2z" fill="#fff" stroke="#C9CDD6" /><path d="M13 1v5h5" fill="none" stroke="#C9CDD6" /><rect x="0" y="13" width="14" height="7" rx="1.5" fill={c} /><text x="1.6" y="18.6" fontSize="5" fontWeight="700" fill="#fff" fontFamily="system-ui">PDF</text></svg>
);

export function FragMerge({ state = "selected" }: { state?: "empty" | "selected" | "done" }) {
  const files = [["report-q3.pdf", "4 pages", "1.2 MB"], ["annex-tables.pdf", "6 pages", "2.4 MB"], ["signed-cover.pdf", "1 page", "0.3 MB"]];
  return (
    <div data-ui className="ui ui-merge" data-state={state}>
      <div className="ui-bar"><b>Merge PDF</b><span className="ui-dim">{state === "empty" ? "No files yet" : "3 files · 11 pages"}</span></div>
      {state === "empty" ? (
        <div className="ui-drop"><span className="ui-drop-plus">+</span><span><b>Drop PDFs here</b><br /><span className="ui-dim">or choose files · nothing is uploaded</span></span></div>
      ) : (
        <ul className="ui-list">
          {files.map(([n, p, s], i) => (
            <li key={n} data-sel={state === "selected" && i < 2 || undefined}><span className="ui-grip" aria-hidden>⋮⋮</span><Pdf /><span className="ui-name">{n}<small>{p}</small></span><span className="ui-dim">{s}</span></li>
          ))}
        </ul>
      )}
      {state === "done" ? (
        <div className="ui-receipt"><span>merged.pdf</span><b>11 pages · 3.6 MB</b><span className="ui-ok">✓ Done on this device</span><span className="ui-btn ui-btn-acc">Download</span></div>
      ) : (
        <div className="ui-foot"><label className="ui-check"><span data-on="" />Bookmark each file</label><span className="ui-btn ui-btn-acc" data-off={state === "empty" || undefined}>Merge PDFs</span></div>
      )}
    </div>
  );
}

export function FragCompress() {
  return (
    <div data-ui className="ui ui-compress">
      <div className="ui-bar"><b>Compress PDF</b><span className="ui-dim">scan-contract.pdf</span></div>
      <div className="ui-row"><span>Target size</span><span className="ui-seg"><i>Smallest</i><i data-on="">Balanced</i><i>Best quality</i></span></div>
      <div className="ui-slider"><span className="ui-track"><span style={{ width: "62%" }} /></span><span className="ui-knob" style={{ left: "62%" }} /></div>
      <div className="ui-sizes"><span><small>Before</small>18.4 MB</span><span className="ui-arrow">→</span><span><small>After</small><b>2.1 MB</b></span><span className="ui-pill">−89%</span></div>
    </div>
  );
}

export function FragResize() {
  return (
    <div data-ui className="ui ui-resize">
      <div className="ui-bar"><b>Image Resizer</b><span className="ui-dim">beach.jpg · 4032 × 3024</span></div>
      <div className="ui-thumb" role="img" aria-label=""><span className="ui-sun" /><span className="ui-sea" /></div>
      <div className="ui-fields"><label>Width<span className="ui-field">1080</span></label><span className="ui-link">⛓</span><label>Height<span className="ui-field">810</span></label><label>Unit<span className="ui-field ui-select">px ▾</span></label></div>
      <div className="ui-foot"><span className="ui-dim">Lanczos · keeps EXIF</span><span className="ui-btn ui-btn-acc">Resize</span></div>
    </div>
  );
}

export function FragWord() {
  return (
    <div data-ui className="ui ui-word">
      <div className="ui-bar"><b>PDF to Word</b><span className="ui-ok">✓ contract.docx · 9 pages</span></div>
      <div className="ui-doc">
        <p className="ui-doc-h">Service agreement</p>
        <p>This agreement is made between the parties named below and takes effect on the date of the last signature.</p>
        <table><tbody><tr><th>Item</th><th>Qty</th><th>Price</th></tr><tr><td>Design review</td><td>2</td><td>€ 480</td></tr><tr><td>Hosting, 12 months</td><td>1</td><td>€ 216</td></tr></tbody></table>
      </div>
      <div className="ui-foot"><span className="ui-dim">Text and tables stay editable</span><span className="ui-btn">Open in Word</span></div>
    </div>
  );
}

export function FragQr() {
  const cells = Array.from({ length: 21 * 21 }, (_, i) => { const x = i % 21, y = Math.floor(i / 21); const finder = (x < 7 && y < 7) || (x > 13 && y < 7) || (x < 7 && y > 13); if (finder) { const fx = x > 13 ? x - 14 : x, fy = y > 13 ? y - 14 : y; return fx === 0 || fx === 6 || fy === 0 || fy === 6 || (fx > 1 && fx < 5 && fy > 1 && fy < 5); } return ((x * 7 + y * 13 + x * y) % 5) < 2; });
  return (
    <div data-ui className="ui ui-qr">
      <div className="ui-bar"><b>QR Generator</b><span className="ui-dim">Wi-Fi</span></div>
      <div className="ui-qr-body">
        <svg viewBox="0 0 21 21" width="148" height="148" aria-hidden shapeRendering="crispEdges">{cells.map((on, i) => on ? <rect key={i} x={i % 21} y={Math.floor(i / 21)} width="1" height="1" fill="#1F2B4D" /> : null)}</svg>
        <div className="ui-fields ui-fields-col"><label>Network<span className="ui-field">home-5g</span></label><label>Password<span className="ui-field">••••••••••</span></label><label>Error fix<span className="ui-field ui-select">M ▾</span></label></div>
      </div>
      <div className="ui-foot"><span className="ui-dim">SVG · PNG · print sheet</span><span className="ui-btn ui-btn-acc">Save</span></div>
    </div>
  );
}

export function FragJson() {
  return (
    <div data-ui className="ui ui-json">
      <div className="ui-bar"><b>JSON Formatter</b><span className="ui-ok">✓ Valid · 2 objects</span></div>
      <pre className="ui-code"><code>{`[
  {
    "id": 1,
    "name": "Ada",
    "city": "London",
    "tags": ["math", "code"]
  },
  {
    "id": 2,
    "name": "Lin",
    "city": "Oslo"
  }
]`}</code></pre>
      <div className="ui-foot"><span className="ui-seg"><i data-on="">2 spaces</i><i>Tabs</i><i>Minify</i></span><span className="ui-btn">Copy</span></div>
    </div>
  );
}

// Proof fragments: small exact demonstrations beside the claims.
export function FragNetwork() {
  return (
    <div data-ui className="ui ui-net">
      <div className="ui-bar"><b>Network</b><span className="ui-dim">while compressing</span></div>
      <table className="ui-tab"><thead><tr><th>Request</th><th>Sent</th></tr></thead><tbody><tr><td>compress-pdf (page)</td><td>0 B</td></tr><tr><td>qpdf.wasm (from cache)</td><td>0 B</td></tr><tr><td>Your file</td><td><b>never sent</b></td></tr></tbody></table>
    </div>
  );
}
export function FragOffline() {
  return <div data-ui className="ui ui-off"><span className="ui-plane" aria-hidden>✈</span><span><b>Airplane mode</b><br /><span className="ui-dim">Merge PDF still opens and runs</span></span><span className="ui-switch" data-on="" /></div>;
}
export function FragAccount() {
  return <div data-ui className="ui ui-acct"><span className="ui-dim">Sign in</span><s>Email</s><s>Password</s><span className="ui-x">Not needed. Just open a tool.</span></div>;
}
export function FragLang() {
  return (
    <div data-ui className="ui ui-lang">
      <span className="ui-field ui-select">English ▾</span>
      <ul className="ui-menu"><li>Deutsch</li><li>Español</li><li data-sel="">हिन्दी</li><li>日本語</li><li>Português</li></ul>
    </div>
  );
}
export function FragBatch() {
  return (
    <div data-ui className="ui ui-batch">
      <div className="ui-bar"><b>Convert Images</b><span className="ui-dim">40 photos → WebP</span></div>
      <div className="ui-progress"><span style={{ width: "72%" }} /></div>
      <div className="ui-foot"><span>29 of 40 done</span><span className="ui-dim">about 6 s left</span></div>
    </div>
  );
}

// Retry only transient HTTP responses. The caller still verifies every model's pinned hash.
const retryable = new Set([429, 502, 503, 504]);
const maxWait = 15_000;

export async function fetchModel(url, {
  request = fetch,
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
  now = Date.now,
} = {}) {
  for (let attempt = 0; ; attempt++) {
    const response = await request(url);
    if (response.ok) return response;
    if (attempt >= 2 || !retryable.has(response.status)) throw new Error(`HTTP ${response.status}`);
    const hint = response.headers.get("retry-after");
    const delay = hint && /^\d+$/.test(hint) ? Number(hint) * 1000 : hint ? Date.parse(hint) - now() : NaN;
    // Don't violate an upstream request for a longer pause or stall the entire build.
    if (delay > maxWait) throw new Error(`HTTP ${response.status} (retry later)`);
    try { await response.body?.cancel(); } catch { /* response already closed */ }
    await sleep(Math.max(1000 * 2 ** attempt, Number.isFinite(delay) ? delay : 0));
  }
}

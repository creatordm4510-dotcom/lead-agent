import { log } from './log.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MIN_DELAY_MS = Number(process.env.PROZORRO_REQUEST_DELAY_MS) || 300;
let lastRequestAt = 0;

// GET JSON with a global min delay between requests and retries on 429/5xx/network errors.
export async function getJson(url, { retries = 5 } = {}) {
  for (let attempt = 0; ; attempt++) {
    const wait = lastRequestAt + Math.max(MIN_DELAY_MS, 300) - Date.now();
    if (wait > 0) await sleep(wait);
    lastRequestAt = Date.now();

    let res;
    try {
      res = await fetch(url, {
        headers: { Accept: 'application/json', 'User-Agent': 'lead-agent/0.1' },
        signal: AbortSignal.timeout(60_000),
      });
    } catch (err) {
      if (attempt >= retries) throw err;
      const backoff = 2000 * 2 ** attempt;
      log.warn(`network error (${err.message}), retry in ${backoff} ms`);
      await sleep(backoff);
      continue;
    }

    if (res.ok) return res.json();

    if ((res.status === 429 || res.status >= 500) && attempt < retries) {
      const retryAfter = Number(res.headers.get('retry-after'));
      const backoff = retryAfter > 0 ? retryAfter * 1000 : 2000 * 2 ** attempt;
      log.warn(`HTTP ${res.status}, retry in ${backoff} ms`);
      await sleep(backoff);
      continue;
    }

    const err = new Error(`HTTP ${res.status} for ${url}`);
    err.status = res.status;
    throw err;
  }
}

// GET binary content (tender documents) with the same pacing and retries. Returns a Buffer.
export async function getBuffer(url, { retries = 3, maxBytes = 30 * 1024 * 1024 } = {}) {
  for (let attempt = 0; ; attempt++) {
    const wait = lastRequestAt + Math.max(MIN_DELAY_MS, 300) - Date.now();
    if (wait > 0) await sleep(wait);
    lastRequestAt = Date.now();
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'lead-agent/0.1' },
        signal: AbortSignal.timeout(120_000),
      });
      if (!res.ok) {
        if ((res.status === 429 || res.status >= 500) && attempt < retries) throw new Error(`HTTP ${res.status}`);
        const err = new Error(`HTTP ${res.status}`);
        err.fatal = true;
        throw err;
      }
      const len = Number(res.headers.get('content-length'));
      if (len > maxBytes) {
        const err = new Error(`too large (${len} bytes)`);
        err.fatal = true;
        throw err;
      }
      return Buffer.from(await res.arrayBuffer());
    } catch (err) {
      if (err.fatal || attempt >= retries) throw err;
      await sleep(2000 * 2 ** attempt);
    }
  }
}

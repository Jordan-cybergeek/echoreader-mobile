import http from 'node:http';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const puppeteer = require('../.tmp/voice-gen/node_modules/puppeteer-core');

function makeServer(isolated) {
  return http.createServer((req, res) => {
    const headers = { 'Content-Type': 'text/html; charset=utf-8' };
    if (isolated) {
      headers['Cross-Origin-Opener-Policy'] = 'same-origin';
      headers['Cross-Origin-Embedder-Policy'] = 'credentialless';
    }
    res.writeHead(200, headers);
    res.end('<!doctype html><html><body>ok</body></html>');
  });
}

async function runOne(isolated, port) {
  const server = makeServer(isolated);
  await new Promise(r => server.listen(port, '127.0.0.1', r));
  const url = 'http://127.0.0.1:' + port + '/';
  const browser = await puppeteer.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
    userDataDir: '.tmp/chrome-bench-profile',
    protocolTimeout: 240000,
    args: ['--no-sandbox', '--disable-background-timer-throttling', '--disable-renderer-backgrounding']
  });
  try {
    const page = await browser.newPage();
    page.on('console', m => console.log('[page]', m.text()));
    page.on('pageerror', e => console.log('[pageerror]', e.message));
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    return await page.evaluate(async () => {
      const workerCode = `
        let model;
        self.onmessage = async ({ data }) => {
          const t0 = performance.now();
          try {
            if (!model) {
              const { KokoroTTS } = await import('https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/+esm');
              model = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'q8', device: 'wasm' });
              console.log('init done in ' + Math.round(performance.now() - t0) + 'ms | isolated=' + self.crossOriginIsolated);
            }
            const t1 = performance.now();
            const wav = await model.generate(data.text, { voice: 'af_bella', speed: 1 });
            const t2 = performance.now();
            const secs = wav.audio.length / (wav.sampling_rate || 24000);
            self.postMessage({
              loadMs: Math.round(t1 - t0),
              genMs: Math.round(t2 - t1),
              audioSec: Number(secs.toFixed(2)),
              rtf: Number(((t2 - t1) / 1000 / Math.max(0.01, secs)).toFixed(2)),
              isolated: self.crossOriginIsolated
            });
          } catch (e) { self.postMessage({ error: String(e) }); }
        };
      `;
      const worker = new Worker(URL.createObjectURL(new Blob([workerCode], { type: 'text/javascript' })));
      const ask = (text, timeoutMs = 60000) => new Promise((res, rej) => {
        const tm = setTimeout(() => rej(Error('Timed out after ' + timeoutMs + 'ms')), timeoutMs);
        worker.onmessage = e => { clearTimeout(tm); e.data.error ? rej(Error(e.data.error)) : res(e.data); };
        worker.postMessage({ text });
      });
      try {
        const p1 = await ask('A quiet mind is not an empty room.', 90000);
        const p2 = await ask('Thoughts may arrive; they may leave.', 60000);
        return { pageIsolated: window.crossOriginIsolated, p1, p2 };
      } catch (e) {
        return { pageIsolated: window.crossOriginIsolated, error: e.message };
      } finally {
        worker.terminate();
      }
    });
  } finally {
    await browser.close();
    server.close();
  }
}

console.log('--- Single-threaded WASM (cached profile, unthrottled) ---');
console.log(JSON.stringify(await runOne(false, 5191)));
console.log('--- Multi-threaded WASM (COOP/COEP credentialless, 60s timeout) ---');
console.log(JSON.stringify(await runOne(true, 5192)));

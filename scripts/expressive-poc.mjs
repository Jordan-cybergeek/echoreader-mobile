import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const puppeteer = require('../.tmp/voice-gen/node_modules/puppeteer-core');

const OUT = '.tmp/expressive-poc';
fs.mkdirSync(OUT, { recursive: true });

// Same sample passage rendered across distinct delivery styles:
// 1. Neutral (baseline af_bella, speed 1.0)
// 2. Calm storytelling (af_bella, speed 0.92 + natural paragraph breath)
// 3. Dialogue / Character-specific (narrator af_bella + character voice am_adam for quoted speech)
// 4. Suspense / Urgent (am_george, slightly brisker 1.05 + tense pauses)
const PASSAGE = 'The hallway was silent. "Did you hear that?" Marcus whispered, glancing toward the stairs. Mara did not answer; she only held her breath.';

const SAMPLES = [
  {
    id: '01-neutral-kokoro',
    label: 'Neutral narration (af_bella, 1.0x)',
    segments: [{ text: PASSAGE, voice: 'af_bella', speed: 1.0, pauseMs: 0 }]
  },
  {
    id: '02-calm-storytelling-kokoro',
    label: 'Calm storytelling (af_bella, 0.92x + pause)',
    segments: [
      { text: 'The hallway was silent.', voice: 'af_bella', speed: 0.92, pauseMs: 380 },
      { text: '"Did you hear that?" Marcus whispered, glancing toward the stairs.', voice: 'af_bella', speed: 0.94, pauseMs: 320 },
      { text: 'Mara did not answer; she only held her breath.', voice: 'af_bella', speed: 0.90, pauseMs: 0 }
    ]
  },
  {
    id: '03-dialogue-multi-voice-kokoro',
    label: 'Character dialogue (af_bella narrator + am_adam Marcus)',
    segments: [
      { text: 'The hallway was silent.', voice: 'af_bella', speed: 0.95, pauseMs: 240 },
      { text: 'Did you hear that?', voice: 'am_adam', speed: 0.96, pauseMs: 140 },
      { text: 'Marcus whispered, glancing toward the stairs. Mara did not answer; she only held her breath.', voice: 'af_bella', speed: 0.95, pauseMs: 0 }
    ]
  },
  {
    id: '04-suspense-kokoro',
    label: 'Suspenseful delivery (bm_george, paced)',
    segments: [
      { text: 'The hallway was silent.', voice: 'bm_george', speed: 0.92, pauseMs: 420 },
      { text: '"Did you hear that?" Marcus whispered, glancing toward the stairs.', voice: 'bm_george', speed: 1.05, pauseMs: 360 },
      { text: 'Mara did not answer; she only held her breath.', voice: 'bm_george', speed: 0.94, pauseMs: 0 }
    ]
  }
];

function encodeWav(samples, rate) {
  const buf = Buffer.alloc(44 + samples.length * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + samples.length * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(v < 0 ? v * 32768 : v * 32767), 44 + i * 2);
  }
  return buf;
}

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end('<!doctype html><html><body>poc</body></html>');
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const url = 'http://127.0.0.1:' + server.address().port + '/';

const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  userDataDir: '.tmp/chrome-bench-profile',
  protocolTimeout: 600000,
  args: ['--no-sandbox', '--disable-background-timer-throttling', '--disable-renderer-backgrounding']
});

try {
  const page = await browser.newPage();
  page.setDefaultTimeout(0);
  const summary = [];
  await page.exposeFunction('savePocWav', (id, label, genMs, rate, base64) => {
    const raw = Buffer.from(base64, 'base64');
    const samples = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4);
    const file = path.join(OUT, id + '.wav');
    fs.writeFileSync(file, encodeWav(samples, rate));
    const entry = {
      id,
      label,
      genMs,
      audioSec: Number((samples.length / rate).toFixed(2)),
      bytes: fs.statSync(file).size,
      file
    };
    summary.push(entry);
    console.log('Saved PoC:', JSON.stringify(entry));
  });
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.evaluate(async samples => {
    const workerCode = `
      let model;
      self.onmessage = async ({ data }) => {
        try {
          if (!model) {
            const { KokoroTTS } = await import('https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/+esm');
            model = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'q8', device: 'wasm' });
          }
          const t0 = performance.now();
          const wav = await model.generate(data.text, { voice: data.voice, speed: data.speed });
          const audio = wav.audio.slice();
          self.postMessage({ audio, rate: wav.sampling_rate || 24000, ms: Math.round(performance.now() - t0) }, [audio.buffer]);
        } catch (e) { self.postMessage({ error: String(e) }); }
      };
    `;
    const worker = new Worker(URL.createObjectURL(new Blob([workerCode], { type: 'text/javascript' })));
    const synth = (text, voice, speed) => new Promise((res, rej) => {
      worker.onmessage = e => e.data.error ? rej(Error(e.data.error)) : res(e.data);
      worker.postMessage({ text, voice, speed });
    });
    for (const s of samples) {
      const parts = [];
      let totalMs = 0, rate = 24000, totalLen = 0;
      for (const seg of s.segments) {
        const res = await synth(seg.text, seg.voice, seg.speed);
        rate = res.rate;
        totalMs += res.ms;
        parts.push(res.audio);
        totalLen += res.audio.length;
        if (seg.pauseMs > 0) {
          const pad = new Float32Array(Math.round(rate * seg.pauseMs / 1000));
          parts.push(pad);
          totalLen += pad.length;
        }
      }
      const merged = new Float32Array(totalLen);
      let off = 0;
      for (const p of parts) { merged.set(p, off); off += p.length; }
      const bytes = new Uint8Array(merged.buffer);
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      await window.savePocWav(s.id, s.label, totalMs, rate, btoa(bin));
    }
    worker.terminate();
  }, SAMPLES);

  fs.writeFileSync(path.join(OUT, 'summary.json'), JSON.stringify(summary, null, 2));
  console.log('Expressive PoC complete:', summary.length, 'samples');
} finally {
  await browser.close();
  server.close();
}

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const codecSource = fs.readFileSync('web-app/reader-audio-codec.js', 'utf8');
const env = {
  localStorage: { getItem: () => null, setItem() {} },
  Uint8Array, Float32Array, ArrayBuffer, DataView, Math, Number, String, Object
};
env.window = env;
vm.createContext(env);
vm.runInContext(codecSource, env);
const codec = env.EchoAudioCodec;

function readWav(file) {
  const b = fs.readFileSync(file);
  const rate = b.readUInt32LE(24);
  const dataLen = b.readUInt32LE(40);
  const count = dataLen >> 1;
  const samples = new Float32Array(count);
  for (let i = 0; i < count; i++) samples[i] = b.readInt16LE(44 + i * 2) / 32768;
  return { rate, samples, bytes: b.length };
}

function writeWav(file, samples, rate) {
  const buf = Buffer.alloc(44 + samples.length * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + samples.length * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(v < 0 ? v * 32768 : v * 32767), 44 + i * 2);
  }
  fs.writeFileSync(file, buf);
}

function snr(orig, origRate, decoded, decRate) {
  const ratio = origRate / decRate;
  let sig = 0, noise = 0;
  for (let i = 0; i < decoded.length; i++) {
    const from = Math.floor(i * ratio), to = Math.floor((i + 1) * ratio);
    let ref = 0, n = 0;
    for (let j = from; j < to && j < orig.length; j++) { ref += orig[j]; n++; }
    ref = n ? ref / n : 0;
    const err = ref - decoded[i];
    sig += ref * ref;
    noise += err * err;
  }
  return noise > 0 ? 10 * Math.log10(sig / noise) : Infinity;
}

const rawDir = '.tmp/voice-gen/.tmp/voice-gen/raw-common';
const outDir = '.tmp/audio-quality-samples';
fs.mkdirSync(outDir, { recursive: true });

const targets = ['af_bella', 'am_adam', 'bf_emma'];
const report = [];
for (const voice of targets) {
  const srcFile = path.join(rawDir, 'kokoro-' + voice + '-common.wav');
  const orig = readWav(srcFile);
  const seconds = orig.samples.length / orig.rate;
  const origOut = path.join(outDir, voice + '-original-24khz.wav');
  fs.copyFileSync(srcFile, origOut);
  const row = { voice, seconds: Number(seconds.toFixed(2)), originalBytes: orig.bytes, qualities: {} };
  for (const kbps of [32, 64, 96]) {
    const enc = codec.encode(orig.samples, orig.rate, kbps);
    const dec = codec.decode(enc.buffer);
    const wavOut = path.join(outDir, voice + '-adpcm-' + kbps + 'kbps.wav');
    writeWav(wavOut, dec.samples, dec.rate);
    const estHourMB = (enc.bytes / seconds * 3600) / 1e6;
    const db = snr(orig.samples, orig.rate, dec.samples, dec.rate);
    row.qualities[kbps] = {
      storedBytes: enc.bytes,
      ratioVsWav: Number((orig.bytes / enc.bytes).toFixed(2)),
      sampleRate: dec.rate,
      projectedMBPerHour: Number(estHourMB.toFixed(2)),
      snrDb: Number(db.toFixed(2)),
      file: wavOut
    };
  }
  report.push(row);
}
fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));

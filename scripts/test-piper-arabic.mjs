import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const piperSource = fs.readFileSync('web-app/reader-piper-arabic.js', 'utf8');
const kokoroSource = fs.readFileSync('web-app/reader-kokoro.js', 'utf8');

// 1. Voices, engine metadata and bundled preview samples.
const helperContext = { window: {}, console, Object, Array, String, Number, RegExp, Boolean, JSON };
helperContext.window = helperContext;
vm.createContext(helperContext);
vm.runInContext(piperSource, helperContext);
const piper = helperContext.echoPiperArabic;
assert.ok(piper, 'Piper engine API is published');
for (const id of ['piper:ar_JO-kareem-medium', 'piper:pt_PT-tugao-medium', 'piper:ko_KR-kss-medium', 'piper:zh_CN-huayan-medium', 'piper:af_ZA-google-medium', 'piper:ja_JP-kokoro-medium', 'piper:en_US-lessac-medium', 'piper:en_US-amy-medium', 'piper:en_GB-alba-medium', 'piper:en_US-ryan-medium', 'piper:en_US-joe-medium', 'piper:en_US-arctic-medium', 'piper:en_GB-cori-medium', 'piper:en_GB-alan-medium', 'piper:en_US-ljspeech-medium']) {
  const info = piper.voices[id];
  assert.ok(info, 'Voice listed: ' + id);
  assert.ok(info.modelUrl.endsWith('.onnx'), 'Model URL for ' + id);
  assert.ok(info.configUrl.endsWith('.onnx.json'), 'Config URL for ' + id);
  assert.ok(piper.engineSpecs[id], 'Worker has engine spec for ' + id);
  const intro = fs.readFileSync('web-app/' + info.introSample.split('?')[0]);
  const common = fs.readFileSync('web-app/' + info.commonSample.split('?')[0]);
  assert.ok(intro.length > 20000, 'Intro sample exists for ' + id);
  assert.ok(common.length > 20000, 'Common sample exists for ' + id);
  assert.equal(intro.toString('ascii', 0, 4), 'RIFF');
  assert.equal(intro.readUInt16LE(22), 1, 'Mono intro sample for ' + id);
  assert.equal(common.readUInt32LE(24), 24000, '24 kHz sample for ' + id);
  assert.equal(piper.selected(id).name, info.name);
  assert.equal(piper.selected(id).code, info.code);
}
assert.equal(piper.voices['piper:ar_JO-kareem-medium'].engine, 'espeak');
assert.equal(piper.voices['piper:ar_JO-kareem-medium'].espeak, 'ar');
assert.equal(piper.voices['piper:zh_CN-huayan-medium'].engine, 'pinyin');
assert.equal(piper.voices['piper:af_ZA-google-medium'].engine, 'espeak');
assert.equal(piper.voices['piper:af_ZA-google-medium'].espeak, 'af');
assert.equal(piper.voices['piper:ja_JP-kokoro-medium'].engine, 'openjtalk');
assert.equal(piper.engineSpecs['piper:af_ZA-google-medium'].espeak, 'af');
assert.equal(piper.engineSpecs['piper:ja_JP-kokoro-medium'].engine, 'openjtalk');
assert.match(piper.engineSource, /function echoPiperEngine/);
assert.match(piper.engineSource, /onnxruntime-web@1\.20\.1/);
assert.match(piper.engineSource, /espeak-ng@1\.0\.2/);
assert.match(piper.engineSource, /pinyin-pro@3\.26\.0/);
assert.match(piper.engineSource, /piper-plus@0\.9\.1/);
assert.match(piper.engineSource, /piper_plus_wasm_bg\.wasm/);
assert.match(piper.engineSource, /piperJapanesePhones/);

// 2. Phoneme mapping helpers match Piper's id layout.
const arMap = {
  _: [0], '^': [1], $: [2], ' ': [3], '.': [10], a: [14], b: [15], 'ħ': [43], i: [21],
  m: [25], r: [30], 'ˈ': [120], 'ː': [122], 'aɪ': [161]
};
assert.deepEqual(
  Array.from(piper.helpers.espeakIds('mrħbˈaː', arMap, [])),
  [1, 0, 25, 0, 30, 0, 43, 0, 15, 0, 120, 0, 14, 0, 122, 0, 2],
  'Arabic phonemes map to Piper ids with BOS/PAD/EOS'
);
assert.deepEqual(
  Array.from(piper.helpers.espeakIds('baɪ', arMap, [['a', 'ɪ']])),
  [1, 0, 15, 0, 161, 0, 2],
  'Vowel clusters map to their single id'
);
assert.deepEqual(
  Array.from(piper.helpers.espeakIds('b\u200dʒx', arMap, [])),
  [1, 0, 15, 0, 2],
  'Joiners and unknown phonemes are skipped'
);
assert.deepEqual(Array.from(piper.helpers.pinyinSyllable('ni3')), ['n', 'i', '3']);
assert.deepEqual(Array.from(piper.helpers.pinyinSyllable('hao3')), ['h', 'ao', '3']);
assert.deepEqual(Array.from(piper.helpers.pinyinSyllable('er2')), ['Ø', 'er', '2']);
assert.deepEqual(Array.from(piper.helpers.pinyinSyllable('de0')), ['d', 'e', '5']);
const fakePinyin = () => ['ni3', 'hao3', '，', '！'];
assert.deepEqual(
  Array.from(piper.helpers.pinyinPhonemes('你好，！', fakePinyin)),
  ['n', 'i', '3', 'h', 'ao', '3', '，', '！']
);
const zhMap = { '^': [1], _: [0], $: [2], 'Ø': [3], n: [10], i: [39], h: [14], ao: [32], 3: [66], '！': [71], '，': [72] };
assert.deepEqual(
  Array.from(piper.helpers.pinyinIds(['n', 'i', '3', 'h', 'ao', '3', '！'], zhMap)),
  [1, 10, 39, 66, 0, 14, 32, 66, 0, 71, 0, 2],
  'Pinyin groups pad after tones and punctuation'
);
// Japanese OpenJTalk tokens become Piper IPA, then Piper BOS/PAD/EOS ids.
const jaTokens = ['^', '_', 'k', '_', 'o', '_', '[', '_', '\ue01a', '_', 'n', '_', 'i', '_', '\ue00e', '_', 'i', '_', 'w', '_', 'a', '_', '_', '_', '\ue006', '_', 'o', '_', ']', '_', '[', '_', '\ue01b', '_', 'k', '_', 'i', '_', 'd', '_', 'e', '_', 's', '_', 'U', '_', '$'];
const jaPhones = Array.from(piper.helpers.japanesePhones(jaTokens));
assert.equal(jaPhones.join(''), 'ko↑ɴnitɕiwa,kʲo↓ɴkidesɯ.', 'Japanese tokens map to Piper IPA with pause and accent marks');
const jaQuestion = Array.from(piper.helpers.japanesePhones(['^', '_', 'k', '_', 'o', '_', 'o', '_', '\ue010', '_', 'i', '_', 'd', '_', 'e', '_', 's', '_', 'U', '_', '?']));
assert.equal(jaQuestion.join(''), 'kooɕidesɯ?', 'Japanese question keeps question mark without adding a period');
assert.deepEqual(
  Array.from(piper.helpers.japaneseSentences('こんにちは。今日は良い天気です！次の文')),
  ['こんにちは。', '今日は良い天気です！', '次の文'],
  'Japanese text splits into sentences for separate synthesis'
);
const jaMap = { '^': [1], _: [0], $: [2] };
for (const ch of jaPhones) if (!jaMap[ch]) jaMap[ch] = [10 + Object.keys(jaMap).length];
const jaIds = Array.from(piper.helpers.espeakIds(jaPhones.join(''), jaMap, []));
assert.equal(jaIds[0], 1);
assert.equal(jaIds.at(-1), 2);
assert.ok(jaIds.includes(jaMap['↑'][0]) && jaIds.includes(jaMap['↓'][0]) && jaIds.includes(jaMap[','][0]), 'Japanese prosody and pause ids reach the worker');

// 3. End-to-end playback: Arabic selection uses the Piper worker, not device speech.
const requests = [], nodes = [], positions = [], confirms = [], notifications = [], instances = [];
let confirmResult = true, finished = false, speaks = 0, workerScript = '';
let ctx, source, interval;
class FakeBlob {
  constructor(parts) { if (parts && parts[0]) workerScript = String(parts[0]); }
}
class TestWorker {
  constructor() { instances.push(this); }
  postMessage(request) { requests.push(request); }
  terminate() {}
}
class FakeAudioContext {
  constructor() { ctx = this; this.currentTime = 0; }
  async resume() { this.paused = false; }
  async suspend() { this.paused = true; }
  createBuffer(channels, length, rate) { return { copyToChannel() {}, duration: length / rate }; }
  createBufferSource() {
    source = {
      connect() {}, disconnect() {}, start(at) { this.at = at; nodes.push(this); },
      stop() { this.stopped = true; }
    };
    return source;
  }
}
const env = {
  Worker: TestWorker, AudioContext: FakeAudioContext, Blob: FakeBlob,
  URL: { createObjectURL: () => 'blob:worker', revokeObjectURL() {} },
  console, Promise, Map, Set, Array, Object, String, Number, Boolean, RegExp, JSON,
  document: { querySelector: () => null, querySelectorAll: () => [], addEventListener() {} },
  voiceOptions: () => '<option selected>device</option>',
  confirm: message => { confirms.push(message); return confirmResult; },
  state: { voice: 'piper:ar_JO-kareem-medium', speed: 1, player: 'ar-book', playerCharacter: 0 },
  voiceIndex: 0,
  voiceQueue: ['مرحبا. ', 'هذا كتاب جميل.'],
  voiceStarts: [0, 7],
  playbackGeneration: 1,
  playbackActive: true,
  playbackPaused: false,
  notify: text => notifications.push(text),
  save() {},
  nativeVoice: () => false,
  speechSynthesis: { speak() { speaks++; } },
  SpeechSynthesisUtterance: function () {},
  voiceFor: () => ({ voiceURI: 'device-en', name: 'English device', lang: 'en-US' }),
  playFromCharacter() {},
  pausePlayback() { env.playbackActive = false; env.playbackPaused = true; env.echoKokoro.pause(); },
  refreshReaderTransport() {},
  beginNarrationChunk(index, kind) { positions.push(['chunk', index, kind]); },
  publishNarrationPosition: at => positions.push(at),
  finishPlayback() { finished = true; },
  voiceStalled() { throw Error('unexpected stall'); },
  setTimeout: () => 1,
  clearTimeout() {},
  setInterval(fn) { interval = fn; return 1; },
  clearInterval() {}
};
env.window = env;
vm.createContext(env);
vm.runInContext(kokoroSource, env);
vm.runInContext(piperSource, env);
const k = env.echoKokoro;
const flush = () => new Promise(resolve => setImmediate(resolve));
async function until(check) {
  for (let i = 0; i < 50; i++) { if (check()) return; await flush(); }
  assert.ok(check(), 'Expected playback task to finish');
}

assert.equal(k.selected(), 'Kareem', 'Piper voice counts as the selected narrator');
assert.equal(k.brand(), 'Piper');
assert.match(env.voiceOptions(), /piper:ar_JO-kareem-medium" selected/);
assert.match(env.voiceOptions(), /Piper · Kareem \(Arabic\)/);
assert.match(env.voiceOptions(), /Piper · Tugão \(Portuguese \(Portugal\)\)/);
assert.match(env.voiceOptions(), /Piper · Huayan \(Chinese \(Mandarin\)\)/);
assert.match(env.voiceOptions(), /Piper · Anel \(Afrikaans\)/);
assert.match(env.voiceOptions(), /Piper · Sora \(Japanese\)/);

// Consent is required once per Piper voice and names the voice.
confirmResult = false;
assert.equal(k.allow('ar-book'), false, 'Declining the prompt blocks the model download');
assert.equal(confirms.length, 1);
assert.match(confirms[0], /Arabic/);
assert.match(confirms[0], /Kareem/);
assert.match(confirms[0], /60 MB/);
confirmResult = true;
assert.equal(k.allow('ar-book'), true, 'Accepting starts Arabic narration');
assert.equal(confirms.length, 2);
assert.equal(k.allow('ar-book'), true, 'Approval is remembered');
assert.equal(confirms.length, 2);

k.begin();
await until(() => requests.length === 1);
assert.equal(requests[0].voice, 'piper:ar_JO-kareem-medium', 'Worker receives the full Piper voice id');
assert.equal(requests[0].text, 'مرحبا.');
assert.equal(requests[0].speed, 1);
assert.doesNotThrow(() => new vm.Script(workerScript), 'Worker script compiles');
assert.match(workerScript, /echoPiperEngine/);
assert.match(workerScript, /ar_JO-kareem-medium/);
assert.match(workerScript, /pinyin-pro@3\.26\.0/);
assert.match(workerScript, /piper-plus@0\.9\.1/);
assert.match(workerScript, /piper_plus_wasm_bg\.wasm/);
assert.match(workerScript, /openjtalk/);
assert.match(workerScript, /ort-wasm-simd-threaded\.wasm/);
assert.equal(k.label(), 'Loading Piper…');
assert.equal(speaks, 0, 'Device speech synthesis is not used for Piper');
const activeWorker = instances.at(-1);
activeWorker.onmessage({ data: { samples: new Float32Array(22050).fill(0.2), rate: 22050 } });
await until(() => nodes.length === 1 && requests.length === 2);
assert.equal(requests[1].text, 'هذا كتاب جميل.');
assert.equal(speaks, 0, 'No device voice fallback');
activeWorker.onmessage({ data: { samples: new Float32Array(22050).fill(0.2), rate: 22050 } });
await until(() => nodes.length === 2);
ctx.currentTime = 0.5;
interval();
assert.ok(positions.some(p => typeof p === 'number' && p > 0), 'Narration position is published');
k.pause();
assert.equal(ctx.paused, true);
assert.equal(k.resume(), true);
assert.equal(ctx.paused, false);
nodes[0].onended();
nodes[1].onended();
assert.equal(finished, true, 'Arabic narration reaches the end of the book');

// Other Piper voices keep their own full ids and approved prompts.
for (const [id, name, pattern, size] of [
  ['piper:pt_PT-tugao-medium', 'Tugão', /Portuguese \(Portugal\)/, 60],
  ['piper:ko_KR-kss-medium', 'Kss', /Korean/, 60],
  ['piper:zh_CN-huayan-medium', 'Huayan', /Chinese \(Mandarin\)/, 60],
  ['piper:af_ZA-google-medium', 'Anel', /Afrikaans/, 75],
  ['piper:ja_JP-kokoro-medium', 'Sora', /Japanese/, 120],
  ['piper:en_US-lessac-medium', 'Lessac', /English \(US\)/, 60],
  ['piper:en_US-amy-medium', 'Amy', /English \(US\)/, 60],
  ['piper:en_GB-alba-medium', 'Alba', /English \(UK\)/, 60],
  ['piper:en_US-ryan-medium', 'Ryan', /English \(US\)/, 60],
  ['piper:en_US-joe-medium', 'Joe', /English \(US\)/, 60],
  ['piper:en_US-arctic-medium', 'Arctic', /English \(US\)/, 60],
  ['piper:en_GB-cori-medium', 'Cori', /English \(UK\)/, 60],
  ['piper:en_GB-alan-medium', 'Alan', /English \(UK\)/, 60],
  ['piper:en_US-ljspeech-medium', 'Ljspeech', /English \(US\)/, 60]
]) {
  env.state.voice = id;
  assert.equal(k.selected(), name);
  const before = confirms.length;
  assert.equal(k.allow(), true);
  assert.equal(confirms.length, before + 1);
  assert.match(confirms.at(-1), pattern);
  assert.match(confirms.at(-1), new RegExp('~' + size + ' MB'));
  if (id === 'piper:ja_JP-kokoro-medium') assert.match(confirms.at(-1), /voice and pronunciation files/);
  env.playbackGeneration++;
  k.stop();
  env.playbackActive = true;
  env.playbackPaused = false;
  env.voiceQueue = ['test'];
  env.voiceStarts = [0];
  k.begin();
  await until(() => requests.at(-1).voice === id);
  env.playbackGeneration++;
  k.stop();
}

console.log('Piper narration tests passed: voice selection, consent, phoneme ids, worker engine, audio playback, progress, pause/resume, end and no device-voice fallback; Portuguese, Korean, Chinese, Afrikaans and Japanese voices register too.');

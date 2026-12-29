import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const audiobookSource = fs.readFileSync('web-app/reader-audiobook.js','utf8');
const appSource = fs.readFileSync('web-app/app.js', 'utf8');
const speechSource = appSource.slice(appSource.indexOf('function speechChunks'), appSource.indexOf('function canUseGoogleVoice'));

// ---- 1. Audio codec -------------------------------------------------------
const storage = new Map();
const context = {
  Intl, Map, Set, WeakMap, Promise, Date, Math, Number, String, Array, Object, JSON, Error, Uint8Array, Float32Array, ArrayBuffer, DataView,
  console, setTimeout, clearTimeout, setImmediate,
  localStorage: {
    getItem: key => storage.has(key) ? storage.get(key) : null,
    setItem: (key, value) => storage.set(key, String(value)),
    removeItem: key => storage.delete(key)
  },
  navigator: { storage: { estimate: async () => ({ usage: 5_000_000, quota: 2_000_000_000 }) } },
  CustomEvent: class { constructor(type, detail) { this.type = type; this.detail = detail; } },
  confirm: () => true,
  speechChunks: null,
  playbackText: book => String(book.text || '').replace(/\r\n?/g, '\n').trim()
};
context.window = context;
context.window.addEventListener = () => {};
context.document = {
  readyState: 'complete', hidden: false,
  querySelector: () => null, querySelectorAll: () => [],
  addEventListener() {}, createElement: () => ({ style: {}, dataset: {}, setAttribute() {}, appendChild() {}, querySelector: () => null }),
  body: { appendChild() {} }
};
vm.createContext(context);
vm.runInContext(speechSource, context);
vm.runInContext(fs.readFileSync('web-app/reader-audio-codec.js', 'utf8'), context);
const codec = context.window.EchoAudioCodec;

function sine(rate, seconds, hz) {
  const samples = new Float32Array(Math.round(rate * seconds));
  for (let i = 0; i < samples.length; i++) samples[i] = Math.sin(i / rate * hz * 2 * Math.PI) * 0.45;
  return samples;
}
for (const [kbps, rate, expectedBytes] of [[32, 8000, 4016], [64, 16000, 8016], [96, 24000, 12016]]) {
  const input = sine(24000, 1, 330);
  const encoded = codec.encode(input, 24000, kbps);
  assert.equal(encoded.kbps, kbps);
  assert.equal(encoded.rate, rate);
  assert.equal(encoded.bytes, expectedBytes, 'Compressed bytes match ' + kbps + ' kbps for one second');
  assert.equal(encoded.buffer.byteLength, expectedBytes);
  const decoded = codec.decode(encoded.buffer);
  assert.equal(decoded.rate, rate);
  assert.equal(decoded.samples.length, encoded.sampleCount);
  let dot = 0, energyDecoded = 0, energyIdeal = 0;
  for (let i = 0; i < decoded.samples.length; i++) {
    const ideal = Math.sin(i / rate * 330 * 2 * Math.PI) * 0.45;
    dot += decoded.samples[i] * ideal;
    energyDecoded += decoded.samples[i] * decoded.samples[i];
    energyIdeal += ideal * ideal;
  }
  const correlation = dot / Math.sqrt(energyDecoded * energyIdeal);
  assert.ok(correlation > 0.9, 'ADPCM keeps speech-like waveform at ' + kbps + ' kbps (got ' + correlation.toFixed(3) + ')');
}
assert.equal(codec.getQuality(), 64, 'Standard 64 kbps is the default quality');
codec.setQuality(96);
assert.equal(codec.getQuality(), 96);
const legacy = new ArrayBuffer(4 + 4 * 3);
new Float32Array(legacy, 0, 1)[0] = 24000;
new Float32Array(legacy, 4).set([0.1, -0.2, 0.3]);
const oldDecoded = codec.decode(legacy);
assert.equal(oldDecoded.samples.length, 3, 'Earlier raw cache entries still decode');
assert.equal(codec.decode(new Uint8Array([1, 2, 3]).buffer), null);

// ---- 2. Audiobook storage module -----------------------------------------
const cacheStore = new Map();
class HeadersMock {
  constructor(values) { this.values = new Map(Object.entries(values || {})); }
  get(name) { return this.values.has(name) ? this.values.get(name) : null; }
}
class ResponseMock {
  constructor(buffer, options) { this.buffer = buffer; this.headers = new HeadersMock(options && options.headers); }
  async arrayBuffer() { return this.buffer; }
}
const cache = {
  async keys() { return [...cacheStore.keys()].map(url => ({ url })); },
  async match(request) { const key = typeof request === 'string' ? request : request.url; return cacheStore.get(key); },
  async put(request, response) { cacheStore.set(typeof request === 'string' ? request : request.url, response); },
  async delete(request) { return cacheStore.delete(typeof request === 'string' ? request : request.url); }
};
const stores = new Map([['echoreader-kokoro-audio-v4-user-1',cache]]);
context.caches = {
  async open(name) {
    if (!stores.has(name)) {
      const entries = new Map();
      stores.set(name, {
        keys: async () => [...entries.keys()],
        match: async key => entries.get(key),
        put: async (key,value) => entries.set(key,value),
        delete: async key => entries.delete(key)
      });
    }
    return stores.get(name);
  },
  delete: async name => stores.delete(name)
};
context.Response = ResponseMock;
context.currentUser = {id:1};
const calls = [];
let synthDelay = 0;
context.URL = URL;
context.Blob = Blob;
context.notify = () => {};
context.Worker = class {
  postMessage({text}) {
    calls.push(text);
    setTimeout(() => this.onmessage({data:{samples:new Float32Array(4000).fill(0.1),rate:24000}}), synthDelay);
  }
};
context.state = {
  books: [
    { id: 'quiet', title: 'A Quiet Mind', author: 'Dr. Leona Park', chapters: 12, progress: 32, text: 'Chapter One\n\nFirst short sentence. Second short sentence.\n\nChapter Two\n\nThird short sentence. Fourth short sentence.' },
    { id: 'long', title: 'Long Book', author: 'Writer', chapters: 2, progress: 0, text: 'Chapter One\n\nOne. Two. Three. Four. Five. Six. Seven. Eight.\n\nChapter Two\n\nNine. Ten. Eleven. Twelve.' }
  ],
  voice: 'kokoro:af_heart', speed: 1, player: 'quiet', playerCharacter: 0, readerPositions: {},
  experimentalVoiceOptIn: true, bookmarks: ['page-one'], favorites: ['quiet']
};
context.testActiveBook = context.state.books[0];
vm.runInContext(fs.readFileSync('web-app/reader-kokoro.js', 'utf8'), context);
const engine = context.echoKokoro;
const generate = engine.synthesize;
const passages = [];
engine.synthesize = request => { passages.push(request.text); return generate(request); };
context.window.recordReaderNotification = () => {};
context.window.dispatchEvent = () => {};
context.window.requestAnimationFrame = fn => fn();

vm.runInContext(audiobookSource, context);
const audiobook = context.echoAudiobook;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitFor(check, timeout = 2000) {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeout) throw Error('Timed out waiting for audiobook state');
    await wait(5);
  }
}

// Plan: headings become chapters, chunks stay exact and remember their chapter.
const plan = audiobook.buildPlan(context.state.books[0]);
assert.equal(plan.chapters.length, 2);
assert.equal(plan.chapters[0].title, 'Chapter One');
assert.equal(plan.chapters[1].title, 'Chapter Two');
assert.equal(plan.chunks.join(''), plan.text, 'Plan chunks preserve the full book text');
assert.ok(plan.chapters[0].chunkIndexes.every(index => plan.chapterOfChunk[index] === 0));
assert.ok(plan.chapters[1].chunkIndexes.every(index => plan.chapterOfChunk[index] === 1));
assert.ok(plan.chapters[0].chunkIndexes.length > 0 && plan.chapters[1].chunkIndexes.length > 0);

// Storage estimates follow the 32/64/96 kbps choices.
assert.equal(audiobook.formatBytes(codec.estimateBytes(8 * 3600, 64)), '230.4 MB');
assert.equal(audiobook.formatBytes(codec.estimateBytes(8 * 3600, 32)), '115.2 MB');
assert.equal(audiobook.formatBytes(codec.estimateBytes(8 * 3600, 96)), '345.6 MB');
assert.equal(audiobook.formatDuration(8 * 3600), '8h');
assert.equal(audiobook.formatDuration(3600 + 12 * 60), '1h 12m');

let stats = await audiobook.collectStats('quiet');
assert.equal(stats.readyChunks, 0);
assert.equal(stats.totalChunks, plan.chunks.length);
assert.equal(stats.totalChapters, 2);
assert.equal(stats.bookBytes, 0);

// Download the whole book. Chunks arrive in reading order and persist.
calls.length = 0;
codec.setQuality(64);
assert.equal(await audiobook.start({ bookId: 'quiet' }), true);
await waitFor(() => context.echoAudiobook.currentJob() && context.echoAudiobook.currentJob().status === 'complete');
assert.deepEqual(passages.splice(0), Array.from(plan.chunks), 'Generation follows the book order from the reading position');
assert.equal(await cache.keys().then(keys => keys.length), plan.chunks.length);
assert.equal(storage.get('echoreader-audiobook-job-v2-user-1'), undefined, 'Completed jobs leave no resume marker');
stats = await audiobook.collectStats('quiet');
assert.equal(stats.readyChunks, plan.chunks.length);
assert.equal(stats.readyChapters, 2);
assert.ok(stats.chapters.every(chapter => chapter.full));
assert.ok(stats.bookBytes > 0);
const storedBytes = stats.bookBytes;

// Resume only regenerates the passages that are missing.
const removedChunkIndex = plan.chapters[0].chunkIndexes[0];
const removedKey = context.echoKokoro.keyFor('quiet', 'kokoro:af_heart', 1, plan.chunks[removedChunkIndex]);
await cache.delete(removedKey);
calls.length = 0;
assert.equal(await audiobook.start({ bookId: 'quiet', chapters: [0] }), true);
await waitFor(() => context.echoAudiobook.currentJob().status === 'complete');
assert.deepEqual(passages.splice(0), [plan.chunks[removedChunkIndex]], 'Only the missing passage is made again');
assert.equal((await audiobook.collectStats('quiet')).readyChunks, plan.chunks.length);

// Pause holds the queue, resume continues, cancel stops and cleans the marker.
cacheStore.clear();
calls.length = 0;
synthDelay = 20;
assert.equal(await audiobook.start({ bookId: 'quiet' }), true);
await waitFor(() => calls.length >= 1);
audiobook.pause();
await wait(60);
const pausedJob = context.echoAudiobook.currentJob();
assert.equal(pausedJob.status, 'paused');
const doneWhenPaused = pausedJob.done;
await wait(70);
assert.equal(pausedJob.done, doneWhenPaused, 'Paused download does not continue');
assert.match(storage.get('echoreader-audiobook-job-v2-user-1'), /"status":"paused"/);
audiobook.resume();
await waitFor(() => pausedJob.status === 'complete');
assert.equal((await cache.keys()).length, plan.chunks.length);
cacheStore.clear();
calls.length = 0;
assert.equal(await audiobook.start({ bookId: 'quiet' }), true);
await waitFor(() => calls.length >= 1);
audiobook.cancel();
const callsAtCancel = calls.length;
await wait(80);
assert.ok(calls.length <= callsAtCancel + 1, 'Cancelled download stops after the current passage');
assert.equal(context.echoAudiobook.currentJob(), null);
assert.equal(storage.get('echoreader-audiobook-job-v2-user-1'), undefined, 'Cancelled jobs remove the resume marker');

// Deleting chapter audio keeps the book, bookmarks and reading progress.
cacheStore.clear();
calls.length = 0;
synthDelay = 0;
assert.equal(await audiobook.start({ bookId: 'quiet' }), true);
await waitFor(() => context.echoAudiobook.currentJob().status === 'complete');
let afterAll = await audiobook.collectStats('quiet');
assert.equal(afterAll.readyChapters, 2);
const removed = await audiobook.deleteChapterAudio('quiet', 0);
assert.ok(removed > 0);
assert.ok(removed < plan.chunks.length, 'Chapter delete removes only that chapter');
afterAll = await audiobook.collectStats('quiet');
assert.equal(afterAll.readyChapters, 1);
assert.equal(afterAll.chapters[0].ready, 0);
assert.ok(afterAll.chapters[1].full);
await audiobook.deleteBookAudio('quiet');
afterAll = await audiobook.collectStats('quiet');
assert.equal(afterAll.bookBytes, 0);
assert.equal(afterAll.readyChunks, 0);
assert.equal(context.state.books[0].text, plan.text, 'The book text is untouched');
assert.equal(context.state.books[0].progress, 32, 'Reading progress is untouched');
assert.deepEqual(Array.from(context.state.bookmarks), ['page-one'], 'Bookmarks are untouched');

console.log('Audiobook storage tests passed: compressed ADPCM 32/64/96 kbps, exact sizes and estimates, chapter plan, progressive generation, resume without regeneration, pause/resume/cancel, chapter and book audio deletion without touching book data.');

// Exercise the real download and verification path, stubbing only storage and the model.
const notices = [];
context.recordReaderNotification = text => notices.push(text);
const storageApi = context.caches;
const realPut = cache.put;
const jobKey = 'echoreader-audiobook-job-v2-user-1';
const waitStatus = (api, status) => waitFor(() => api.currentJob()?.status === status);
async function expectFailure() {
  notices.length = 0;
  await audiobook.start({bookId:'quiet'});
  await waitStatus(audiobook,'error');
  assert.equal(audiobook.currentJob().done,0);
  assert.ok(!notices.some(s => s.includes('ready offline')));
}
context.caches = undefined;
await expectFailure();
context.caches = storageApi;
cache.put = async () => { throw new Error('Storage denied'); };
await expectFailure();
cache.put = async (key,response) => {
  response.buffer = new ArrayBuffer(response.buffer.byteLength);
  await realPut(key,response);
};
await expectFailure();
assert.equal((await audiobook.collectStats('quiet')).readyChunks,0);
cacheStore.clear();
cache.put = async (key,response) => {
  if (cacheStore.size) throw Object.assign(Error('Full'),{name:'QuotaExceededError'});
  await realPut(key,response);
};
await audiobook.start({bookId:'quiet'});
await waitStatus(audiobook,'error');
assert.equal(audiobook.currentJob().done,1);
assert.ok(audiobook.currentJob().error.includes((plan.chunks.length-1)+' of '+plan.chunks.length+' passages remaining'));
assert.equal(JSON.parse(storage.get(jobKey)).status,'error');
const firstClip = [...cacheStore.values()][0];
cache.put = realPut;
const restart = () => {
  let resume;
  context.setTimeout = (fn,ms) => ms === 1500 ? (resume=fn) : setTimeout(fn,ms);
  vm.runInContext(audiobookSource,context);
  context.setTimeout = setTimeout;
  return resume();
};
await restart();
const reloaded = context.echoAudiobook;
await waitFor(() => reloaded.currentJob()?.done === 1);
assert.equal(reloaded.currentJob().status,'paused');
calls.length=0;
reloaded.resume();
await waitStatus(reloaded,'complete');
assert.equal(calls.length,plan.chunks.length-1);
assert.equal([...cacheStore.values()][0],firstClip);
firstClip.buffer = new ArrayBuffer(2);
assert.equal((await reloaded.collectStats('quiet')).readyChunks,plan.chunks.length-1);
calls.length=0;
await reloaded.start({bookId:'quiet'});
await waitStatus(reloaded,'complete');
assert.equal(calls.length,1);
const accountOneBytes=(await reloaded.collectStats('quiet')).allBytes;
context.currentUser={id:2};
assert.equal(reloaded.currentJob(),null);
assert.equal((await reloaded.collectStats('quiet')).allBytes,0);
await reloaded.start({bookId:'quiet'});
await waitStatus(reloaded,'complete');
await reloaded.deleteBookAudio('quiet');
assert.equal((await reloaded.collectStats('quiet')).readyChunks,0);
context.currentUser={id:1};
assert.equal((await reloaded.collectStats('quiet')).allBytes,accountOneBytes);
assert.equal((await reloaded.collectStats('quiet')).readyChunks,plan.chunks.length);
context.currentUser={id:2};
const originalChunks=context.speechChunks;
context.speechChunks=()=>['Chapter One\n','Repeat.\n','Chapter Two\n','Repeat.\n'];
context.state.books.push({id:'duplicate',text:context.speechChunks().join(''),chapters:2});
await reloaded.start({bookId:'duplicate'});
await waitStatus(reloaded,'complete');
assert.equal(await reloaded.deleteChapterAudio('duplicate',0),2);
assert.equal((await reloaded.collectStats('duplicate')).chapters[1].full,true);
context.speechChunks=originalChunks;
const legacyCache=await storageApi.open('echoreader-kokoro-audio-v3');
await legacyCache.put('old',firstClip);
await engine.clearAudioCache();
assert.equal((await reloaded.collectStats('duplicate')).allBytes,0);
assert.equal(await legacyCache.match('old'),firstClip);
synthDelay=40;
calls.length=0;
await reloaded.start({bookId:'quiet'});
await waitFor(()=>calls.length>0);
context.currentUser=null;
await wait(100);
assert.equal(reloaded.currentJob(),null);
assert.equal((await reloaded.collectStats('quiet')).allBytes,0);
context.currentUser={id:2};
assert.equal((await reloaded.collectStats('quiet')).allBytes,0);
context.currentUser={id:1};
assert.equal((await reloaded.collectStats('quiet')).allBytes,accountOneBytes);
// savedBooks lists actual measured storage per book, including after deleting another book.
const statsWithSaved = await reloaded.collectStats('quiet');
assert.ok(Array.isArray(statsWithSaved.savedBooks));
assert.equal(statsWithSaved.savedBooks.length, 1);
assert.equal(statsWithSaved.savedBooks[0].bookId, 'quiet');
assert.equal(statsWithSaved.savedBooks[0].bytes, accountOneBytes);
assert.equal(statsWithSaved.savedBooks[0].clips, plan.chunks.length);
assert.ok(statsWithSaved.chapters.every(ch => ch.durationSeconds > 0));
// Dynamic reprioritisation: jumping reading position mid-download generates the new position next.
context.currentUser = { id: 3 };
const jumpBook = context.state.books[1];
const jumpPlan = reloaded.buildPlan(jumpBook);
context.state.player = 'long';
context.state.playerCharacter = 0;
synthDelay = 25;
passages.length = 0;
await reloaded.start({ bookId: 'long' });
await waitFor(() => passages.length >= 1);
// Move reading position to the last chunk while downloading.
const lastChunkOffset = jumpPlan.starts[jumpPlan.starts.length - 1];
context.state.playerCharacter = lastChunkOffset;
await waitStatus(reloaded, 'complete');
assert.equal(passages[0], jumpPlan.chunks[0], 'Started from initial reading position');
assert.equal(passages[1], jumpPlan.chunks[jumpPlan.chunks.length - 1], 'Reprioritised immediately to the jumped reading position');
synthDelay = 0;
console.log('Verified missing storage, failed writes, corruption, quota, reload, account isolation, duplicate passages, scoped clearing and logout.');
console.log('Verified per-book measured storage summary and dynamic reprioritisation on reading-position jump.');

// Narrator-specific versions: switching narrator preserves existing recordings and exposes narratorVersions.
context.currentUser = { id: 1 };
const quietStats = await reloaded.collectStats('quiet');
assert.ok(Array.isArray(quietStats.narratorVersions));
assert.equal(quietStats.narratorVersions.length, 1);
assert.equal(quietStats.narratorVersions[0].voice, 'kokoro:af_heart');
assert.equal(quietStats.narratorVersions[0].name, 'Heart');
assert.equal(quietStats.narratorVersions[0].accent, 'US English');
assert.equal(quietStats.narratorVersions[0].complete, true);
// Switch to Michael — Heart's recording stays preserved and listed in otherNarratorVersions.
context.state.voice = 'kokoro:am_michael';
const afterSwitch = await reloaded.collectStats('quiet');
assert.equal(afterSwitch.readyChunks, 0);
assert.equal(afterSwitch.otherNarratorVersions.length, 1);
assert.equal(afterSwitch.otherNarratorVersions[0].voice, 'kokoro:af_heart');
assert.ok(afterSwitch.bookBytes > 0);
// Delete only Heart's narrator version without touching book data.
const deletedHeart = await reloaded.deleteNarratorAudio('quiet', afterSwitch.otherNarratorVersions[0].id);
assert.ok(deletedHeart > 0);
assert.equal((await reloaded.collectStats('quiet')).bookBytes, 0);
context.state.voice = 'kokoro:af_heart';
console.log('Verified narrator-specific versions, preservation on voice switch, and per-narrator deletion.');

// Verified offline summary map for Library badges and Downloaded filter.
context.currentUser = { id: 3 };
await reloaded.refreshOfflineMap();
const longOffline = reloaded.offlineStatus('long');
assert.ok(longOffline && longOffline.full === true, 'Completed download appears verified in offlineStatus');
assert.equal(longOffline.name, 'Heart');
assert.equal(longOffline.percent, 100);
context.currentUser = { id: 1 };
assert.equal(reloaded.offlineStatus('long'), null, 'Offline map is isolated per account');
console.log('Verified offlineStatus map and per-account isolation for Library badges.');

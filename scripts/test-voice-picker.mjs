import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const pickerSource = fs.readFileSync('web-app/reader-voice-picker.js', 'utf8');

const kokoroIds = [
  ['kokoro:af_heart', 'Kokoro · Heart (US English)'],
  ['kokoro:af_bella', 'Kokoro · Bella (US English)'],
  ['kokoro:af_nicole', 'Kokoro · Nicole (US English)'],
  ['kokoro:af_sarah', 'Kokoro · Sarah (US English)'],
  ['kokoro:af_sky', 'Kokoro · Sky (US English)'],
  ['kokoro:am_adam', 'Kokoro · Adam (US English)'],
  ['kokoro:am_echo', 'Kokoro · Echo (US English)'],
  ['kokoro:am_michael', 'Kokoro · Michael (US English)'],
  ['kokoro:bf_emma', 'Kokoro · Emma (UK English)'],
  ['kokoro:bf_alice', 'Kokoro · Alice (UK English)'],
  ['kokoro:bf_lily', 'Kokoro · Lily (UK English)'],
  ['kokoro:bm_daniel', 'Kokoro · Daniel (UK English)'],
  ['kokoro:bm_george', 'Kokoro · George (UK English)'],
  ['kokoro:bm_lewis', 'Kokoro · Lewis (UK English)']
];

const listeners = new Map();
function addListener(target, type, fn) {
  const key = target + ':' + type;
  if (!listeners.has(key)) listeners.set(key, []);
  listeners.get(key).push(fn);
}
function fire(target, type, event = {}) {
  for (const fn of listeners.get(target + ':' + type) || []) fn(event);
}

class FakeClassList {
  constructor() { this.set = new Set(); }
  add(...names) { names.forEach(n => this.set.add(n)); }
  remove(...names) { names.forEach(n => this.set.delete(n)); }
  toggle(name, force) {
    if (force === undefined) { if (this.set.has(name)) { this.set.delete(name); return false; } this.set.add(name); return true; }
    if (force) this.set.add(name); else this.set.delete(name);
    return force;
  }
  contains(name) { return this.set.has(name); }
}

function makeEl(tag = 'div') {
  const attrs = new Map();
  const elListeners = new Map();
  const el = {
    tagName: tag.toUpperCase(),
    id: '',
    className: '',
    innerHTML: '',
    textContent: '',
    value: '',
    hidden: false,
    open: false,
    dataset: {},
    classList: new FakeClassList(),
    children: [],
    style: {},
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.get(k) || null; },
    removeAttribute(k) { attrs.delete(k); },
    addEventListener(type, fn) {
      if (!elListeners.has(type)) elListeners.set(type, []);
      elListeners.get(type).push(fn);
    },
    dispatchEvent(evt) {
      for (const fn of elListeners.get(evt.type) || []) fn(evt);
    },
    focus() {},
    scrollIntoView() {},
    contains() { return true; },
    showModal() { this.open = true; },
    close() { this.open = false; this.dispatchEvent({ type: 'close' }); },
    querySelector(sel) {
      if (sel === '[data-voice-picker-status]') return statusEl;
      if (sel === '[data-voice-list]') return listEl;
      if (sel === '[data-voice-overview]') return overviewEl;
      if (sel === '[data-voice-filters]') return filtersEl;
      if (sel === '[data-voice-lang-bar]') return langBarEl;
      if (sel === '[data-voice-search]') return searchEl;
      if (sel === '[data-voice-picker-apply]') return applyEl;
      if (sel === '[data-voice-picker-close]') return closeEl;
      if (sel === '.voice-row.is-selected') return null;
      const playMatch = sel.match(/^\[data-voice-play="([^"]+)"\]$/);
      if (playMatch) {
        const key = playMatch[1].replace(/\\/g, '');
        return playButtons.get(key) || null;
      }
      if (sel === '.voice-row-play-icon') return iconEl;
      if (sel === '.voice-row-play-state') return stateEl;
      return null;
    },
    querySelectorAll(sel) {
      if (sel === '[data-voice-mode]') return modeButtons;
      if (sel === '[data-voice-row]') return [];
      if (sel === '.voice-row-play') return [...playButtons.values()];
      return [];
    }
  };
  return el;
}

const statusEl = makeEl('span');
const listEl = makeEl('div');
const overviewEl = makeEl('section');
const filtersEl = makeEl('div');
const langBarEl = makeEl('div');
const searchEl = makeEl('input');
const applyEl = makeEl('button');
const closeEl = makeEl('button');
const iconEl = makeEl('span');
const stateEl = makeEl('span');
const modeButtons = [
  Object.assign(makeEl('button'), { dataset: { voiceMode: 'intro' } }),
  Object.assign(makeEl('button'), { dataset: { voiceMode: 'common' } })
];
const playButtons = new Map();
for (const [id, label] of kokoroIds) {
  const b = makeEl('button');
  b.dataset = { voicePlay: id, voiceName: label.split(' · ')[1].split(' (')[0] };
  b.querySelector = s => s === '.voice-row-play-icon' ? iconEl : s === '.voice-row-play-state' ? stateEl : null;
  playButtons.set(id, b);
}

const options = kokoroIds.map(([value, textContent]) => ({ tagName: 'OPTION', value, textContent }));
options.push({ tagName: 'OPTION', value: 'device-en', textContent: 'Samantha · en-US' });
const selectEl = {
  id: 'reader-voice',
  value: 'kokoro:af_bella',
  selectedIndex: 1,
  options,
  children: [
    { tagName: 'OPTGROUP', label: 'Kokoro AI · On device', children: options.slice(0, 14) },
    { tagName: 'OPTGROUP', label: 'Device voices', children: options.slice(14) }
  ],
  dispatchEvent(evt) {
    if (evt.type === 'change') this.selectedIndex = this.options.findIndex(o => o.value === this.value);
  }
};

const createdAudios = [];
class FakeAudio {
  constructor(src) {
    this.src = src;
    this.preload = '';
    this.paused = true;
    this.handlers = new Map();
    createdAudios.push(this);
  }
  addEventListener(type, fn) {
    if (!this.handlers.has(type)) this.handlers.set(type, []);
    this.handlers.get(type).push(fn);
  }
  emit(type) { for (const fn of this.handlers.get(type) || []) fn(); }
  play() { this.paused = false; return Promise.resolve(); }
  pause() { this.paused = true; }
  removeAttribute() { this.src = ''; }
  load() {}
}

let synthCalls = [];
let synthCancels = 0;
let kokoroPreviewCalls = [];
let kokoroReady = false;

const context = {
  CSS: { escape: s => s.replace(/:/g, '\\:') },
  Event: class { constructor(type) { this.type = type; } },
  Audio: FakeAudio,
  uiIcon: name => '<i data-icon="' + name + '"></i>',
  state: { speed: 1 },
  speechSynthesis: {
    speaking: false,
    pending: false,
    cancel() { synthCancels++; this.speaking = false; this.pending = false; },
    getVoices() { return [{ voiceURI: 'device-en', name: 'Samantha', lang: 'en-US' }]; },
    speak(u) { synthCalls.push(u); this.speaking = true; }
  },
  SpeechSynthesisUtterance: class { constructor(text) { this.text = text; this.rate = 1; } },
  echoKokoro: {
    isReady: () => kokoroReady,
    stopPreview() {},
    preview(voice, text, hooks) { kokoroPreviewCalls.push({ voice, text }); hooks?.onPlay?.(); }
  },
  document: {
    body: { appendChild(el) { context._dialog = el; } },
    querySelector(sel) {
      if (sel === '#reader-voice') return selectEl;
      if (sel === '[data-voice-picker-open]') return makeEl('button');
      return null;
    },
    querySelectorAll() { return []; },
    createElement: makeEl,
    addEventListener(type, fn) { addListener('doc', type, fn); }
  },
  console, Promise, Map, Set, Array, Object, String, Number, Boolean, RegExp
};
context.window = context;
vm.createContext(context);
vm.runInContext(fs.readFileSync('web-app/reader-kokoro-languages.js','utf8'),context);
vm.runInContext(fs.readFileSync('web-app/reader-piper-arabic.js','utf8'),context);
vm.runInContext(pickerSource, context);

// 1. All 14 Kokoro voices render with personality traits & recommended uses.
context.echoVoicePicker.open();
for (const [id] of kokoroIds) {
  assert.ok(listEl.innerHTML.includes(id), 'List includes ' + id);
  const sampleFile = 'web-app/voice-samples/' + id.replace(':', '-') + '.mp3';
  assert.ok(fs.existsSync(sampleFile), 'Bundled intro sample exists: ' + sampleFile);
}
assert.ok(listEl.innerHTML.includes('Storytelling, novels &amp; evening reading'), 'Bella has storytelling/evening description');
assert.ok(listEl.innerHTML.includes('Academic, professional &amp; educational'), 'Michael has academic/professional description');
assert.ok(listEl.innerHTML.includes('News, articles &amp; informative non-fiction'), 'Daniel has news/articles description');
assert.ok(overviewEl.innerHTML.includes('Calm, soft and relaxed'), 'Current narrator overview shows Bella description');

// 2. Intro preview plays on first click without loading Kokoro model; switching stops previous preview.
function clickClosest(map) {
  fire('doc', 'click', {
    target: { closest(sel) { return map[sel] || null; } }
  });
}
clickClosest({ '[data-voice-play]': playButtons.get('kokoro:af_bella') });
assert.equal(createdAudios.length, 1);
assert.equal(createdAudios[0].src, 'voice-samples/kokoro-af_bella.mp3?v=3');
assert.equal(kokoroPreviewCalls.length, 0, 'Intro preview never invokes Kokoro model');
createdAudios[0].emit('playing');
assert.ok(playButtons.get('kokoro:af_bella').classList.contains('is-playing'));

// Switch to Adam — Bella must stop immediately (no overlapping audio).
clickClosest({ '[data-voice-play]': playButtons.get('kokoro:am_adam') });
assert.equal(createdAudios[0].paused, true, 'Previous preview is paused');
assert.equal(createdAudios[0].src, '', 'Previous preview src is cleared');
assert.equal(createdAudios[1].src, 'voice-samples/kokoro-am_adam.mp3?v=3');
assert.ok(!playButtons.get('kokoro:af_bella').classList.contains('is-playing'));

// 3. Same-sentence comparison mode: honest error when audio fails & model not loaded.
clickClosest({ '[data-voice-mode]': modeButtons[1] });
assert.equal(createdAudios[1].paused, true, 'Switching mode stops current preview');
clickClosest({ '[data-voice-play]': playButtons.get('kokoro:af_bella') });
const commonAttempt = createdAudios[2];
assert.equal(commonAttempt.src, 'voice-samples/kokoro-af_bella-common.wav?v=1');
commonAttempt.emit('error');
await new Promise(r => setImmediate(r));
assert.equal(kokoroPreviewCalls.length, 0, 'Missing common audio must NOT force a Kokoro download');
assert.ok(statusEl.textContent.includes('could not be played'), 'Clear honest status message shown');
assert.ok(statusEl.classList.contains('is-error'));
assert.ok(playButtons.get('kokoro:af_bella').classList.contains('is-error'));

// 4. Same-sentence comparison mode: uses live Kokoro preview if model is ALREADY loaded.
kokoroReady = true;
clickClosest({ '[data-voice-play]': playButtons.get('kokoro:af_heart') });
createdAudios[3].emit('error');
await new Promise(r => setImmediate(r));
assert.equal(kokoroPreviewCalls.length, 1);
assert.equal(kokoroPreviewCalls[0].voice, 'kokoro:af_heart');
assert.equal(kokoroPreviewCalls[0].text, 'A quiet mind makes room for new ideas. This is EchoReader.');
assert.ok(playButtons.get('kokoro:af_heart').classList.contains('is-playing'));

// 5. Device voice comparison does NOT call speechSynthesis.cancel() unnecessarily when idle.
const cancelsBefore = synthCancels;
const devBtn = Object.assign(makeEl('button'), { dataset: { voicePlay: 'device-en', voiceName: 'Samantha' } });
playButtons.set('device-en', devBtn);
context.speechSynthesis.speaking = true;
context.echoVoicePicker.close();
context.echoVoicePicker.open();
clickClosest({ '[data-voice-play]': devBtn });
assert.equal(synthCancels, cancelsBefore, 'Settings leave in-progress book narration alone');
assert.equal(synthCalls.length, 0, 'A device sample is not queued behind the book');
context.speechSynthesis.speaking = false;
clickClosest({ '[data-voice-mode]': modeButtons[1] });
clickClosest({ '[data-voice-play]': devBtn });
assert.equal(synthCancels, cancelsBefore, 'Avoids unnecessary cancel() before first speak()');
assert.equal(synthCalls.length, 1);
assert.equal(synthCalls[0].text, 'A quiet mind makes room for new ideas. This is EchoReader.');

// 6. All 14 intro MP3s and all 14 same-sentence WAVs exist and contain real audio.
for (const [id] of kokoroIds) {
  const size = fs.statSync('web-app/voice-samples/' + id.replace(':', '-') + '.mp3').size;
  assert.ok(size > 10000, 'Intro sample file is real audio: ' + id + ' (' + size + ' bytes)');
  const commonSize = fs.statSync('web-app/voice-samples/' + id.replace(':', '-') + '-common.wav').size;
  assert.ok(commonSize > 100000, 'Common comparison file is real audio: ' + id + ' (' + commonSize + ' bytes)');
}

console.log('Voice picker tests passed: 14 Kokoro voices & descriptions, bundled intro MP3s, first-click preview without model download, no overlapping audio, honest missing same-sentence handling, loaded-model fallback, and idle speechSynthesis guard.');

// 7. Multilingual language detection & compatible voice filtering.
for (const [id,[,lang,name]] of Object.entries(context.echoLanguageEngine().voices)) {
  const item={tagName:'OPTION',value:'kokoro:'+id,textContent:'Kokoro · '+name+' ('+lang+')'};
  options.push(item);
  selectEl.children[0].children.push(item);
}
context.activeBook = { id: 'es-book', text: 'El viento de la tarde cruzaba los caminos de la ciudad con una calma antigua.' };
context.echoVoicePicker.open();
assert.ok(langBarEl.innerHTML.includes('Book: Spanish'), 'Detects Spanish book language');
assert.ok(listEl.innerHTML.includes('kokoro:ef_dora'));
assert.ok(listEl.innerHTML.includes('Spanish fiction, stories &amp; everyday reading'), 'Foreign voice shows recommended uses');
assert.ok(!listEl.innerHTML.includes('kokoro:ff_siwis'));
assert.ok(!listEl.innerHTML.includes('kokoro:af_bella'), 'Hides English-only Kokoro voices when filtering for Spanish unless overridden');
function language(value) {
  fire('doc','change',{target:{matches:s=>s==='[data-voice-lang]',value}});
}
language('fr');
assert.ok(listEl.innerHTML.includes('kokoro:ff_siwis'));
assert.ok(!listEl.innerHTML.includes('kokoro:ef_dora'));
language('en');
assert.ok(listEl.innerHTML.includes('kokoro:af_bella'));
assert.ok(!listEl.innerHTML.includes('kokoro:ff_siwis'));
language('de');
assert.ok(!listEl.innerHTML.includes('kokoro:'));
context.activeBook = null;
// Arabic script detection and Arabic Piper voice description/preview.
const arabicVoice = 'piper:ar_JO-kareem-medium';
const arabicOption = { tagName: 'OPTION', value: arabicVoice, textContent: 'Piper · Kareem (Arabic)' };
options.push(arabicOption);
selectEl.children[0].children.push(arabicOption);
const arabicPlay = Object.assign(makeEl('button'), { dataset: { voicePlay: arabicVoice, voiceName: 'Kareem' } });
playButtons.set(arabicVoice, arabicPlay);
context.activeBook = { id: 'ar-book', text: 'كان الطفل يقرأ كتاباً بجانب النهر في صباح هادئ.' };
context.echoVoicePicker.open();
assert.ok(langBarEl.innerHTML.includes('Book: Arabic'), 'Detects Arabic books');
assert.ok(listEl.innerHTML.includes(arabicVoice), 'Shows Arabic Piper voice');
assert.ok(listEl.innerHTML.includes('Clear · Natural · Modern Standard Arabic'), 'Arabic voice shows traits');
assert.ok(listEl.innerHTML.includes('Arabic fiction, articles &amp; everyday reading'), 'Arabic voice shows uses');
assert.ok(filtersEl.innerHTML.includes('Piper AI'), 'Piper voices get their own filter');
clickClosest({ '[data-voice-play]': arabicPlay });
assert.equal(createdAudios.at(-1).src, 'voice-samples/piper-ar_JO-kareem-medium.wav?v=1', 'Arabic preview uses bundled sample');
createdAudios.at(-1).emit('playing');
assert.ok(arabicPlay.classList.contains('is-playing'));
// Arabic comparison sentence preview uses its bundled common clip too.
clickClosest({ '[data-voice-mode]': modeButtons[1] });
clickClosest({ '[data-voice-play]': arabicPlay });
assert.equal(createdAudios.at(-1).src, 'voice-samples/piper-ar_JO-kareem-medium-common.wav?v=1', 'Arabic common preview uses bundled sample');
createdAudios.at(-1).emit('playing');
assert.ok(arabicPlay.classList.contains('is-playing'));
createdAudios.at(-1).emit('ended');
assert.equal(statusEl.textContent, '', 'Preview ended cleanly');
context.activeBook = null;
// New Piper voices: detection, descriptions and intro/common preview playback.
const extraPiper = [
  {
    id: 'piper:pt_PT-tugao-medium',
    option: 'Piper · Tugão (Portuguese (Portugal))',
    name: 'Tugão',
    book: 'Olá, este é um livro em português de Portugal com uma história antiga.',
    bookLabel: 'Book: Portuguese',
    traits: 'Clear · Warm · European Portuguese',
    uses: 'Portuguese fiction, articles &amp; everyday reading',
    intro: 'voice-samples/piper-pt_PT-tugao-medium.wav?v=1',
    common: 'voice-samples/piper-pt_PT-tugao-medium-common.wav?v=1'
  },
  {
    id: 'piper:ko_KR-kss-medium',
    option: 'Piper · Kss (Korean)',
    name: 'Kss',
    book: '안녕하세요. 오늘은 좋은 책을 함께 읽어요.',
    bookLabel: 'Book: Korean',
    traits: 'Clear · Steady · Natural Korean',
    uses: 'Korean fiction, articles &amp; everyday reading',
    intro: 'voice-samples/piper-ko_KR-kss-medium.wav?v=1',
    common: 'voice-samples/piper-ko_KR-kss-medium-common.wav?v=1'
  },
  {
    id: 'piper:zh_CN-huayan-medium',
    option: 'Piper · Huayan (Chinese (Mandarin))',
    name: 'Huayan',
    book: '你好，欢迎来到阅读的世界。这是一本好书。',
    bookLabel: 'Book: Chinese',
    traits: 'Clear · Gentle · Mandarin Chinese',
    uses: 'Chinese fiction, articles &amp; everyday reading',
    intro: 'voice-samples/piper-zh_CN-huayan-medium.wav?v=1',
    common: 'voice-samples/piper-zh_CN-huayan-medium-common.wav?v=1'
  },
  {
    id: 'piper:af_ZA-google-medium',
    option: 'Piper · Anel (Afrikaans)',
    name: 'Anel',
    book: "Goeiemôre. Dit is 'n mooi dag en die boek is baie interessant.",
    bookLabel: 'Book: Afrikaans',
    traits: 'Clear · Natural · Afrikaans',
    uses: 'Afrikaans fiction, articles &amp; everyday reading',
    intro: 'voice-samples/piper-af_ZA-google-medium.wav?v=1',
    common: 'voice-samples/piper-af_ZA-google-medium-common.wav?v=1'
  },
  {
    id: 'piper:ja_JP-kokoro-medium',
    option: 'Piper · Sora (Japanese)',
    name: 'Sora',
    book: 'こんにちは。今日は良い天気です。これは日本語の本です。',
    bookLabel: 'Book: Japanese',
    traits: 'Clear · Gentle · Natural Japanese',
    uses: 'Japanese fiction, articles &amp; everyday reading',
    intro: 'voice-samples/piper-ja_JP-kokoro-medium.wav?v=1',
    common: 'voice-samples/piper-ja_JP-kokoro-medium-common.wav?v=1'
  },
  {
    id: 'piper:en_US-lessac-medium',
    option: 'Piper · Lessac (English (US))',
    name: 'Lessac',
    book: 'Hello. This is a clear English book for reading.',
    bookLabel: 'Book: English',
    traits: 'Clear · Natural · American English',
    uses: 'English fiction, articles &amp; everyday reading',
    intro: 'voice-samples/piper-en_US-lessac-medium.wav?v=1',
    common: 'voice-samples/piper-en_US-lessac-medium-common.wav?v=1'
  },
  {
    id: 'piper:en_US-amy-medium',
    option: 'Piper · Amy (English (US))',
    name: 'Amy',
    book: 'Hello. This is a warm English book for reading.',
    bookLabel: 'Book: English',
    traits: 'Clear · Warm · American English',
    uses: 'English fiction, articles &amp; everyday reading',
    intro: 'voice-samples/piper-en_US-amy-medium.wav?v=1',
    common: 'voice-samples/piper-en_US-amy-medium-common.wav?v=1'
  },
  {
    id: 'piper:en_GB-alba-medium',
    option: 'Piper · Alba (English (UK))',
    name: 'Alba',
    book: 'Hello. This is a bright British English book for reading.',
    bookLabel: 'Book: English',
    traits: 'Clear · Bright · British English',
    uses: 'English fiction, articles &amp; everyday reading',
    intro: 'voice-samples/piper-en_GB-alba-medium.wav?v=1',
    common: 'voice-samples/piper-en_GB-alba-medium-common.wav?v=1'
  },
  {
    id: 'piper:en_US-ryan-medium',
    option: 'Piper · Ryan (English (US))',
    name: 'Ryan',
    book: 'Hello. This is a deep American English book for reading.',
    bookLabel: 'Book: English',
    traits: 'Deep · Steady · American English',
    uses: 'English fiction, articles &amp; everyday reading',
    intro: 'voice-samples/piper-en_US-ryan-medium.wav?v=1',
    common: 'voice-samples/piper-en_US-ryan-medium-common.wav?v=1'
  },
  {
    id: 'piper:en_US-joe-medium',
    option: 'Piper · Joe (English (US))',
    name: 'Joe',
    book: 'Hello. This is a warm American English book for reading.',
    bookLabel: 'Book: English',
    traits: 'Warm · Friendly · American English',
    uses: 'English fiction, articles &amp; everyday reading',
    intro: 'voice-samples/piper-en_US-joe-medium.wav?v=1',
    common: 'voice-samples/piper-en_US-joe-medium-common.wav?v=1'
  },
  {
    id: 'piper:en_US-arctic-medium',
    option: 'Piper · Arctic (English (US))',
    name: 'Arctic',
    book: 'Hello. This is a crisp American English book for reading.',
    bookLabel: 'Book: English',
    traits: 'Clear · Crisp · American English',
    uses: 'English fiction, articles &amp; everyday reading',
    intro: 'voice-samples/piper-en_US-arctic-medium.wav?v=1',
    common: 'voice-samples/piper-en_US-arctic-medium-common.wav?v=1'
  },
  {
    id: 'piper:en_GB-cori-medium',
    option: 'Piper · Cori (English (UK))',
    name: 'Cori',
    book: 'Hello. This is a bright British English book for reading.',
    bookLabel: 'Book: English',
    traits: 'Bright · Clear · British English',
    uses: 'English fiction, articles &amp; everyday reading',
    intro: 'voice-samples/piper-en_GB-cori-medium.wav?v=1',
    common: 'voice-samples/piper-en_GB-cori-medium-common.wav?v=1'
  },
  {
    id: 'piper:en_GB-alan-medium',
    option: 'Piper · Alan (English (UK))',
    name: 'Alan',
    book: 'Hello. This is a calm British English book for reading.',
    bookLabel: 'Book: English',
    traits: 'Calm · Steady · British English',
    uses: 'English fiction, articles &amp; everyday reading',
    intro: 'voice-samples/piper-en_GB-alan-medium.wav?v=1',
    common: 'voice-samples/piper-en_GB-alan-medium-common.wav?v=1'
  },
  {
    id: 'piper:en_US-ljspeech-medium',
    option: 'Piper · Ljspeech (English (US))',
    name: 'Ljspeech',
    book: 'Hello. This is a classic American English book for reading.',
    bookLabel: 'Book: English',
    traits: 'Clear · Classic · American English',
    uses: 'English fiction, articles &amp; everyday reading',
    intro: 'voice-samples/piper-en_US-ljspeech-medium.wav?v=1',
    common: 'voice-samples/piper-en_US-ljspeech-medium-common.wav?v=1'
  }
];
for (const v of extraPiper) {
  const opt = { tagName: 'OPTION', value: v.id, textContent: v.option };
  options.push(opt);
  selectEl.children[0].children.push(opt);
  const btn = Object.assign(makeEl('button'), { dataset: { voicePlay: v.id, voiceName: v.name } });
  playButtons.set(v.id, btn);
  context.activeBook = { id: 'book-' + v.id, text: v.book };
  context.echoVoicePicker.open();
  assert.ok(langBarEl.innerHTML.includes(v.bookLabel), 'Detects book language for ' + v.id);
  assert.ok(listEl.innerHTML.includes(v.id), 'Shows ' + v.id);
  assert.ok(listEl.innerHTML.includes(v.traits), 'Shows traits for ' + v.id);
  assert.ok(listEl.innerHTML.includes(v.uses), 'Shows uses for ' + v.id);
  clickClosest({ '[data-voice-play]': btn });
  assert.equal(createdAudios.at(-1).src, v.intro, 'Intro preview uses bundled sample for ' + v.id);
  createdAudios.at(-1).emit('playing');
  assert.ok(btn.classList.contains('is-playing'));
  clickClosest({ '[data-voice-mode]': modeButtons[1] });
  clickClosest({ '[data-voice-play]': btn });
  assert.equal(createdAudios.at(-1).src, v.common, 'Common preview uses bundled sample for ' + v.id);
  createdAudios.at(-1).emit('playing');
  assert.ok(btn.classList.contains('is-playing'));
  assert.ok(fs.existsSync('web-app/' + v.intro.split('?')[0]), 'Intro sample file exists for ' + v.id);
  assert.ok(fs.existsSync('web-app/' + v.common.split('?')[0]), 'Common sample file exists for ' + v.id);
  const wav = fs.readFileSync('web-app/' + v.common.split('?')[0]);
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.readUInt16LE(22), 1, 'Mono preview sample for ' + v.id);
  assert.equal(wav.readUInt32LE(24), 24000, '24 kHz preview sample for ' + v.id);
  context.activeBook = null;
}
for (const foreignId of Object.keys(context.echoLanguageEngine().voices)) {
  assert.ok(fs.statSync('web-app/voice-samples/kokoro-' + foreignId + '.wav').size > 20000, 'Foreign intro sample exists: ' + foreignId);
  assert.ok(fs.statSync('web-app/voice-samples/kokoro-' + foreignId + '-common.wav').size > 20000, 'Foreign common sample exists: ' + foreignId);
}
assert.ok(fs.statSync('web-app/voice-samples/piper-ar_JO-kareem-medium.wav').size > 20000, 'Arabic intro sample exists');
assert.ok(fs.statSync('web-app/voice-samples/piper-ar_JO-kareem-medium-common.wav').size > 20000, 'Arabic common sample exists');
console.log('Multilingual detection, new Piper voices (including Afrikaans and Japanese) and preview playback tests passed.');

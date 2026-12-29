import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const appSource = fs.readFileSync(new URL('../web-app/app.js', import.meta.url), 'utf8');
const parsed = ts.createSourceFile('app.js', appSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const functionNames = new Set(['deviceSpeechSynthesis', 'speechChunks', 'playbackText', 'estimateDuration', 'canUseGoogleVoice', 'publishNarrationPosition', 'beginNarrationChunk', 'speakVoiceAt', 'playFromPosition', 'playFromCharacter', 'closeReader', 'pausePlayback', 'toggleSpeech', 'stopPlayback', 'currentPlayerPosition', 'runPlaybackTimer']);
const functions = parsed.statements.filter(node => ts.isFunctionDeclaration(node) && functionNames.has(node.name?.text)).map(node => node.getText(parsed));
assert.equal(functions.length, functionNames.size, 'All tested functions come directly from app.js');
const backdropHandler = parsed.statements.find(node => node.getText(parsed).startsWith("document.querySelector('#reader-dialog').addEventListener('click'"));
assert.ok(backdropHandler, 'Reader backdrop handler is present');

const recorded = { utterances: [], events: [], cancels: 0, resumes: 0, saves: 0, renders: 0, stopped: 0, dialogCloses: 0, intervals: [], notifications: [] };
let speechPaused = true;
const dialog = { id: 'reader-dialog', open: true, close() { this.open = false; recorded.dialogCloses++; }, addEventListener(type, handler) { this[type] = handler; } };
const text = '  \r\nComeço 🎧, uma história.\r\n\r\nAqui coração começa. ' + 'Olá! São páginas com emoção e leitura. '.repeat(50) + 'Fim.  \r\n';
const canonical = text.replace(/\r\n?/g, '\n').trim();
const context = {
  console, Date, Number, Math, String, Array, AbortController, setTimeout, clearTimeout,
  state: { books: [{ id: 'sample', title: 'Sample', author: 'Reader', text }], player: null, speed: 1, sessions: 0 },
  currentUser: { id: 'test-user', echo_plus: true },
  playbackGeneration: 0, voiceQueue: [], voiceStarts: [], voiceIndex: 0, voiceTotalChars: 1,
  voicePicked: null, voiceErrors: 0, voiceLastEvent: 0, nativeVoiceToken: '', playbackActive: false, playbackPaused: false,
  playbackStartedAt: 0, playbackBase: 0, playbackOffset: 0, narrationTiming: null, readerRouted: true,
  location: { hash: '#read/sample' },
  document: { querySelector: selector => selector === '#reader-dialog' ? dialog : null },
  CustomEvent: class { constructor(type, options) { this.type = type; this.detail = options.detail; } },
  dispatchEvent: event => recorded.events.push(event),
  speechSynthesis: {
    get paused() { return speechPaused; },
    cancel() { recorded.cancels++; }, pause() { speechPaused = true; }, resume() { recorded.resumes++; speechPaused = false; },
    speak(utterance) { recorded.utterances.push(utterance); }
  },
  SpeechSynthesisUtterance: class { constructor(value) { this.text = value; } },
  nativeVoice: () => false, nativeBookAvailable: () => false, nativeBookCurrent: () => false,
  nativeVoiceStop: () => { recorded.stopped++; },
  stopPlaybackTimer: () => {}, stopVoiceWatchdog: () => {}, startVoiceWatchdog: () => {},
  voiceFor: () => ({ name: 'Test voice', lang: 'pt-PT' }),
  notify: text => recorded.notifications.push(text),
  save: () => recorded.saves++, renderPlayer: () => recorded.renders++, render: () => recorded.renders++,
  updatePlayerTimeline: () => {}, finishPlayback: () => { context.playbackActive = false; },
  setInterval: callback => { recorded.intervals.push(callback); return recorded.intervals.length; }, clearInterval: () => {},
};
context.window = context;
vm.createContext(context);
vm.runInContext(functions.join('\n') + '\n' + backdropHandler.getText(parsed), context);
assert.equal(context.playbackText(context.state.books[0]), canonical, 'Narration uses the same canonical text as the reading pages');
for (const input of [canonical, '😀'.repeat(400), '!!!\n…\n' + 'á\u0301'.repeat(180), 'Leading   spaces\n\n' + 'A word. '.repeat(70)]) {
  const chunks = context.speechChunks(input);
  assert.equal(chunks.join(''), input, 'Speech chunks preserve every source character and separator');
  for (let i = 0; i < chunks.length - 1; i++) {
    const last = chunks[i].charCodeAt(chunks[i].length - 1), next = chunks[i + 1].charCodeAt(0);
    assert.ok(!(last >= 0xD800 && last <= 0xDBFF && next >= 0xDC00 && next <= 0xDFFF), 'Speech chunks never split an emoji surrogate pair');
  }
}

const phrase = 'Dr. Clarke carried the last letter through the quiet streets of Cape Town. ';
const passage = phrase+'“Is that you?” she asked.\n\nThe train arrived at 3.15 p.m. sharp.';
const narrated = context.speechChunks(passage,true);
assert.equal(narrated[0],phrase+'“Is that you?” ','Preserve complete sentences instead of splitting at character 64');
assert.ok(narrated.some(s=>s.endsWith('\n\n')),'Pause at the paragraph');
assert.equal(narrated.join(''),passage);
const clause = 'When the last train finally reached the empty platform, ';
assert.equal(context.speechChunks(clause+'she saw the old clock that her father had repaired last spring.',true)[0],clause+'she saw the old clock that her father had repaired last spring.');
for(const text of ['Hello. '.repeat(300), 'A'.repeat(87)+'🌍'+'Z'.repeat(200), 'Mr. James\n\nShort\n\nline.\n\n','a'.repeat(10000), '1.25 minutes. '.repeat(25)]) {
  const pieces=context.speechChunks(text,true);
  assert.equal(pieces.join(''),text);
  assert.ok(pieces.every(c=>c.trim().length<=320 && !/[\uD800-\uDBFF]$/.test(c)));
}

const kokoroText = 'Kokoro narration should prepare shorter passages. '.repeat(12);
const kokoroChunks = context.speechChunks(kokoroText, true);
assert.equal(kokoroChunks.join(''), kokoroText, 'Kokoro chunks preserve all passage text');
assert.ok(kokoroChunks.every(chunk => chunk.length <= 320), 'Kokoro uses complete, bounded sentence passages instead of fixed 64-character splits');
const selected = canonical.indexOf('coração');
context.playFromCharacter('sample', selected);
assert.ok(recorded.utterances[0].text.startsWith('coração'), 'The selected word is spoken first, rather than skipped');
assert.equal(recorded.resumes, 1, 'A paused device speech engine resumes when narration starts');
assert.equal(context.voiceStarts[0], selected);
assert.equal(context.state.playerCharacter, selected);
const firstUtterance = recorded.utterances[0];
firstUtterance.onstart();
firstUtterance.onboundary({ charIndex: 4 });
assert.equal(recorded.events.at(-1).detail.offset, selected + 4, 'Device word boundaries report full-book offsets');
context.playbackPaused = true;
const pausedEvents = recorded.events.length;
firstUtterance.onboundary({ charIndex: 9 });
assert.equal(recorded.events.length, pausedEvents, 'Paused device boundary events are ignored');
context.playbackPaused = false;
context.playFromCharacter('sample', 0);
const newEvents = recorded.events.length;
firstUtterance.onboundary({ charIndex: 12 });
assert.equal(recorded.events.length, newEvents, 'Events from an earlier playback generation are ignored');
assert.ok(recorded.utterances.at(-1).text.startsWith('Começo 🎧'), 'Offset zero preserves the accented first word and emoji');
const beforeDone = recorded.cancels;
context.closeReader();
assert.equal(dialog.open, false);
assert.equal(context.location.hash, 'books');
assert.equal(context.playbackActive, true);
assert.equal(recorded.cancels, beforeDone, 'Done keeps narration running');
dialog.open = true;
context.location.hash = '#read/sample';
dialog.click({ target: dialog });
assert.equal(dialog.open, false);
assert.equal(recorded.cancels, beforeDone, 'Clicking outside the reader keeps narration running');
context.stopPlayback();
assert.equal(recorded.cancels, beforeDone + 1, 'Explicit Stop cancels narration');
assert.equal(context.state.player, null);
assert.equal(context.state.playerCharacter, null);

// Load the real cloud transport without unrelated assistant/admin UI initialization.
const aiSource = fs.readFileSync(new URL('../web-app/ai.js', import.meta.url), 'utf8');
const cloudEnd = aiSource.indexOf('  // Add the natural voices');
assert.ok(cloudEnd > 0);
const audios = [], requests = [];
context.Audio = class {
  constructor(src) { this.src = src; this.currentTime = 0; this.duration = 8; this.paused = true; audios.push(this); }
  play() { this.paused = false; this.onplaying?.(); return Promise.resolve(); }
  pause() { this.paused = true; }
};
context.fetch = (url, options) => { requests.push({ url, payload: JSON.parse(options.body) }); return Promise.resolve({ ok: true, json: () => Promise.resolve({ audio: 'MOCK_ONLY' }) }); };
vm.runInContext(aiSource.slice(0, cloudEnd) + '\n})();', context);
context.state.voice = 'cloud:en-US-Chirp3-HD-Charon';
context.playFromCharacter('sample', selected);
await new Promise(resolve => setImmediate(resolve));
assert.equal(audios.length, 1, 'Cloud tests use only the mocked audio transport');
assert.ok(requests[0].payload.text.startsWith('coração'), 'Cloud requests start at the exact selected word');
const audio = audios[0];
audio.currentTime = 4;
audio.ontimeupdate();
assert.equal(recorded.events.at(-1).detail.offset, selected + Math.floor(requests[0].payload.text.length / 2), 'Cloud audio maps elapsed chunk time into the full-book text');
const cloudHandler = audio.ontimeupdate;
context.playbackPaused = true;
const pausedCloudEvents = recorded.events.length;
audio.currentTime = 6;
cloudHandler();
assert.equal(recorded.events.length, pausedCloudEvents, 'Paused cloud timing events are ignored');
context.playbackPaused = false;
context.playbackGeneration++;
cloudHandler();
assert.equal(recorded.events.length, pausedCloudEvents, 'Stale cloud timing events are ignored');
context.stopPlayback();
assert.equal(audio.paused, true, 'Explicit Stop also stops cloud audio');
assert.equal(audio.src, '');
// A native Android wrapper can play cloud audio without exposing speechSynthesis.
context.playFromCharacter('sample', selected);
await new Promise(resolve => setImmediate(resolve));
const nativeAudio = audios.at(-1);
nativeAudio.currentTime = 4;
nativeAudio.ontimeupdate();
const retainedCharacter = context.state.playerCharacter;
const retainedRequests = requests.length;
delete context.speechSynthesis;
context.nativeVoice = () => true;
context.pausePlayback();
assert.equal(nativeAudio.paused, true, 'Cloud audio pauses even when the native wrapper has no speechSynthesis');
assert.equal(context.playbackPaused, true);
context.toggleSpeech('sample');
assert.equal(nativeAudio.paused, false, 'The native wrapper resumes its existing cloud audio');
assert.equal(context.playbackPaused, false);
nativeAudio.onplaying();
assert.equal(context.state.playerCharacter, retainedCharacter, 'A resumed cloud onplaying event does not rewind to the chunk start');
assert.equal(requests.length, retainedRequests, 'Resuming a buffered cloud chunk does not generate narration again');
context.stopPlayback();
assert.equal(nativeAudio.paused, true, 'Cloud audio stops without speechSynthesis');
assert.equal(nativeAudio.src, '');
assert.equal(context.state.player, null);
console.log('Narration tests passed: canonical text and chunk fidelity; selected-word device/cloud playback; exact device and estimated cloud offsets; paused/stale-event guards; Done/backdrop continuity; explicit Stop; native cloud pause/resume/stop without speechSynthesis. No network calls were made.');

import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

// Exercise the actual WebView interop without an Android device or provider calls.
const source = fs.readFileSync(new URL('../web-app/app.js', import.meta.url), 'utf8');
const parsed = ts.createSourceFile('app.js', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const names = new Set(['nativeVoice', 'deviceSpeechSynthesis', 'nativeVoiceStop', 'loadVoices', 'nativeCallbackCurrent', 'voiceScore', 'availableVoices', 'voiceFor', 'voiceOptions', 'startVoiceWatchdog', 'stopVoiceWatchdog', 'speakVoiceAt', 'toggleSpeech']);
const functions = parsed.statements.filter(node => ts.isFunctionDeclaration(node) && names.has(node.name?.text));
assert.equal(functions.length, names.size, 'All tested functions come from app.js');
const callbacks = ['echoTtsRange', 'echoTtsDone', 'echoTtsError', 'echoNativeVoicesReady'].map(name => {
  const statement = parsed.statements.find(node => node.getText(parsed).startsWith(`window.${name}=`));
  assert.ok(statement, `${name} callback comes from app.js`);
  return statement;
});

const nativeVoices = [
  { voiceURI: 'android:portuguese', name: 'Portuguese device', lang: 'pt-PT', localService: true, default: false },
  { voiceURI: 'android:english', name: 'English device', lang: 'en-ZA', localService: true, default: true },
  { voiceURI: 'cloud:untrusted', name: 'Not a native voice' },
  null,
];
const browserVoice = { voiceURI: 'browser:english', name: 'Browser voice', lang: 'en-GB', localService: true };
const records = { calls: [], positions: [], intervals: [], renders: 0, stalled: 0, finished: 0, restarts: [], notifications: [] };
const selectors = [{ innerHTML: '' }, { innerHTML: '' }];
let now = 100000;
const synth = {
  paused: true, pending: true, speaking: true,
  getVoices: () => [browserVoice],
  speak: value => records.calls.push(['browserSpeak', value]),
  resume: () => records.calls.push(['browserResume']),
};
const bridge = {
  ttsAvailable: () => true,
  ttsVoicesJSON: () => JSON.stringify(nativeVoices),
  ttsSetVoice: uri => records.calls.push(['setVoice', uri]),
  ttsSpeak: (text, rate, token) => records.calls.push(['nativeSpeak', text, rate, token]),
  ttsStop: () => records.calls.push(['nativeStop']),
};
const context = {
  console, Number, String, Math, Array, JSON, Date: { now: () => now },
  EchoApp: bridge, speechSynthesis: synth,
  state: { books: [{ id: 'book', title: 'Book' }], player: 'book', voice: 'android:portuguese', speed: 1.25, playerCharacter: 143, playerPosition: 4, sessions: 0 },
  voiceList: [], voiceQueue: ['A first sentence.', 'A second sentence.'], voiceStarts: [120, 138], voiceIndex: 0,
  playbackGeneration: 7, nativeVoiceToken: '', playbackActive: true, playbackPaused: false,
  voiceLastEvent: 0, voiceErrors: 0, voiceWatchdog: null, narrationTiming: null, voicePicked: null,
  document: { querySelectorAll: () => selectors },
  syncNativeBook: () => {}, nativeBookCurrent: () => false,
  SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } },
  esc: value => String(value),
  beginNarrationChunk: (index, source) => { context.narrationTiming = { index, source, boundaries: false }; },
  publishNarrationPosition: (offset, source) => records.positions.push([offset, source]),
  finishPlayback: () => records.finished++, voiceStalled: () => records.stalled++,
  renderPlayer: () => records.renders++,
  setInterval: callback => { records.intervals.push(callback); return records.intervals.length; }, clearInterval: () => {},
  runPlaybackTimer: () => { context.playbackActive = true; context.playbackPaused = false; },
  pausePlayback: () => { context.playbackActive = false; context.playbackPaused = true; },
  playFromCharacter: (id, offset) => records.restarts.push([id, offset]),
  playFromPosition: (id, offset) => records.restarts.push([id, offset]),
  trackActivity: () => {}, notify: message => records.notifications.push(message),
};
context.window = context;
vm.createContext(context);
vm.runInContext([...functions, ...callbacks].map(node => node.getText(parsed)).join('\n'), context);

assert.equal(context.deviceSpeechSynthesis(), null, 'An available Android bridge takes priority over a present WebView speech API');
assert.equal(context.speechSynthesis, synth, 'The browser speech API is preserved for the cloud transport');
assert.deepEqual(Array.from(context.loadVoices(), voice => voice.voiceURI), ['android:portuguese', 'android:english']);
context.voicePicked = context.voiceFor();
assert.equal(context.voicePicked.voiceURI, 'android:portuguese', 'The selected native voice is retained');
context.speakVoiceAt(0);
assert.deepEqual(records.calls, [
  ['setVoice', 'android:portuguese'],
  ['nativeSpeak', 'A first sentence.', '1.25', '7:0'],
], 'Native playback sends the selected voice, exact text, rate and generation token');

context.echoTtsRange('7:0', 2, 7);
assert.deepEqual(records.positions.at(-1), [122, 'boundary'], 'Native word ranges become full-book character positions');
assert.equal(context.narrationTiming.boundaries, true, 'Exact ranges replace estimated page tracking');
const rangeCount = records.positions.length;
for (const args of [['6:0', 3, 5], ['7:0', -1, 2], ['7:0', 999, 1000], ['7:0', 3, 2], ['7:0', NaN, 5]]) context.echoTtsRange(...args);
context.playbackPaused = true;
context.echoTtsRange('7:0', 4, 8);
context.echoTtsDone('7:0');
assert.equal(records.calls.length, 2, 'A paused native completion cannot advance to the next chunk');
context.playbackPaused = false;
context.playbackGeneration++;
context.echoTtsRange('7:0', 4, 8);
context.echoTtsDone('7:0');
assert.equal(records.positions.length, rangeCount, 'Invalid, paused and stale generation ranges are ignored');
assert.equal(records.calls.length, 2, 'A stale native completion cannot replace current playback');
context.playbackGeneration = 7;
context.echoTtsDone('7:0');
assert.equal(context.voiceIndex, 1, 'A current completion advances exactly one chunk');
assert.deepEqual(records.calls.at(-1), ['nativeSpeak', 'A second sentence.', '1.25', '7:1']);
context.echoTtsDone('7:0');
assert.equal(context.voiceIndex, 1, 'A repeated completion from the previous chunk is ignored');
context.echoTtsRange('7:1', 2, 6);
assert.deepEqual(records.positions.at(-1), [140, 'boundary']);
context.echoTtsDone('7:1');
assert.equal(records.finished, 1, 'Completion of the final chunk finishes playback');

context.echoNativeVoicesReady();
assert.ok(selectors.every(select => select.innerHTML.includes('android:portuguese')), 'Engine readiness refreshes both voice controls');
assert.equal(records.renders, 1, 'Engine readiness refreshes the player');
context.document.querySelectorAll = () => [];
context.echoNativeVoicesReady();
assert.equal(records.renders, 2, 'Engine readiness is safe when voice controls are not mounted');

context.playbackActive = false;
context.playbackPaused = true;
context.toggleSpeech('book');
assert.deepEqual(records.restarts.at(-1), ['book', 143], 'Native resume restarts from the saved word instead of a broken WebView resume');
assert.ok(!records.calls.some(call => call[0] === 'browserResume'));
context.playbackActive = true;
context.playbackPaused = false;
context.voiceLastEvent = 0;
context.startVoiceWatchdog();
records.intervals.at(-1)();
assert.equal(records.finished, 2, 'A stale WebView speaking flag cannot suppress the native watchdog');

bridge.ttsVoicesJSON = () => '{malformed';
assert.equal(context.loadVoices().length, 0, 'Malformed bridge voice data safely leaves the device default');
delete bridge.ttsVoicesJSON;
bridge.ttsVoices = () => JSON.stringify(nativeVoices);
assert.equal(context.loadVoices().length, 2, 'The original native voice-list method remains compatible');
bridge.ttsAvailable = () => false;
assert.equal(context.deviceSpeechSynthesis(), synth, 'A browser uses its speech API when native TTS is unavailable');
assert.equal(context.loadVoices()[0], browserVoice);
context.state.voice = 'browser:english';
context.voicePicked = context.voiceFor();
context.speakVoiceAt(0);
const browserCall = records.calls.at(-2);
assert.equal(records.calls.at(-1)[0], 'browserResume', 'A paused browser engine resumes after speech is queued');
assert.equal(browserCall[0], 'browserSpeak');
assert.equal(browserCall[1].voice, browserVoice, 'Desktop voice selection continues using the browser voice object');
context.nativeVoiceStop();
assert.equal(context.nativeVoiceToken, '', 'Stopping invalidates all pending native callback tokens');

console.log('Native speech tests passed: bridge preference; native voice selection; exact word ranges; paused/stale callbacks; engine readiness; native resume/watchdog; browser fallback. No network calls were made.');

import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source = fs.readFileSync(new URL('../web-app/app.js', import.meta.url), 'utf8');
const parsed = ts.createSourceFile('app.js', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const names = new Set(['nativeBookAvailable', 'nativeBookCurrent', 'nativeVoice', 'deviceSpeechSynthesis', 'nativeVoiceStop', 'syncNativeBook', 'playbackText', 'estimateDuration', 'speechChunks', 'publishNarrationPosition', 'playFromPosition', 'playFromCharacter', 'currentPlayerPosition', 'pausePlayback', 'toggleSpeech', 'seekPlayback', 'shiftPlayback']);
const functions = parsed.statements.filter(node => ts.isFunctionDeclaration(node) && names.has(node.name?.text));
assert.equal(functions.length, names.size);
const callback = parsed.statements.find(node => node.getText(parsed).startsWith('window.echoNativeBookState='));
assert.ok(callback);

const records = { requests: [], events: [], notices: [], legacy: 0, watchdogs: 0, renders: 0, saved: 0, soundsStopped: [] };
let snapshot = null;
const book = { id: 'sample', title: 'Phone book', author: 'EchoReader', text: 'One two three four. '.repeat(180), cover: 'data:image/png;base64,AA==' };
const state = { books: [book], player: null, playerDuration: 0, playerPosition: 0, playerCharacter: null, voice: 'android:local', speed: 1, sessions: 0 };
const bridge = {
  ttsAvailable: () => true, ttsSpeak: () => records.legacy++, ttsBookAvailable: () => true,
  ttsPlayBook: json => records.requests.push(['play', JSON.parse(json)]),
  ttsPauseBook: () => records.requests.push(['pause']),
  ttsResumeBook: () => records.requests.push(['resume']),
  ttsSeekBook: seconds => records.requests.push(['seek', seconds]),
  ttsStopBook: () => records.requests.push(['stop']),
  ttsBookSnapshot: () => JSON.stringify(snapshot),
};
const context = {
  console, Number, String, Math, Array, JSON, Date: { now: () => 100000 }, state, EchoApp: bridge,
  playbackGeneration: 0, nativeBookToken: '', nativeVoiceToken: '', narrationTiming: null,
  playbackActive: false, playbackPaused: false, playbackStartedAt: 0, playbackBase: 0,
  voiceQueue: [], voiceStarts: [], voiceIndex: 0, voiceTotalChars: 1, voiceErrors: 0,
  voicePicked: null, voiceLastEvent: 0,
  CustomEvent: class { constructor(type, options) { this.type = type; this.detail = options.detail; } },
  dispatchEvent: event => records.events.push(event),
  voiceFor: () => ({ name: 'Phone voice', voiceURI: 'android:local' }),
  stopPlaybackTimer: () => {}, stopVoiceWatchdog: () => {},
  speakVoiceAt: () => records.legacy++, startVoiceWatchdog: () => records.watchdogs++,
  runPlaybackTimer: () => { context.playbackActive = true; context.playbackPaused = false; },
  save: () => records.saved++, renderPlayer: () => records.renders++, updatePlayerTimeline: () => {},
  notify: message => records.notices.push(message), trackActivity: () => {},
  stopUiSound: name => records.soundsStopped.push(name),
  voiceStalled: () => { throw new Error('Unexpected native error'); },
};
context.window = context;
vm.createContext(context);
vm.runInContext(functions.map(node => node.getText(parsed)).join('\n') + '\n' + callback.getText(parsed), context);

context.playFromCharacter('sample', 8);
const first = records.requests.find(row => row[0] === 'play')[1];
assert.equal(first.text, context.playbackText(book), 'The service receives the full canonical book, not a single JS chunk');
assert.equal(first.offset, 8);
assert.equal(first.title, book.title);
assert.equal(first.voiceURI, 'android:local');
assert.equal(first.duration, context.estimateDuration(book.text));
assert.match(first.token, /^book:1:[a-z0-9]+:[a-z0-9]+$/);
assert.equal(first.cover, book.cover);
assert.equal(records.legacy, 0);
assert.equal(records.watchdogs, 0, 'The browser cannot time out a native book that keeps reading in the background');

const nativeState = (status, offset, reason = 'boundary', overrides = {}) => context.echoNativeBookState({ token: context.nativeBookToken, bookId: 'sample', state: status, offset, duration: first.duration, reason, listenedMs: 2500, sessionId: 'native-session', ...overrides });
nativeState('playing', 240);
assert.equal(state.playerCharacter, 240);
assert.ok(records.events.some(event => event.type === 'echo:native-book-state' && event.detail.listenedMs === 2500), 'Native listening totals are forwarded to the reading-time tracker');
const eventCount = records.events.length;
nativeState('playing', 900, 'boundary', { token: 'book:0' });
assert.equal(records.events.length, eventCount, 'Replaced service callbacks cannot move the current reader');

context.pausePlayback();
assert.equal(context.playbackPaused, true);
assert.equal(context.nativeBookToken, first.token, 'Pause preserves the service session');
assert.equal(records.requests.at(-1)[0], 'pause');
nativeState('paused', 250, 'pause');
context.toggleSpeech('sample');
assert.equal(records.requests.at(-1)[0], 'resume');
nativeState('playing', 250, 'resume');
assert.equal(context.playbackActive, true, 'System-media resume updates the app player');

const notices = records.notices.length;
context.seekPlayback(15);
assert.deepEqual(records.requests.at(-1), ['seek', 15]);
assert.equal(records.notices.length, notices, 'Seeking does not issue another sound-producing reading toast');
assert.equal(records.soundsStopped.at(-1), 'page');
nativeState('playing', 93, 'seek');
assert.equal(records.events.filter(event => event.type === 'echo:narration-position').at(-1).detail.source, 'seek', 'System-media seeks silently reposition pages');

context.nativeBookToken = '';
context.playbackGeneration = 0;
snapshot = { token: 'book:19', bookId: 'sample', state: 'paused', offset: 410, duration: first.duration, reason: 'snapshot' };
context.syncNativeBook();
assert.equal(context.nativeBookToken, 'book:19');
assert.equal(context.playbackGeneration, 19);
assert.equal(state.playerCharacter, 410, 'Returning to a recreated activity adopts the service position');
assert.equal(context.playbackPaused, true);

nativeState('ended', book.text.trim().length, 'ended');
assert.equal(context.playbackActive, false);
assert.equal(context.playbackPaused, false);
assert.equal(context.nativeBookToken, '');
assert.equal(state.playerPosition, state.playerDuration);
assert.equal(book.progress, 100);

context.playFromCharacter('sample', 0);
nativeState('stopped', 20, 'stop');
assert.equal(state.player, null, 'Stopping from system controls clears the in-app player');
assert.equal(context.nativeBookToken, '');
context.nativeVoiceStop();
assert.equal(records.requests.at(-1)[0], 'stop');

// A browser seek restarts its engine quietly and sends the same seek event.
bridge.ttsBookAvailable = () => false;
context.playFromCharacter('sample', 0);
const browserNotices = records.notices.length;
context.seekPlayback(10);
assert.equal(records.notices.length, browserNotices);
assert.ok(records.legacy > 0, 'Legacy/native-chunk playback remains available without the book service');

// WebView generations restart after Activity recreation. An old service stop must
// never match a newly started book that happens to have the same generation.
bridge.ttsBookAvailable = () => true;
context.playbackGeneration = 0;
context.nativeBookToken = '';
context.playFromCharacter('sample', 0);
const oldToken = context.nativeBookToken;
context.playbackGeneration = 0;
context.nativeBookToken = '';
context.playFromCharacter('sample', 30);
const replacementToken = context.nativeBookToken;
assert.notEqual(oldToken, replacementToken, 'Same-generation plays have distinct service ownership tokens');
nativeState('stopped', 10, 'stop', { token: oldToken });
assert.equal(context.nativeBookToken, replacementToken, 'A queued stop from the prior Activity cannot clear the replacement book');
assert.equal(state.player, 'sample');
assert.equal(context.playbackActive, true);
context.nativeBookToken = '';
snapshot = { token: replacementToken, bookId: 'sample', state: 'paused', offset: 40, duration: first.duration, reason: 'snapshot' };
context.syncNativeBook();
assert.equal(context.nativeBookToken, replacementToken, 'A unique service token can still be adopted after recreation');
assert.equal(context.playbackGeneration, 1);

console.log('Native book tests passed: full-book handoff; service pause/resume/seek/stop/end; snapshots; stale callbacks; native reading time; silent native and browser seeks. No provider calls.');

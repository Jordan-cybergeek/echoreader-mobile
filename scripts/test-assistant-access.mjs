import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../web-app/ai.js', import.meta.url), 'utf8');
const start = source.indexOf('  var assistant = { history:');
const end = source.indexOf('  // Admin: AI usage ledger', start);
assert.ok(start > 0 && end > start);
assert.match(source, /\.echo-ai-launch\[hidden\],\.echo-ai-panel\[hidden\]\{display:none!important\}/, 'Hidden assistant controls override their flex display rules');

let context;
let openModal = null;
class Element {
  constructor(tag) { this.tagName = tag; this.hidden = false; this.disabled = false; this.inert = false; this.value = ''; this.children = []; this.attributes = {}; this.listeners = {}; this.query = {}; this.isConnected = true; this._text = ''; }
  setAttribute(key, value) { this.attributes[key] = String(value); }
  getAttribute(key) { return this.attributes[key] ?? null; }
  addEventListener(type, handler) { (this.listeners[type] ||= []).push(handler); }
  appendChild(child) { this.children.push(child); return child; }
  replaceChildren(...children) { this.children = children; this._text = ''; }
  set textContent(value) { this._text = String(value); this.children = []; }
  get textContent() { return this._text + this.children.map(c => c.textContent).join(''); }
  set innerHTML(value) {
    this.html = value;
    if (this.className !== 'echo-ai-panel') return;
    const close = new Element('button'), log = new Element('div'), input = new Element('input'), send = new Element('button'), form = new Element('form');
    this.query = { '.echo-ai-close': close, '.echo-ai-log': log, input, 'button[type="submit"]': send, form };
  }
  querySelector(selector) { return this.query[selector] || null; }
  focus() { context.document.activeElement = this; }
  fire(type, event = {}) { for (const handler of this.listeners[type] || []) handler(event); }
}

const shell = new Element('div'), auth = new Element('main'), body = new Element('body');
shell.hidden = true; auth.hidden = false;
const observers = [], requests = [], globalEvents = {}, documentEvents = {};
context = {
  console, Promise, AbortController, currentUser: null, state: { books: [], player: null },
  document: {
    body, activeElement: null,
    createElement: tag => new Element(tag),
    querySelector: selector => selector === '.app-shell' ? shell : selector === '#auth-view' ? auth : selector === 'dialog[open]' ? openModal : null,
    addEventListener(type, handler) { (documentEvents[type] ||= []).push(handler); }
  },
  MutationObserver: class { constructor(callback) { observers.push(callback); } observe() {} },
  setTimeout: callback => { callback(); return 1; },
  addEventListener(type, handler) { (globalEvents[type] ||= []).push(handler); },
  fetch(url, options) { return new Promise((resolve, reject) => requests.push({ url, options, resolve, reject })); }
};
context.window = context;
vm.createContext(context);
vm.runInContext(source.slice(start, end) + '\nbuildAssistant();', context);
const ui = context.assistant;
function account(user) { context.currentUser = user; shell.hidden = !user; auth.hidden = !user ? false : true; context.syncEchoAssistantAccess(); }
function submit(message) { ui.input.value = message; return context.assistantSend(); }
function response(answer) { return { ok: true, json: async () => ({ answer }) }; }
function escape() { const event = { key: 'Escape', prevented: false, stopped: false, preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; } }; for (const listener of documentEvents.keydown || []) listener(event); return event; }

assert.equal(ui.launch.hidden, true, 'No sign-in page launcher flash');
assert.equal(ui.panel.hidden, true);
assert.equal(ui.launch.disabled, true);
submit('Unauthenticated question');
assert.equal(requests.length, 0, 'Signed-out requests are blocked before fetch');
account({ id: 1, echo_plus: false });
assert.equal(ui.launch.hidden, true, 'Free accounts have no assistant');
submit('Free question');
assert.equal(requests.length, 0);
account({ id: 1, echo_plus: true });
assert.equal(ui.launch.hidden, true, 'Ordinary Echo Plus does not imply Pro Plus');
submit('Echo Plus question');
assert.equal(requests.length, 0);

account({ id: 2, echo_pro_plus: true });
assert.equal(ui.launch.hidden, false, 'Authenticated Pro Plus account has a launcher');
ui.launch.fire('click');
assert.equal(ui.panel.hidden, false);
ui.panel.querySelector('.echo-ai-close').fire('click');
assert.equal(ui.panel.hidden, true, 'X closes the panel');
assert.equal(context.document.activeElement, ui.launch);
ui.launch.fire('click');
assert.equal(ui.panel.hidden, false, 'Panel reopens normally');
openModal = new Element('dialog');
assert.equal(escape().prevented, false, 'An open native reader or app dialog receives Escape before the covered assistant');
assert.equal(ui.panel.hidden, false, 'Covered assistant is left alone while the native dialog handles Escape');
openModal = null;
assert.equal(escape().prevented, true, 'Escape closes an open panel');
assert.equal(ui.panel.hidden, true);
assert.equal(escape().prevented, false, 'Closed assistant does not consume reader Escape');

ui.launch.fire('click');
let pending = submit('Tell me about my chapter');
assert.equal(requests.length, 1);
assert.equal(ui.send.disabled, true);
ui.panel.querySelector('.echo-ai-close').fire('click');
assert.equal(ui.panel.hidden, true, 'X closes even while an answer is loading');
requests[0].resolve(response('A helpful answer'));
await pending;
assert.equal(ui.history.length, 2);
assert.equal(ui.panel.hidden, true, 'A completed answer does not force the panel open');
ui.launch.fire('click');
assert.equal(ui.panel.hidden, false);

pending = submit('Private question for account two');
const oldRequest = requests.at(-1);
account({ id: 3, echo_pro_plus: true });
assert.equal(oldRequest.options.signal.aborted, true, 'Account changes abort pending requests');
assert.equal(ui.history.length, 0);
assert.equal(ui.input.value, '');
assert.equal(ui.panel.hidden, true);
assert.ok(!ui.log.textContent.includes('Private question'));
oldRequest.resolve(response('Private answer for the previous account'));
await pending;
assert.equal(ui.history.length, 0);
assert.ok(!ui.log.textContent.includes('Private answer'), 'Old responses never enter another account conversation');

ui.launch.fire('click');
pending = submit('Another private request');
const downgraded = requests.at(-1);
context.currentUser.echo_pro_plus = false;
context.syncEchoAssistantAccess();
assert.equal(downgraded.options.signal.aborted, true);
assert.equal(ui.launch.hidden, true);
assert.equal(ui.panel.hidden, true);
downgraded.resolve(response('Stale answer'));
await pending;
assert.equal(ui.history.length, 0);
const beforeDenied = requests.length;
submit('Denied after downgrade');
assert.equal(requests.length, beforeDenied);

account({ id: 4, echo_pro_plus: true });
ui.launch.fire('click');
pending = submit('Server checks my plan');
requests.at(-1).resolve({ ok: false, json: async () => ({ code: 'pro_plus_required', error: 'Pro Plus is required.' }) });
await pending;
assert.equal(context.currentUser.echo_pro_plus, false, 'Server plan denial overrides a stale client snapshot');
assert.equal(ui.launch.hidden, true);
assert.equal(ui.panel.hidden, true);

account({ id: 5, echo_pro_plus: true });
ui.launch.fire('click');
auth.hidden = false;
for (const observer of observers) observer();
assert.equal(ui.launch.hidden, true, 'A sign-in screen hides controls even with a leftover Pro Plus snapshot');
assert.equal(ui.panel.hidden, true);
assert.equal(ui.history.length, 0);
assert.equal(ui.panel.inert, true);
assert.equal(ui.launch.disabled, true);

console.log('Assistant access tests passed: signed-out/free/Plus gating; Pro Plus open/close/reopen; busy X and Escape; auth-screen hiding; account-change/downgrade cancellation; stale response isolation; server denial. No live requests.');

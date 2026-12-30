import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../web-app/reader-settings.js', import.meta.url), 'utf8');
const listeners = { document: {}, window: {} };
let document;
class Element {
  constructor(tag = 'div') {
    this.tagName = tag; this.children = []; this.dataset = {}; this.attributes = {}; this.handlers = {};
    this.hidden = false; this.open = false; this.isConnected = true;
  }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return this.attributes[name] ?? null; }
  hasAttribute(name) { return name.startsWith('data-') ? Object.hasOwn(this.dataset, name.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())) : Object.hasOwn(this.attributes, name); }
  closest(selector) {
    if (selector === 'section') return this.section || null;
    return selector.split(',').some(part => part.trim().startsWith('[data-') && this.hasAttribute(part.trim().slice(1, -1))) ? this : null;
  }
  matches(selector) { return selector.split(',').includes(this.tagName); }
  appendChild(element) { if (element.parent) element.parent.children = element.parent.children.filter(child => child !== element); this.children.push(element); element.parent = this; }
  before(element) { const at = this.parent.children.indexOf(this); this.parent.children.splice(at, 0, element); element.parent = this.parent; }
  addEventListener(type, handler) { this.handlers[type] = handler; }
  focus() { document.activeElement = this; }
  scrollIntoView(options) { this.scrollOptions = options; }
  showModal() { this.open = true; }
  close() { this.open = false; this.handlers.close?.({ target: this }); }
  set innerHTML(value) {
    this.markup = value;
    if (this.tagName === 'dialog') {
      this.controls = new Map();
      const close = new Element('button'); close.dataset.readerSettingsClose = '';
      this.controls.set('[data-reader-settings-close]', close);
      for (const match of value.matchAll(/data-reader-settings-jump="([^"]+)"/g)) {
        const button = new Element('button'); button.dataset.readerSettingsJump = match[1];
        this.controls.set(`[data-reader-settings-jump="${match[1]}"]`, button);
      }
    }
  }
  querySelector(selector) {
    if (this.controls) return this.controls.get(selector) || null;
    if (selector === 'h1') return this.children.flatMap(child => child.tagName === 'h1' ? [child] : child.children.filter(node => node.tagName === 'h1'))[0] || null;
    if (selector === '[data-reader-settings-open]') return this.children.flatMap(child => child.children).find(child => child.hasAttribute('data-reader-settings-open')) || null;
    return this.focusTarget || null;
  }
}
const page = new Element(), title = new Element('h1'), shell = new Element(), view = new Element(), profile = new Element('section');
page.appendChild(title); view.appendChild(page);
const targets = new Map();
for (const selector of ['.profile-actions button', '[data-voice-picker-open]', '[data-profile-storage-open]', '#speed-setting', '[data-reader-appearance]', '[data-sound-preferences]']) {
  const element = new Element(selector.includes('setting') ? 'select' : selector.includes('button') ? 'button' : 'section');
  element.section = new Element('section');
  if (element.tagName === 'section') element.focusTarget = new Element('button');
  targets.set('#view ' + selector, element);
}
let currentRoute = 'you';
document = {
  activeElement: null, body: new Element('body'),
  querySelector: selector => selector === '.app-shell' ? shell : selector === '#view .profile-hero' ? (currentRoute === 'you' ? profile : null) : selector === '#view .page' ? page : selector === '#view' ? view : targets.get(selector) || null,
  createElement: tag => new Element(tag),
  addEventListener: (type, handler) => { listeners.document[type] = handler; }
};
const opened = [];
const window = {
  addEventListener: (type, handler) => { listeners.window[type] = handler; },
  echoVoicePicker: { open: trigger => opened.push(['voice', trigger]) },
  echoAudiobook: { openStorage: (book, trigger) => opened.push(['storage', book, trigger]) }
};
const observed = [];
vm.runInNewContext(source, { window, document, route: () => currentRoute, queueMicrotask: fn => fn(), uiIcon: name => `<svg data-icon="${name}"></svg>`, matchMedia: () => ({ matches: true }), MutationObserver: class { observe(node, options) { observed.push([node, options]); } } });
const trigger = page.querySelector('[data-reader-settings-open]');
assert.ok(trigger, 'You has a settings button');
assert.equal(trigger.getAttribute('aria-label'), 'Open settings');
assert.equal(trigger.getAttribute('aria-haspopup'), 'dialog');
window.mountReaderSettings();
assert.equal(page.children[0].children.filter(child => child.hasAttribute('data-reader-settings-open')).length, 1, 'Repeated renders do not duplicate the trigger');
assert.equal(observed.length, 2, 'View changes and auth visibility changes remount the control');

function click(target) { listeners.document.click({ target }); }
click(trigger);
const sheet = document.body.children[0];
assert.ok(sheet.open);
assert.equal(trigger.getAttribute('aria-expanded'), 'true');
assert.equal(document.activeElement, sheet.querySelector('[data-reader-settings-close]'));
assert.equal(sheet.controls.size, 7);
const voice = sheet.querySelector('[data-reader-settings-jump="voice"]');
const storage = sheet.querySelector('[data-reader-settings-jump="storage"]');
assert.ok(!voice.hidden && !storage.hidden);
click(voice);
click(storage);
assert.deepEqual(opened, [['voice', voice], ['storage', null, storage]]);
assert.ok(sheet.open, 'Closing a child dialog returns to Settings');
click(sheet.querySelector('[data-reader-settings-jump="speed"]'));
assert.equal(sheet.open, false);
assert.equal(document.activeElement, targets.get('#view #speed-setting'), 'Speed shortcut focuses the existing control');
assert.equal(targets.get('#view #speed-setting').section.scrollOptions.block, 'center');
assert.equal(targets.get('#view #speed-setting').section.scrollOptions.behavior, 'auto', 'Reduced motion skips smooth scrolling');

click(trigger);
let canceled = false;
sheet.handlers.cancel({ preventDefault() { canceled = true; } });
assert.equal(canceled, true);
assert.equal(sheet.open, false);
assert.equal(document.activeElement, trigger, 'Escape/native Back restores the opener');
click(trigger);
sheet.handlers.click({ target: sheet });
assert.equal(sheet.open, false, 'Backdrop closes the sheet');
click(trigger);
click(sheet.querySelector('[data-reader-settings-close]'));
assert.equal(sheet.open, false, 'Close button works');

targets.delete('#view [data-sound-preferences]');
click(trigger);
assert.equal(sheet.querySelector('[data-reader-settings-jump="sounds"]').hidden, true, 'Unavailable destinations are hidden');
shell.hidden = true;
window.mountReaderSettings();
assert.equal(sheet.open, false, 'Returning to sign-in closes settings');
click(trigger);
assert.equal(sheet.open, false, 'Sign-in cannot open profile settings');
shell.hidden = false;
click(trigger);
currentRoute = 'home';
listeners.window.hashchange();
assert.equal(sheet.open, false, 'Leaving You closes the sheet');
currentRoute = 'you';
click(trigger);
trigger.isConnected = false;
window.mountReaderSettings();
assert.equal(sheet.open, false, 'Replacing the profile during a render closes stale settings');
console.log('Reader settings tests passed: single accessible trigger, existing-control shortcuts, focus/close behavior, reduced motion, missing settings, auth/route/render lifecycle.');

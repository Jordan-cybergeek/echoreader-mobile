import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const listeners = { document: {}, window: {} };
let document;
class Element {
  constructor(tag = 'div') {
    this.tagName = tag; this.children = []; this.dataset = {}; this.attributes = {}; this.handlers = {}; this.style = {};
    this.isConnected = true; this.open = false; this.classList = { contains: () => false, add: () => {} };
  }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return this.attributes[name] ?? null; }
  append(...elements) { for (const element of elements) { this.children.push(element); element.parent = this; } }
  remove() { this.isConnected = false; if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this); }
  contains(element) { return this === element || this.children.some(child => child.contains(element)); }
  closest(selector) {
    if (selector === '#reader-dialog') return null;
    if (selector === '[data-library-book-action]' && this.dataset.libraryBookAction) return this;
    if (selector === '[data-library-book-options]' && this.dataset.libraryBookOptions) return this;
    return null;
  }
  querySelector(selector) {
    if (this.controls) return this.controls.get(selector) || null;
    if (selector === '[role="menuitem"]') return this.children[0] || null;
    return null;
  }
  querySelectorAll(selector) { return selector === '[role="menuitem"]' ? this.children : []; }
  set innerHTML(value) {
    this.markup = value;
    if (this.tagName === 'dialog') {
      this.controls = new Map(['[data-cancel-book-delete]', '[data-confirm-book-delete]', '[data-deletion-title]'].map(selector => [selector, new Element('button')]));
    }
  }
  get textContent() { return (this.text || '') + this.children.map(child => child.textContent).join(''); }
  set textContent(value) { this.text = value; }
  getBoundingClientRect() { return { top: 70, right: 310, bottom: 110, height: this.children.length * 44 + 12 }; }
  focus() { document.activeElement = this; }
  addEventListener(type, handler) { this.handlers[type] = handler; }
  showModal() { this.open = true; }
  close() { this.open = false; this.handlers.close?.({ target: this }); }
}
const body = new Element('body'), view = new Element(), state = { books: [{ id: 'one', title: 'One book' }], favorites: [], savedBookIds: [], readerPositions: { one: 2 }, plans: [{ id: 'plan', bookId: 'one', done: 3 }] };
let mayEdit = true;
const calls = { saves: 0, renders: 0, notices: [], reads: 0, listens: 0, covers: 0 };
document = {
  body, activeElement: null,
  createElement: tag => new Element(tag),
  querySelector: selector => selector === '#view' ? view : null,
  querySelectorAll: () => [],
  addEventListener: (type, handler) => { listeners.document[type] = handler; }
};
const window = { innerWidth: 320, innerHeight: 480, addEventListener: (type, handler) => { listeners.window[type] = handler; } };
vm.runInNewContext(fs.readFileSync(new URL('../web-app/library-actions.js', import.meta.url), 'utf8'), {
  window, document, state, currentUser: null, playbackActive: false,
  canEditPersonalLibrary: () => mayEdit, uiIcon: () => '',
  save: () => calls.saves++, render: () => calls.renders++, notify: text => calls.notices.push(text),
  openReader: () => calls.reads++, toggleSpeech: () => calls.listens++, chooseBookCover: () => calls.covers++
});
const trigger = new Element('button'); trigger.dataset.libraryBookOptions = 'one';
function click(target) { listeners.document.click({ target, preventDefault() {}, stopPropagation() {} }); }
function menu() { return body.children.find(element => element.className === 'library-book-menu'); }
function open() { click(trigger); return menu(); }
function choose(action) { const current = open(); const target = current.children.find(button => button.dataset.libraryBookAction === action); assert.ok(target, action); click(target); }
let current = open();
assert.equal(current.children.length, 6, 'Read, Listen, Favorites, Saved, Choose cover and Delete share the book menu');
assert.ok(current.children.find(button => button.dataset.libraryBookAction === 'cover'));
assert.ok(current.children.find(button => button.dataset.libraryBookAction === 'favorite').textContent.includes('Add to Favorites'));
assert.ok(current.children.find(button => button.dataset.libraryBookAction === 'save').textContent.includes('Save for later'));
listeners.document.keydown({ key: 'End', preventDefault() {}, stopPropagation() {} });
assert.equal(document.activeElement.dataset.libraryBookAction, 'delete', 'Keyboard navigation reaches the extended menu');
listeners.document.keydown({ key: 'Escape', preventDefault() {}, stopPropagation() {} });
assert.equal(menu(), undefined);
assert.equal(document.activeElement, trigger);

choose('cover');
assert.equal(calls.covers, 1, 'Choose cover opens the cover picker for the selected book');
choose('favorite');
assert.deepEqual(Array.from(state.favorites), ['one']);
assert.deepEqual(Array.from(state.savedBookIds), [], 'Favorite does not implicitly save for later');
assert.equal(calls.saves, 1); assert.equal(calls.renders, 1);
assert.equal(document.activeElement, trigger);
current = open();
assert.ok(current.children.find(button => button.dataset.libraryBookAction === 'favorite').textContent.includes('Remove from Favorites'));
click(current.children.find(button => button.dataset.libraryBookAction === 'save'));
assert.deepEqual(Array.from(state.savedBookIds), ['one']);
assert.deepEqual(Array.from(state.favorites), ['one']);
choose('favorite');
assert.deepEqual(Array.from(state.favorites), []);
assert.deepEqual(Array.from(state.savedBookIds), ['one']);
choose('save');
assert.deepEqual(Array.from(state.savedBookIds), []);
mayEdit = false;
choose('favorite'); choose('save');
assert.deepEqual(Array.from(state.favorites), []);
assert.deepEqual(Array.from(state.savedBookIds), [], 'Read-only restriction is checked when an action is chosen');
mayEdit = true;
choose('favorite'); choose('save');
choose('delete');
const confirmation = body.children.find(element => element.tagName === 'dialog');
assert.ok(confirmation.open);
assert.equal(state.books.length, 1, 'Delete waits for confirmation');
confirmation.controls.get('[data-confirm-book-delete]').handlers.click();
assert.equal(state.books.length, 0);
assert.deepEqual(Array.from(state.favorites), []);
assert.deepEqual(Array.from(state.savedBookIds), [], 'Confirmed deletion cleans both personal collections');
assert.equal(Object.hasOwn(state.readerPositions, 'one'), false);
assert.equal(state.plans[0].bookId, '');
assert.equal(state.plans[0].done, 3);
console.log('Library collection tests passed: cover-picker menu action, independent Favorite/Saved actions, persistence, keyboard/focus cleanup, read-only guard and confirmed-deletion cleanup.');

import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../web-app/reader-pages.js', import.meta.url), 'utf8');
const pure = { window: {}, Intl };
vm.runInNewContext(source, pure);
const { paginate, pageAt, wordRanges } = pure.window.EchoReaderPages;
const normalized = ('  First line.\r\n\r\n' + 'Português, español, italiano e isiZulu. '.repeat(160) + '終わり  ').replace(/\r\n?/g, '\n').trim();
const pages = paginate('  ' + normalized + '  ');
assert.equal(pages.join(''), normalized, 'Pagination preserves the canonical narration text');
assert.ok(pages.length > 2);
assert.equal(pageAt(pages, 0), 0);
assert.equal(pageAt(pages, pages[0].length), 1, 'Page boundaries select the next page');
assert.equal(pageAt(pages, normalized.length), pages.length - 1);
const multilingual = 'Olá, español! 日本語 está aqui.';
for (const range of wordRanges(multilingual, 11)) assert.equal(multilingual.slice(range.start - 11, range.end - 11), range.text);
assert.ok(wordRanges(multilingual).some(range => range.text === 'Olá'));
const fallback = { window: {}, Intl: {} };
vm.runInNewContext(source, fallback);
assert.equal(fallback.window.EchoReaderPages.wordRanges("L'été, coração!", 5)[0].start, 5);
assert.equal(fallback.window.EchoReaderPages.wordRanges("L'été, coração!", 5)[1].text, 'coração');

const events = { document: {}, window: {} };
let document;
class Element {
  constructor(tag = 'div') {
    this.tagName = tag; this.children = []; this.dataset = {}; this.attributes = {}; this.open = true; this.scrollTop = 0; this._text = '';
    const classes = new Set();
    this.classList = { add: x => classes.add(x), remove: x => classes.delete(x), toggle: (x, on) => on ? classes.add(x) : classes.delete(x), contains: x => classes.has(x) };
  }
  appendChild(child) { this.children.push(child); child.parent = this; return child; }
  replaceChildren(...children) { this.children = []; for (const child of children) { for (const item of child.tagName === '#fragment' ? child.children : [child]) this.appendChild(item); } }
  set textContent(value) { this._text = String(value); this.children = []; }
  get textContent() { return this._text + this.children.map(child => child.textContent).join(''); }
  set innerHTML(value) { this.markup = value; this.controls = new Map(); }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return this.attributes[name] ?? null; }
  hasAttribute(name) { return name.startsWith('data-') ? Object.hasOwn(this.dataset, name.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())) : Object.hasOwn(this.attributes, name); }
  querySelector(selector) {
    if (this === content && selector === '.reader-body') return article;
    this.controls ??= new Map();
    if (!this.controls.has(selector)) this.controls.set(selector, new Element(selector));
    return this.controls.get(selector);
  }
  contains(child) { return this === child || this.children.some(node => node.contains(child)); }
  closest(selector) { return selector.split(',').some(part => part.trim().startsWith('[data-') && this.hasAttribute(part.trim().slice(1, -1))) ? this : null; }
  getBoundingClientRect() { return { top: 20, bottom: 60 }; }
  scrollIntoView() { this.revealed = true; }
  focus() { document.activeElement = this; }
  addEventListener(type, handler) { this['on' + type] = handler; }
}
const dialog = new Element('dialog'), content = new Element(), article = new Element('article');
content.appendChild(article); dialog.appendChild(content);
document = {
  activeElement: null,
  createElement: tag => new Element(tag), createTextNode: text => { const node = new Element('#text'); node.textContent = text; return node; },
  createDocumentFragment: () => new Element('#fragment'),
  querySelector: selector => selector === '#reader-dialog' ? dialog : selector === '#reader-content' ? content : null,
  addEventListener: (type, handler) => { events.document[type] = handler; }
};
const calls = { sounds: [], selections: [], saves: 0 };
const state = { books: [{ id: 'sample', text: normalized, progress: 0 }], readerPositions: {}, player: 'sample', playerCharacter: 0, followNarration: true, pageSound: true };
const window = { openReader: () => { content.replaceChildren(article); }, addEventListener: (type, handler) => { events.window[type] = handler; } };
const context = { window, document, state, Intl, uiIcon: () => '', save: () => calls.saves++, playUiSound: kind => calls.sounds.push(kind), stopUiSound: () => {}, playFromCharacter: (id, offset) => calls.selections.push([id, offset]) };
vm.runInNewContext(source, context);
window.openReader('sample');
let footer = content.children[1];
assert.equal(footer.querySelector('[data-reader-page-count]').textContent, `Page 1 of ${pages.length}`);
assert.equal(article.children[0].textContent, pages[0], 'Word spans preserve whitespace and punctuation');
assert.equal(calls.sounds.length, 0, 'Opening a reader is silent');
const offset = pages[0].length + 6;
state.playerCharacter = offset;
events.window['echo:narration-position']({ detail: { bookId: 'sample', offset } });
assert.equal(footer.querySelector('[data-reader-page-count]').textContent, `Page 2 of ${pages.length}`);
assert.deepEqual(calls.sounds, ['page'], 'One page sound for an automatic forward page');

events.window['echo:narration-position']({ detail: { bookId: 'sample', offset: 0, source: 'seek' } });
events.window['echo:narration-position']({ detail: { bookId: 'sample', offset: normalized.length, source: 'seek' } });
assert.equal(calls.sounds.length, 1, 'A forward seek crossing pages is silent');
events.window['echo:narration-position']({ detail: { bookId: 'sample', offset: 0, source: 'snapshot' } });
assert.equal(calls.sounds.length, 1, 'Restoring a background position is silent');
events.window['echo:narration-position']({ detail: { bookId: 'sample', offset, source: 'boundary' } });
assert.equal(calls.sounds.length, 2, 'An actual automatic page after the seek still plays its sound');
events.window['echo:narration-position']({ detail: { bookId: 'other', offset: normalized.length } });
assert.equal(state.readerPositions.sample, 1, 'Another book cannot move this reader');
const word = article.children[0].children.find(node => node.dataset.readerWord !== undefined);
events.document.click({ target: word });
assert.equal(calls.selections.at(-1)[1], Number(word.dataset.readerWord), 'Clicked word uses its exact full-text offset');
const nextButton = footer.querySelector('[data-reading-page="next"]');
nextButton.dataset.readingPage = 'next';
// Footer controls are synthetic query results; attach them so dialog.contains() matches real DOM.
footer.appendChild(nextButton);
events.document.click({ target: nextButton });
assert.equal(state.followNarration, false, 'Manual page changes suspend automatic following');
const held = state.readerPositions.sample;
events.window['echo:narration-position']({ detail: { bookId: 'sample', offset: 0 } });
assert.equal(state.readerPositions.sample, held, 'Following stays off until explicitly resumed');
state.followNarration = true; state.pageSound = false; state.playerCharacter = normalized.length;
window.openReader('sample');
footer = content.children[1];
assert.equal(footer.querySelector('[data-reader-page-count]').textContent, `Page ${pages.length} of ${pages.length}`, 'Reopening follows the saved narration character');
const before = calls.sounds.length;
events.window['echo:narration-position']({ detail: { bookId: 'sample', offset: normalized.length } });
assert.equal(calls.sounds.length, before, 'The same page does not replay its sound');
state.playerCharacter = 0;
window.openReader('sample');
events.window['echo:narration-position']({ detail: { bookId: 'sample', offset: pages[0].length } });
assert.equal(state.readerPositions.sample, 1);
assert.equal(calls.sounds.length, before, 'A muted automatic page advance stays silent');
console.log('Reader page tests passed: text fidelity, multilingual offsets, auto-follow, exact word selection, manual follow suspension, saved narration position, and sound boundaries.');

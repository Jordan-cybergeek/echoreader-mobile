import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

class Element {
  constructor(tag = 'div') {
    this.tagName = tag;
    this.children = [];
    this.open = false;
    this.handlers = {};
    this.classList = { contains: name => name === 'design-preview' };
  }
  setAttribute() {}
  removeAttribute() {}
  append(...children) { this.children.push(...children); }
  replaceChildren() { this.children = []; }
  remove() { this.removed = true; }
  showModal() { this.open = true; }
  close() { this.open = false; this.onclose?.(); }
  querySelector(selector) {
    if (this.controls) return this.controls.get(selector) || null;
    if (selector === 'button') return this.button || (this.button = new Element('button'));
    return null;
  }
  set innerHTML(value) {
    this.markup = value;
    if (this.tagName === 'dialog') {
      this.controls = new Map([
        ['header button', new Element('button')],
        ['[role=status]', new Element('p')],
        ['.cover-results', new Element('div')],
        ['[type=file]', new Element('input')],
        ['[data-file]', new Element('button')],
        ['form', new Element('form')],
        ['[type=search]', new Element('input')],
      ]);
      this.controls.get('[type=search]').value = '';
    }
  }
}

const body = new Element('body');
const dialogs = [];
const document = {
  body,
  createElement(tag) {
    const element = new Element(tag);
    if (tag === 'dialog') dialogs.push(element);
    return element;
  },
};
const book = { id: 'sample-book', title: 'Sample book' };
const calls = { saves: 0, renders: 0, requests: 0 };
const context = {
  document,
  location: { protocol: 'file:' },
  state: { books: [book] },
  cover: item => '<div>' + (item.customPhoto || item.unsplash?.url || '') + '</div>',
  esc: value => String(value),
  coverImageFromFile: async () => '',
  save() { calls.saves++; return true; },
  render() { calls.renders++; },
  notify() {},
  requestJSON() { calls.requests++; throw new Error('Preview must not make a network request'); },
};
vm.createContext(context);
vm.runInContext(fs.readFileSync(new URL('../web-app/reader-covers.js', import.meta.url), 'utf8'), context);

async function search(query) {
  context.chooseBookCover(book);
  const dialog = dialogs.at(-1);
  dialog.querySelector('[type=search]').value = query;
  dialog.querySelector('form').onsubmit({ preventDefault() {} });
  await new Promise(resolve => setImmediate(resolve));
  return dialog;
}

const dialog = await search('misty mountains');
assert.equal(dialog.querySelector('[role=status]').textContent, 'Choose one of these offline preview illustrations. They are not Unsplash photos.');
assert.equal(dialog.querySelector('.cover-results').children.length, 1, 'Search returns the matching offline sample');
assert.ok(dialog.querySelector('.cover-results').children[0].markup.includes('Offline preview illustration'));
await dialog.querySelector('.cover-results').children[0].querySelector('button').onclick();
assert.ok(book.customPhoto.startsWith('data:image/svg+xml;charset=utf-8,'), 'Selecting a sample saves its locally generated artwork');
assert.equal(book.unsplash, undefined, 'Preview illustrations are not presented as Unsplash photos');
assert.equal(calls.saves, 1);
assert.equal(calls.renders, 1);
assert.equal(calls.requests, 0, 'Offline preview search does not call the server or Unsplash');

const noMatch = await search('desert');
assert.equal(noMatch.querySelector('[role=status]').textContent, 'No sample illustration matches. Try mountains, ocean, forest or city.');
assert.equal(noMatch.querySelector('.cover-results').children.length, 0);
console.log('Reader cover preview tests passed: offline sample search, selection, local persistence, no-match feedback and zero network requests.');

import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

// Exercise the actual import event handler, rather than a copy of its success rule.
const source = fs.readFileSync(new URL('../web-app/app.js', import.meta.url), 'utf8');
const parsed = ts.createSourceFile('app.js', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const handler = parsed.statements.find(node => node.getText(parsed).startsWith("document.querySelector('#file-picker').addEventListener('change'"));
assert.ok(handler, 'The application file-picker handler exists');
const helpers = parsed.statements.filter(node => ts.isFunctionDeclaration(node) && ['bookBase', 'markdownToText', 'cover'].includes(node.name?.text));
assert.equal(helpers.length, 3, 'Import helpers come from the application source');

async function runImport(files, { motion = true, coverChoice = 'cover' } = {}) {
  const calls = [];
  const filePicker = {
    files, value: files.length ? 'selected-files' : '',
    addEventListener(type, callback) { assert.equal(type, 'change'); this.change = callback; },
  };
  const existing = { id: 'existing', title: 'Already in the library', text: 'Keep this text.' };
  const context = {
    state: { books: [existing] },
    esc(value) { return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]); },
    location: { hash: 'home' },
    document: { querySelector(selector) { assert.equal(selector, '#file-picker'); return filePicker; } },
    notify(message) { calls.push({ type: 'notice', message }); },
    save() { calls.push({ type: 'save' }); },
    render() { calls.push({ type: 'render' }); },
    async pdfBookFromFile(file) {
      if (file.pdfError) throw new Error(file.pdfError);
      return { text: file.pdfText || '', cover: file.pdfCover || null, coverError: file.coverRenderError ? new Error(file.coverRenderError) : null };
    },
    async readEpub(file) {
      if (file.epubError) throw new Error(file.epubError);
      return file.epubResult || { text: file.epubText || '', cover: file.epubCover || null };
    },
    async askForImportedCover(title, file) {
      calls.push({ type: 'cover-choice', title, file });
      if (file.coverError) throw new Error('Cover could not be decoded');
      return coverChoice === 'colors' ? null : 'data:image/jpeg;base64,selected';
    },
  };
  context.window = context;
  if (motion) context.readerMotion = { importSucceeded(count) { calls.push({ type: 'success-animation', count, bookCount: context.state.books.length }); } };
  vm.createContext(context);
  vm.runInContext(helpers.map(node => node.getText(parsed)).join('\n') + '\n' + handler.getText(parsed), context);
  await filePicker.change({ target: filePicker });
  assert.equal(context.state.books.find(book => book.id === 'existing'), existing, 'Existing library records are preserved');
  return { calls, context, filePicker };
}

function textFile(name, text, error) {
  return { name, type: 'text/plain', async text() { if (error) throw new Error(error); return text; } };
}
function successes(result) { return result.calls.filter(call => call.type === 'success-animation'); }
function assertSuccess(result, count) {
  assert.equal(successes(result).length, 1, 'An import batch gets one success animation');
  assert.equal(successes(result)[0].count, count, 'Animation counts only successfully added books');
  assert.equal(successes(result)[0].bookCount, count + 1, 'Animation follows insertion into the library');
  const renderIndex = result.calls.findIndex(call => call.type === 'render');
  const animationIndex = result.calls.findIndex(call => call.type === 'success-animation');
  assert.ok(renderIndex >= 0 && animationIndex > renderIndex, 'The success animation starts after the updated shelf renders');
  assert.equal(result.filePicker.value, '', 'Successful batches clear the picker');
}

const cancelled = await runImport([]);
assert.equal(cancelled.calls.length, 0, 'Cancelling the picker has no animation or status side effects');

const unsupported = await runImport([{ name: 'cover.jpg', type: 'image/jpeg' }]);
assert.equal(successes(unsupported).length, 0, 'Selecting an image without a book does not animate success');
assert.equal(unsupported.context.state.books.length, 1);

const empty = await runImport([textFile('empty.txt', ' \n\t')]);
assert.equal(successes(empty).length, 0, 'An empty text file does not animate success');
assert.ok(empty.calls.some(call => call.type === 'notice' && call.message.includes('No readable text')));

const scanned = await runImport([{ name: 'scanned.pdf', type: 'application/pdf', pdfText: ' \n ' }]);
assert.equal(successes(scanned).length, 0, 'A PDF without readable text does not animate success');
assert.equal(scanned.context.state.books.length, 1);

const brokenPdf = await runImport([{ name: 'protected.pdf', type: 'application/pdf', pdfError: 'The PDF is password protected.' }]);
assert.equal(successes(brokenPdf).length, 0, 'A PDF extraction failure does not animate success');
assert.ok(brokenPdf.calls.some(call => call.type === 'notice' && call.message.includes('password protected')));

assertSuccess(await runImport([textFile('a-book.txt', 'A readable book.')]), 1);
assertSuccess(await runImport([
  textFile('failed.txt', '', 'File could not be read'),
  { name: 'scanned.pdf', type: 'application/pdf', pdfText: '' },
  textFile('valid.txt', 'The one readable book.'),
]), 1);
const multiple = await runImport([textFile('first.txt', 'A first story.'), textFile('second.md', '# Second story\n\nA **readable** chapter.')]);
assertSuccess(multiple, 2);
assert.equal(multiple.context.state.books.find(book => book.title === 'second').text, 'Second story\n\nA readable chapter.');

const failedCover = await runImport([
  textFile('cover-test.txt', 'A book with an unreadable optional cover.'),
  { name: 'cover-test.jpg', type: 'image/jpeg', coverError: true },
]);
assertSuccess(failedCover, 1);
assert.ok(failedCover.calls.some(call => call.type === 'notice' && call.message.includes('EchoReader colors were kept')));

const pdfCover = { name: 'first-page-render' };
const pdfImport = await runImport([{ name: 'illustrated.pdf', type: 'application/pdf', pdfText: 'Readable PDF text.', pdfCover }]);
assertSuccess(pdfImport, 1);
assert.equal(pdfImport.calls.find(call => call.type === 'cover-choice').file, pdfCover, 'PDF page one is offered as the cover');
assert.equal(pdfImport.context.state.books[0].cover, 'data:image/jpeg;base64,selected');

const epubCover = { name: 'embedded-epub-cover' };
const epubImport = await runImport([{ name: 'illustrated.epub', epubResult: { title: 'EPUB Story', author: 'A Reader', text: 'Readable EPUB text.', cover: epubCover } }]);
assertSuccess(epubImport, 1);
assert.equal(epubImport.calls.find(call => call.type === 'cover-choice').file, epubCover, 'The embedded EPUB cover is offered');
assert.equal(epubImport.context.state.books[0].title, 'EPUB Story');

const colorChoice = await runImport([{ name: 'colors.pdf', type: 'application/pdf', pdfText: 'Readable PDF text.', pdfCover }], { coverChoice: 'colors' });
assertSuccess(colorChoice, 1);
assert.equal(colorChoice.context.state.books[0].cover, undefined, 'Choosing EchoReader colors keeps the generated cover design');
assert.deepEqual(Array.from(colorChoice.context.state.books[0].color), ['#00E5FF', '#1A5CFF', '#050507']);

const noCover = await runImport([textFile('plain.txt', 'A book with no cover artwork.')]);
assertSuccess(noCover, 1);
assert.equal(noCover.calls.some(call => call.type === 'cover-choice'), false, 'Books without detected artwork keep the default without an unnecessary prompt');
assert.equal(noCover.context.state.books[0].cover, undefined);

const cover = noCover.context.cover;
assert.match(cover({ title: 'Embedded art', cover: 'data:image/jpeg;base64,cover' }), /has-cover-image photo-jacket/);
assert.match(cover({ title: 'Embedded art', cover: 'data:image/jpeg;base64,cover' }), /<span class="cover-rings"><\/span>/, 'Embedded artwork gets the circular overlay');
assert.match(cover({ title: 'Selected photo', customPhoto: 'data:image/jpeg;base64,cover' }), /<span class="cover-rings"><\/span>/, 'Selected photos keep the circular overlay');
assert.match(cover({ title: 'Color cover' }), /<span class="cover-rings"><\/span>/, 'Default color covers keep their existing circular design');

const noMotionModule = await runImport([textFile('fallback.txt', 'Readable without the optional motion module.')], { motion: false });
assert.equal(noMotionModule.context.state.books.length, 2, 'Import still works when the motion module is unavailable');
assert.equal(successes(noMotionModule).length, 0);

console.log('Import-motion tests passed: cancel, unsupported/empty files, failed PDFs, EPUB/PDF cover choice, color fallback, mixed batches, exact counts, render ordering, cover failure and missing-motion fallback.');

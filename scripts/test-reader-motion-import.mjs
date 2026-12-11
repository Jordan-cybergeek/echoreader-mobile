import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

// Exercise the actual import event handler, rather than a copy of its success rule.
const source = fs.readFileSync(new URL('../web-app/app.js', import.meta.url), 'utf8');
const parsed = ts.createSourceFile('app.js', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const handler = parsed.statements.find(node => node.getText(parsed).startsWith("document.querySelector('#file-picker').addEventListener('change'"));
assert.ok(handler, 'The application file-picker handler exists');
const helpers = parsed.statements.filter(node => ts.isFunctionDeclaration(node) && ['bookBase', 'markdownToText'].includes(node.name?.text));
assert.equal(helpers.length, 2, 'Import helpers come from the application source');

async function runImport(files, { motion = true } = {}) {
  const calls = [];
  const filePicker = {
    files, value: files.length ? 'selected-files' : '',
    addEventListener(type, callback) { assert.equal(type, 'change'); this.change = callback; },
  };
  const existing = { id: 'existing', title: 'Already in the library', text: 'Keep this text.' };
  const context = {
    state: { books: [existing] },
    location: { hash: 'home' },
    document: { querySelector(selector) { assert.equal(selector, '#file-picker'); return filePicker; } },
    notify(message) { calls.push({ type: 'notice', message }); },
    save() { calls.push({ type: 'save' }); },
    render() { calls.push({ type: 'render' }); },
    async pdfTextFromFile(file) {
      if (file.pdfError) throw new Error(file.pdfError);
      return file.pdfText || '';
    },
    async coverImageFromFile(file) {
      if (file.coverError) throw new Error('Cover could not be decoded');
      return 'data:image/jpeg;base64,test';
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
assert.ok(failedCover.calls.some(call => call.type === 'notice' && call.message.includes('book was still added')));

const noMotionModule = await runImport([textFile('fallback.txt', 'Readable without the optional motion module.')], { motion: false });
assert.equal(noMotionModule.context.state.books.length, 2, 'Import still works when the motion module is unavailable');
assert.equal(successes(noMotionModule).length, 0);

console.log('Import-motion tests passed: cancel, unsupported/empty files, failed PDFs, mixed batches, exact counts, render ordering, cover failure and missing-motion fallback.');

/* Local, text-only EPUB 2/3 import. No book markup is inserted into the app. */
async function readEpub(file) {
  const MB = 1024 * 1024;
  if (file.size > 64 * MB) throw Error('EPUB exceeds the 64 MB import limit.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const u16 = p => view.getUint16(p, true);
  const u32 = p => view.getUint32(p, true);
  const decode = data => new TextDecoder().decode(data);
  const entries = new Map();
  let end = bytes.length - 22;
  while (end >= Math.max(0, bytes.length - 65557) && u32(end) !== 0x06054b50) end--;
  if (end < Math.max(0, bytes.length - 65557) || u16(end + 10) > 5000) throw Error('Invalid or oversized EPUB archive.');
  let p = u32(end + 16);
  for (let i = 0; i < u16(end + 10); i++) {
    if (u32(p) !== 0x02014b50) throw Error('Invalid EPUB directory.');
    const length = u16(p + 28);
    const name = decode(bytes.subarray(p + 46, p + 46 + length));
    entries.set(name, p);
    p += 46 + length + u16(p + 30) + u16(p + 32);
  }
  let remaining = 24 * MB;
  async function extract(name) {
    const entry = entries.get(name);
    if (entry === undefined) throw Error('Missing EPUB content.');
    if (u16(entry + 8) & 1) throw Error('Please use a DRM-free EPUB.');
    const method = u16(entry + 10), size = u32(entry + 24), local = u32(entry + 42);
    if (size > Math.min(8 * MB, remaining)) throw Error('EPUB content is too large.');
    remaining -= size;
    if (u32(local) !== 0x04034b50) throw Error('Invalid EPUB entry.');
    const start = local + 30 + u16(local + 26) + u16(local + 28);
    const packed = bytes.subarray(start, start + u32(entry + 20));
    if (method === 0 && packed.length === size) return packed;
    if (method !== 8 || !window.DecompressionStream) throw Error('Unsupported compression. Try a current browser.');
    const reader = new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    const result = new Uint8Array(size);
    let offset = 0;
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      if (offset + value.length > size) { await reader.cancel(); throw Error('Invalid EPUB size.'); }
      result.set(value, offset);
      offset += value.length;
    }
    if (offset !== size) throw Error('Incomplete EPUB entry.');
    return result;
  }
  const nodes = (doc, tag) => Array.from(doc.getElementsByTagNameNS('*', tag));
  async function xml(name) {
    const source = decode(await extract(name));
    if (/<!ENTITY/i.test(source)) throw Error('Unsupported EPUB entities.');
    const doc = new DOMParser().parseFromString(source.replace(/&nbsp;/g,'&#160;'), 'application/xml');
    if (nodes(doc,'parsererror').length) throw Error('Unreadable EPUB XML. Use a valid, DRM-free EPUB.');
    return doc;
  }
  const container = await xml('META-INF/container.xml');
  const path = nodes(container,'rootfile')[0]?.getAttribute('full-path');
  const pkg = await xml(path);
  const items = nodes(pkg,'item');
  const manifest = new Map(items.map(item => [item.getAttribute('id'), item]));
  function resolve(item) {
    const url = new URL(item.getAttribute('href'), new URL(path, 'https://epub.invalid/'));
    return decodeURIComponent(url.pathname.slice(1));
  }
  const chapters = [];
  let chars = 0;
  for (const ref of nodes(pkg,'itemref')) {
    const item = manifest.get(ref.getAttribute('idref'));
    if (!item || ref.getAttribute('linear') === 'no' || !/html/.test(item.getAttribute('media-type'))) continue;
    const body = nodes(await xml(resolve(item)), 'body')[0];
    if (!body) continue;
    for (const el of body.querySelectorAll('script,style,nav,svg,iframe,object,[hidden]')) el.remove();
    for (const el of body.querySelectorAll('br,p,h1,h2,h3,h4,h5,h6,li,div,tr,blockquote')) el.append('\n');
    const text = body.textContent.replace(/[ \t]+/g,' ').replace(/\n\s*\n/g,'\n\n').trim();
    chars += text.length;
    if (chars > 2000000) throw Error('Book exceeds the two million character limit.');
    if (text) chapters.push(text);
  }
  if (!chapters.length) throw Error('No readable text found. Choose a text-based, DRM-free EPUB.');
  const coverId = nodes(pkg,'meta').find(el=>el.getAttribute('name')==='cover')?.getAttribute('content');
  const image = items.find(el=>el.getAttribute('properties')?.split(/\s+/).includes('cover-image')) || manifest.get(coverId);
  let cover = null;
  const type = image?.getAttribute('media-type');
  if (/^image\/(jpeg|png|webp)$/.test(type)) {
    try { cover = new Blob([await extract(resolve(image))], {type}); } catch { /* Optional artwork. */ }
  }
  const metadata = tag => nodes(pkg,tag)[0]?.textContent.trim();
  return {text: chapters.join('\n\n'), chapters: chapters.length, title: metadata('title'), author: metadata('creator'), cover};
}

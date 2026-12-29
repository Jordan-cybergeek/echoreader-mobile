import { createServer } from 'node:http';
import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const READER_ROOT = fileURLToPath(new URL('../web-app/', import.meta.url));
const TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.mjs', 'text/javascript; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.png', 'image/png'],
  ['.webp', 'image/webp'],
  ['.ico', 'image/x-icon'],
  ['.woff', 'font/woff'],
  ['.woff2', 'font/woff2'],
  ['.mp3', 'audio/mpeg'],
  ['.wav', 'audio/wav'],
  ['.json', 'application/manifest+json; charset=utf-8'],
]);

function isWithin(root, target) {
  const relative = path.relative(root, target);
  return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

export function createReaderPreviewServer({ root = READER_ROOT } = {}) {
  const resolvedRoot = path.resolve(root);
  return createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.setHeader('Allow', 'GET, HEAD');
      res.writeHead(405).end('This design preview only serves local page assets.');
      return;
    }

    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
    } catch {
      res.writeHead(400).end('Invalid path.');
      return;
    }

    const segments = pathname.split('/').filter(Boolean);
    if (pathname.includes('\\') || pathname.includes('\0') || segments.some((part) => part.startsWith('.'))) {
      res.writeHead(403).end('This file is not part of the design preview.');
      return;
    }
    if (segments[0] === 'api') {
      res.writeHead(503).end('Account services are not connected in this design preview.');
      return;
    }

    const file = path.resolve(resolvedRoot, ...(segments.length ? segments : ['preview.html']));
    const ext = path.extname(file).toLowerCase();
    if (ext === '.json' && path.basename(file).toLowerCase() !== 'manifest.json') {
      res.writeHead(403).end('This file is not part of the design preview.');
      return;
    }
    const contentType = TYPES.get(ext);
    if (!contentType || !isWithin(resolvedRoot, file)) {
      res.writeHead(403).end('This file is not part of the design preview.');
      return;
    }

    try {
      const [canonicalRoot, canonicalFile] = await Promise.all([realpath(resolvedRoot), realpath(file)]);
      if (!isWithin(canonicalRoot, canonicalFile)) {
        res.writeHead(403).end('This file is not part of the design preview.');
        return;
      }
      const info = await stat(canonicalFile);
      if (!info.isFile()) {
        res.writeHead(404).end('Not found.');
        return;
      }
      const isMedia = contentType.startsWith('audio/');
      if (isMedia) res.setHeader('Accept-Ranges', 'bytes');
      const range = isMedia && req.headers.range;
      if (range) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(String(range));
        if (match) {
          const start = match[1] ? Number(match[1]) : 0;
          const end = match[2] ? Math.min(info.size - 1, Number(match[2])) : info.size - 1;
          if (Number.isInteger(start) && Number.isInteger(end) && start >= 0 && start <= end && start < info.size) {
            const data = await readFile(canonicalFile);
            res.writeHead(206, {
              'Content-Type': contentType,
              'Content-Range': `bytes ${start}-${end}/${info.size}`,
              'Content-Length': end - start + 1,
            });
            res.end(req.method === 'HEAD' ? undefined : data.subarray(start, end + 1));
            return;
          }
        }
      }
      res.writeHead(200, { 'Content-Type': contentType, 'Content-Length': info.size });
      res.end(req.method === 'HEAD' ? undefined : await readFile(canonicalFile));
    } catch (error) {
      if (!res.headersSent) res.writeHead(error.code === 'ENOENT' || error.code === 'ENOTDIR' ? 404 : 500);
      res.end('The preview asset could not be opened.');
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.READER_PREVIEW_PORT) || 5179;
  const server = createReaderPreviewServer();
  server.once('error', (error) => {
    console.error(error.code === 'EADDRINUSE'
      ? `Port ${port} is already in use. Stop the other preview or choose READER_PREVIEW_PORT.`
      : `The design preview could not start: ${error.message}`);
    process.exitCode = 1;
  });
  server.listen(port, '127.0.0.1', () => {
    console.log(`EchoReader design preview: http://127.0.0.1:${port}/`);
    console.log('Example library only. PHP, account services, and cloud AI are not connected.');
    console.log('Save your edits and refresh the page to see changes. Press Ctrl+C to stop.');
  });
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => server.close(() => process.exit(0)));
  }
}

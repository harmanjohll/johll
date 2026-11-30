// Serves the app's own files from inside the Worker. Pages and scripts are always
// checked for a newer copy; fonts and pictures may be kept by the browser for a day.

import { FILES } from './static.gen.js';

const decoded = new Map();
const bytesOf = (path) => {
  if (!decoded.has(path)) decoded.set(path, Uint8Array.from(atob(FILES[path][2]), (c) => c.charCodeAt(0)));
  return decoded.get(path);
};

export function serveFile(request, files = FILES) {
  const url = new URL(request.url);
  let path = decodeURIComponent(url.pathname);
  if (path.endsWith('/')) path += 'index.html';
  const file = files[path];
  if (!file) return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
  const [type, tag] = file;
  const headers = {
    'content-type': type, etag: `"${tag}"`,
    'cache-control': /^(font|image)\//.test(type) ? 'public, max-age=86400' : 'no-cache',
    'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin', 'x-frame-options': 'DENY',
  };
  if (request.headers.get('if-none-match') === `"${tag}"`) return new Response(null, { status: 304, headers });
  const bytes = files === FILES ? bytesOf(path) : Uint8Array.from(atob(file[2]), (c) => c.charCodeAt(0));
  return new Response(request.method === 'HEAD' ? null : bytes, { status: 200, headers });
}

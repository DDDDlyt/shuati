// The loader uses a bare ?45, not ?v=45. Keep asset and worker versions independent.
const CACHE = 'shuati-v46';
const VERSION = '?45';
const INDEX = './data/decks.json' + VERSION;
const CORE = ['./', './index.html', './app.js' + VERSION];
const OPTIONAL = ['./listening.html', './manifest.json', './icon-192.png', './icon-512.png', './pako.min.js', './img/glycolysis.svg', './img/tca.svg', './img/replication-fork.svg', './notes-biochem.html', './math-ocr.html',
  './vendor/katex/katex.min.css', './vendor/katex/katex.min.js', './vendor/katex/contrib/auto-render.min.js',
  './vendor/katex/fonts/KaTeX_Main-Regular.woff2', './vendor/katex/fonts/KaTeX_Main-Bold.woff2',
  './vendor/katex/fonts/KaTeX_Math-Italic.woff2',
  './vendor/katex/fonts/KaTeX_Size1-Regular.woff2', './vendor/katex/fonts/KaTeX_Size2-Regular.woff2',
  './vendor/katex/fonts/KaTeX_Size3-Regular.woff2', './vendor/katex/fonts/KaTeX_Size4-Regular.woff2',
  './vendor/katex/fonts/KaTeX_AMS-Regular.woff2', './vendor/katex/fonts/KaTeX_Caligraphic-Regular.woff2',
  './vendor/katex/fonts/KaTeX_Fraktur-Regular.woff2', './vendor/katex/fonts/KaTeX_Script-Regular.woff2',
  './vendor/katex/fonts/KaTeX_SansSerif-Regular.woff2', './vendor/katex/fonts/KaTeX_Typewriter-Regular.woff2'];

function storable(r) {
  return r.ok && !r.redirected && r.status !== 206 &&
    !/\b(no-store|private)\b/i.test(r.headers.get('Cache-Control') || '');
}

async function install() {
  const cache = await caches.open(CACHE);
  // Only activate a complete snapshot. A failed upgrade leaves the active worker intact.
  async function add(url, kind) {
    const r = await fetch(url, {cache: 'reload'});
    if (!storable(r)) throw new Error('Cannot cache ' + url);
    let data;
    if (kind) {
      data = await r.clone().json();
      if (!Array.isArray(data) || !data.length) throw new Error('Invalid ' + url);
    } else if (url.endsWith('.js' + VERSION) && /text\/html/i.test(r.headers.get('Content-Type'))) {
      throw new Error('HTML returned for script');
    }
    await cache.put(url, r);
    return data;
  }
  const decks = await add(INDEX, 'index');
  const ids = new Set();
  for (const deck of decks) {
    if (typeof deck?.id !== 'string' || !/^[\w-]+$/.test(deck.id) || ids.has(deck.id)) {
      throw new Error('Invalid or duplicate deck id');
    }
    ids.add(deck.id);
  }
  await Promise.all([
    ...CORE.map(url => add(url)),
    ...Array.from(ids, id => add('./data/cards/' + id + '.json' + VERSION, 'cards'))
  ]);
  await Promise.allSettled(OPTIONAL.map(url => add(url)));
  await self.skipWaiting();
}

self.addEventListener('install', e => e.waitUntil(install()));
self.addEventListener('activate', e => e.waitUntil((async () => {
  const obsolete = (await caches.keys()).filter(k => /^shuati-v\d+$/.test(k) && k !== CACHE);
  await Promise.all(obsolete.map(k => caches.delete(k)));
  await self.clients.claim();
})()));

function offline(status = 503) {
  return new Response('离线且无缓存', {status, headers: {'Content-Type':'text/plain; charset=utf-8'}});
}

// Runtime cache failures are recoverable. Install still requires a complete snapshot.
async function cached(cache, req, options) {
  try { return await cache?.match(req, options); }
  catch { return undefined; }
}

async function remember(cache, req, r) {
  if (!cache || !storable(r)) return;
  try { await cache.put(req, r.clone()); }
  catch { /* A usable response is still available to the page. */ }
}

async function page(req, cache, keep) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 2500);
  try {
    const r = await fetch(req, {signal: ctrl.signal});
    if (r.status >= 500) {
      const saved = await cached(cache, req, {ignoreSearch:true});
      if (saved) return saved;
    }
    keep(remember(cache, req, r));
    return r;
  } catch {
    return await cached(cache, req, {ignoreSearch:true}) ||
           await cached(cache, './index.html') || offline();
  } finally {
    clearTimeout(timer);
  }
}

self.addEventListener('fetch', e => {
  const req = e.request;
  const u = new URL(req.url);
  if (req.method !== 'GET' || !u.href.startsWith(self.registration.scope) ||
      /\/api(?:\/|$)/i.test(u.pathname) || req.headers.has('range') ||
      /\.(mp3|m4a|wav|ogg|flac|aac|mp4|webm|apk|zip|7z|rar)$/i.test(u.pathname)) return;

  // Register lifetime extension synchronously, even on a cache hit.
  const writes = [];
  const keep = promise => writes.push(promise);
  const response = (async () => {
    const cache = await caches.open(CACHE).catch(() => null);
    if (req.mode === 'navigate' || /\.html?$|\/$/i.test(u.pathname)) {
      return page(req, cache, keep);
    }
    const saved = await cached(cache, req);
    const versioned = u.search === VERSION && /\/(app\.js|data\/(decks|cards\/[\w-]+)\.json)$/.test(u.pathname);
    // Immutable boot assets are refreshed by the next versioned install.
    if (saved && versioned) return saved;
    const net = fetch(req).then(async r => {
      if (!saved) keep(remember(cache, req, r));
      else await remember(cache, req, r);
      return r;
    }).catch(() => offline(504));
    if (!saved) return net;
    keep(net);
    return saved;
  })();
  e.respondWith(response);
  e.waitUntil(response.then(() => Promise.allSettled(writes), () => {}));
});

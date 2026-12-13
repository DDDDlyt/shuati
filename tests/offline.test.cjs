// node --test tests/offline.test.cjs (Node >= 20). No network, no external packages.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const base = 'https://example.invalid/shuati/';
const url = key => new URL(key.url || key, base).href;

function worker(missing = '') {
  const handlers = {};
  const keys = new Set(['other-app', 'shuati-v42']);
  const store = new Map();
  let online = true;
  const requests = [];
  const cache = {
    match: async k => store.get(url(k))?.clone(),
    put: async (k, r) => store.set(url(k), r),
    add: async k => cache.put(k, await network(k))
  };
  async function network(k) {
    const file = new URL(url(k)).pathname.slice('/shuati/'.length) || 'index.html';
    requests.push(file);
    if (!online) throw Error('offline');
    if (file === missing) return new Response('missing', {status:404});
    return new Response(read(file));
  }
  const self = {
    registration:{scope:base}, skipWaiting(){}, clients:{claim(){}},
    addEventListener(type, fn) { handlers[type] = fn; }
  };
  vm.runInNewContext(read('sw.js'), {
    self, location:new URL(base), fetch:network, Response, URL, AbortController,
    setTimeout, clearTimeout, caches:{
      open:async name => { keys.add(name); return cache; },
      keys:async () => [...keys], delete:async name => keys.delete(name)
    }
  });
  async function dispatch(type, request) {
    const tasks = [];
    let result;
    handlers[type]({request, waitUntil:p => tasks.push(p), respondWith:p => {result=p;}});
    await Promise.all(tasks);
    return result;
  }
  return {dispatch, keys, requests, disconnect(){ online = false; requests.length = 0; }};
}

test('real inline bootstrap reads all decks without a single warm-up visit', async () => {
  const sw = worker();
  await sw.dispatch('install');
  await sw.dispatch('activate');
  sw.disconnect();
  const fetch = key => sw.dispatch('fetch', new Request(url(key)));
  const html = await (await fetch('./index.html')).text();
  const loader = html.split('<script>').find(s => s.includes("fetch('data/decks.json?")).split('</script>')[0];
  const window = {};
  let script;
  await new Promise((resolve, reject) => {
    const document = {createElement:()=>({}), body:{
      appendChild(s){ script = s.src; resolve(); },
      insertAdjacentHTML(_, msg){ reject(Error(msg.replace(/<[^>]+>/g, ''))); }
    }};
    vm.runInNewContext(loader, {window, document, fetch});
  });
  assert.equal(await (await fetch(script)).text(), read('app.js'));
  const decks = JSON.parse(read('data/decks.json'));
  const total = decks.reduce((n,d) => n + JSON.parse(read('data/cards/' + d.id + '.json')).length, 0);
  assert.equal(window.HUB.decks.length, decks.length);
  assert.equal(window.HUB.cards.length, total);
  assert.deepEqual(sw.requests, ['index.html']);
  console.log('Offline:', decks.length, 'decks,', total, 'cards');
});

test('activation preserves unrelated origin caches', async () => {
  const sw = worker();
  await sw.dispatch('activate');
  assert.ok(sw.keys.has('other-app'));
  assert.ok(!sw.keys.has('shuati-v42'));
});

test('one unavailable required deck prevents replacement', async () => {
  const sw = worker('data/cards/' + JSON.parse(read('data/decks.json'))[0].id + '.json');
  await assert.rejects(sw.dispatch('install'));
  assert.ok(sw.keys.has('shuati-v42'));
});

test('API, other apps, media and range requests bypass the worker', async () => {
  const sw = worker();
  for (const key of ['api/sync','/api/login','/elsewhere/file.js','music.mp3']) {
    assert.equal(await sw.dispatch('fetch', new Request(url(key))), undefined);
  }
  assert.equal(await sw.dispatch('fetch', new Request(url('file'), {headers:{Range:'bytes=0-1'}})), undefined);
});

// node --test tests/scoring.test.cjs (Node >= 20). No network, no external packages.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const appSource = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');

function fnSource(name) {
  const match = appSource.match(new RegExp('function\\s+' + name + '\\s*\\([^)]*\\)\\s*\\{[\\s\\S]*?\\n\\}'));
  assert.ok(match, 'function ' + name + ' not found in app.js');
  return match[0];
}

function scoringEnv(day = '2026-12-29') {
  let currentDay = day;
  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) {
        const [y, m, d] = currentDay.split('-').map(Number);
        super(y, m - 1, d, 12, 0, 0);
      } else {
        super(...args);
      }
    }
  }
  const env = {
    S: {cards: {}},
    Q: [],
    qi: 0,
    todayCounted: null,
    IV: [0, 1, 2, 4, 7, 15, 30, 60, 120],
    Date: FakeDate,
    today: () => currentDay,
    cst(id) {
      return env.S.cards[id] || {st: 0, hit: 0, lv: 0, due: null, fav: 0};
    },
    setCard(id, patch) {
      env.S.cards[id] = Object.assign(env.cst(id), patch, {t: Date.now()});
    },
    save() {},
    markStudied() {},
    checkDailyDone() {},
    renderCard() {},
    setDay(next) {
      currentDay = next;
    }
  };
  vm.createContext(env);
  vm.runInContext(
    [fnSource('nextDue'), fnSource('applyScore'), fnSource('markCard'), fnSource('isLeech')].join('\n'),
    env
  );
  return env;
}

test('fuzzy markCard keeps leech card in queue without changing error count', () => {
  const env = scoringEnv();
  env.S.cards.c1 = {st: -1, hit: 0, lv: 2, w: 4, g: 0};
  env.Q = [{id: 'c1'}];
  env.qi = 0;
  assert.equal(env.isLeech({id: 'c1'}), true);

  env.markCard(2);

  const state = env.cst('c1');
  assert.equal(state.st, 2);
  assert.equal(state.lv, 1);
  assert.equal(state.hit, 0);
  assert.equal(state.w, 4);
  assert.equal(env.isLeech({id: 'c1'}), true);
});

test('defensive applyScore(id, true, true) does not increment hit, decrement w, or raise lv', () => {
  const env = scoringEnv();
  env.S.cards.c2 = {st: -1, hit: 0, lv: 2, w: 4, g: 0};

  env.applyScore('c2', true, true);

  const state = env.cst('c2');
  assert.equal(state.st, 2);
  assert.equal(state.hit, 0);
  assert.equal(state.w, 4);
  assert.equal(state.lv, 1);
});

test('same-day repeated correct answers cap level at one upgrade per day', () => {
  const env = scoringEnv('2026-12-29');

  for (let i = 0; i < 8; i++) env.applyScore('c3', true, false);

  let state = env.cst('c3');
  assert.equal(state.lv, 1);
  assert.equal(state.hit, 8);
  assert.equal(state.due, '2026-12-30');

  env.setDay('2026-12-30');
  env.applyScore('c3', true, false);

  state = env.cst('c3');
  assert.equal(state.lv, 2);
  assert.equal(state.hit, 9);
  assert.equal(state.due, '2027-01-01');
});

test('correct markCard decrements error count and increments hit count', () => {
  const env = scoringEnv();
  env.S.cards.c4 = {st: -1, hit: 0, lv: 2, w: 4, g: 0};
  env.Q = [{id: 'c4'}];
  env.qi = 0;

  env.markCard(1);

  const state = env.cst('c4');
  assert.equal(state.st, 1);
  assert.equal(state.hit, 1);
  assert.equal(state.w, 3);
});

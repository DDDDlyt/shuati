'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const DATA = path.join(ROOT, 'data');
const CARDS_DIR = path.join(DATA, 'cards');

test('decks.json entries match card files, counts, and unique IDs', () => {
  const decks = JSON.parse(fs.readFileSync(path.join(DATA, 'decks.json'), 'utf8'));
  assert.ok(Array.isArray(decks) && decks.length > 0, 'decks.json must be a non-empty array');

  const deckIds = new Set();
  const seenCardFiles = new Set();

  for (const deck of decks) {
    assert.ok(typeof deck.id === 'string' && deck.id.trim().length > 0, 'deck.id required');
    assert.ok(!deckIds.has(deck.id), `duplicate deck.id: ${deck.id}`);
    deckIds.add(deck.id);
    assert.ok(typeof deck.name === 'string' && deck.name.trim().length > 0, `deck.name required: ${deck.id}`);
    assert.ok(typeof deck.subject === 'string' && deck.subject.trim().length > 0, `deck.subject required: ${deck.id}`);
    assert.ok(Number.isInteger(deck.count) && deck.count >= 0, `deck.count must be non-negative int: ${deck.id}`);

    const cardFile = path.join(CARDS_DIR, `${deck.id}.json`);
    assert.ok(fs.existsSync(cardFile), `missing card file for deck: ${deck.id}`);
    seenCardFiles.add(`${deck.id}.json`);

    const cards = JSON.parse(fs.readFileSync(cardFile, 'utf8'));
    assert.ok(Array.isArray(cards), `${deck.id}.json must be an array`);
    assert.equal(cards.length, deck.count, `${deck.id}: decks.json count mismatch`);

    const cardIds = new Set();
    for (let i = 0; i < cards.length; i++) {
      const card = cards[i];
      assert.ok(card && typeof card === 'object', `${deck.id}[${i}] must be an object`);
      assert.ok(typeof card.id === 'string' && card.id.trim().length > 0, `${deck.id}[${i}] missing id`);
      assert.ok(!cardIds.has(card.id), `${deck.id}: duplicate card id ${card.id}`);
      cardIds.add(card.id);
      assert.ok(typeof card.q === 'string' && card.q.trim().length > 0, `${deck.id}[${card.id}] missing q`);
    }
  }

  const diskFiles = fs.readdirSync(CARDS_DIR).filter((f) => f.endsWith('.json'));
  const orphans = diskFiles.filter((f) => !seenCardFiles.has(f));
  assert.deepEqual(orphans, [], `unregistered card files: ${orphans.join(', ')}`);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFuses, parseGlyphs, parseNotes, parseValves } from '../public/js/parse.js';

test('fuse instructions by symbol', () => {
  assert.deepEqual(parseFuses('Sun up, moon down, star UP, diamond down, triangle up.'), { 0: 1, 1: 0, 2: 1, 3: 0, 4: 1 });
  assert.deepEqual(parseFuses('only sun up and star up'), { 0: 1, 2: 1, 1: 0, 3: 0, 4: 0 });
  assert.equal(parseFuses('hello there'), null);
});

test('glyphs in the order spoken', () => {
  assert.deepEqual(parseGlyphs('Eye, fish, spiral, key.'), [0, 1, 3, 6]);
  assert.deepEqual(parseGlyphs('waves then a crescent, hourglass and a trident'), [7, 5, 4, 2]);
});

test('notes by number or word', () => {
  assert.deepEqual(parseNotes('Pipes 3, 5, 1, 2, 6.'), [2, 4, 0, 1, 5]);
  assert.deepEqual(parseNotes('three five one'), [2, 4, 0]);
  assert.deepEqual(parseNotes('35126'), [2, 4, 0, 1, 5]);
});

test('valve turns', () => {
  assert.deepEqual(parseValves('Open red twice, close blue'), [
    { index: 0, dir: 1, n: 2 },
    { index: 1, dir: -1, n: 1 },
  ]);
  assert.deepEqual(parseValves('green up 3'), [{ index: 2, dir: 1, n: 3 }]);
});

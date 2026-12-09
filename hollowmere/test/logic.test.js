import test from 'node:test';
import assert from 'node:assert/strict';
import { GameLogic, gaugeValues, makeSolution, VALVE_MAX } from '../public/shared/logic.js';

function playing(seed = 1234) {
  let t = 1000;
  const g = new GameLogic({ seed, now: () => t });
  g.addPlayer('a', 'Ana');
  g.addPlayer('b', 'Ben');
  g.pick('a', 'mira');
  g.pick('b', 'theo');
  g.setReady('a', true);
  g.setReady('b', true);
  assert.ok(g.canStart());
  g.start();
  return { g, tick: (ms) => (t += ms) };
}

test('solutions are deterministic and well formed', () => {
  for (let seed = 1; seed < 200; seed++) {
    const s = makeSolution(seed);
    assert.deepEqual(s, makeSolution(seed));
    const ups = s.fuses.reduce((a, b) => a + b, 0);
    assert.ok(ups >= 2 && ups <= 4);
    assert.equal(new Set(s.glyphs).size, 4);
    assert.notEqual(s.glyphs[0], 0);
    for (let i = 1; i < s.melody.length; i++) assert.notEqual(s.melody[i], s.melody[i - 1]);
    assert.ok(s.valveSecret.every((v) => v >= 1 && v <= VALVE_MAX));
    assert.deepEqual(gaugeValues(s.valveSecret), s.gaugeTargets);
  }
});

test('the whole house can be solved in order, by the right people', () => {
  const { g, tick } = playing();
  const S = g.solution;

  // Mira cannot work the fuse box.
  assert.deepEqual(g.act('a', { type: 'fuse', index: 0 }), []);
  S.fuses.forEach((v, i) => v && g.act('b', { type: 'fuse', index: i }));
  assert.ok(g.puzzles.solved.fuses);

  S.glyphs.forEach((target, i) => {
    for (let k = 0; k < target; k++) g.act('a', { type: 'glyph', index: i, dir: 1 });
  });
  g.act('a', { type: 'glyphSubmit' });
  assert.ok(g.puzzles.solved.glyphs);

  // A wrong note resets the attempt.
  const wrong = (S.melody[0] + 1) % 6;
  const ev = g.act('b', { type: 'pipe', index: wrong });
  assert.ok(ev.some((e) => e.name === 'melodyWrong'));
  S.melody.forEach((n) => g.act('b', { type: 'pipe', index: n }));
  assert.ok(g.puzzles.solved.melody);

  S.valveSecret.forEach((v, i) => {
    for (let k = 0; k < v; k++) g.act('b', { type: 'valve', index: i, dir: 1 });
  });
  assert.ok(g.puzzles.solved.valves);

  // Levers pulled too far apart do not count.
  g.act('a', { type: 'lever', who: 'mira' });
  tick(3000);
  g.act('a', { type: 'leverRelease', who: 'mira' });
  g.act('b', { type: 'lever', who: 'theo' });
  assert.ok(!g.puzzles.solved.levers);
  tick(400);
  g.act('a', { type: 'lever', who: 'mira' });
  assert.ok(g.puzzles.solved.levers);
  assert.equal(g.phase, 'playing');

  // The garden door: only both siblings outside together ends the game.
  g.act('a', { type: 'outside', who: 'mira', on: true });
  assert.equal(g.phase, 'playing');
  g.act('a', { type: 'outside', who: 'theo', on: true }); // not a's character
  assert.equal(g.phase, 'playing');
  g.act('b', { type: 'outside', who: 'theo', on: true });
  assert.ok(g.puzzles.solved.escape);
  assert.equal(g.phase, 'ending');
});

test('solo player controls both characters', () => {
  const g = new GameLogic({ seed: 9, solo: true });
  g.addPlayer('me', 'Solo');
  assert.ok(g.canStart());
  g.start();
  g.solution.fuses.forEach((v, i) => v && g.act('me', { type: 'fuse', index: i }));
  assert.ok(g.puzzles.solved.fuses);
});

test('picking a taken character swaps the two players', () => {
  const g = new GameLogic({ seed: 3 });
  g.addPlayer('a', 'A');
  g.addPlayer('b', 'B');
  g.pick('a', 'mira');
  g.pick('b', 'mira');
  assert.equal(g.players.get('b').character, 'mira');
  assert.notEqual(g.players.get('a').character, 'mira');
});

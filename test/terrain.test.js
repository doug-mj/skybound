import assert from 'node:assert/strict';
import test from 'node:test';
import { levels } from '../src/game.js';
import { createRandom, islandOutline, MAX_CORNER_CUT, MAX_OVERHANG } from '../src/terrain.js';

test('island grass outlines match the ground you can stand on', () => {
  for (const [level, { islands }] of levels.entries()) {
    for (const [index, island] of islands.entries()) {
      const outline = islandOutline(island, createRandom(level * 1000 + index + 1));
      const label = `level ${level + 1} island ${index}`;
      for (const { x, z } of outline) {
        assert.ok(Math.abs(x) <= island.width / 2 + MAX_OVERHANG && Math.abs(z) <= island.depth / 2 + MAX_OVERHANG, `${label} overhangs at ${x}, ${z}`);
      }
      // Each corner of the collision box stays close to some grass.
      for (const [sx, sz] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) {
        const cornerX = sx * island.width / 2;
        const cornerZ = sz * island.depth / 2;
        const nearest = Math.min(...outline.map(({ x, z }) => Math.hypot(x - cornerX, z - cornerZ)));
        const inside = outline.some(({ x, z }) => Math.sign(x) === sx && Math.sign(z) === sz && Math.abs(x) >= island.width / 2 && Math.abs(z) >= island.depth / 2);
        assert.ok(inside || nearest <= MAX_CORNER_CUT, `${label} corner cut ${nearest.toFixed(2)}`);
      }
    }
  }
});

test('islands get different outlines from different seeds', () => {
  const island = { width: 2, depth: 2 };
  const a = JSON.stringify(islandOutline(island, createRandom(1)));
  assert.notEqual(a, JSON.stringify(islandOutline(island, createRandom(2))));
  assert.equal(a, JSON.stringify(islandOutline(island, createRandom(1))));
});

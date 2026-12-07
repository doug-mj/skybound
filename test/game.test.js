import assert from 'node:assert/strict';
import test from 'node:test';
import { createPlayer, getIslandAtTime, interpolateState, levels, SPEED, STEP, stepPlayer } from '../src/game.js';

const { islands, portal } = levels[0];

const still = { x: 0, z: 0, jump: false };

for (const startTime of [0, 1.3, 2.7, 4.2, 6.1]) {
  test(`moving route is reachable when starting at ${startTime}s`, () => {
    const player = createPlayer();
    player.time = startTime;
    for (const [index, island] of islands.entries()) {
      if (index === 0) continue;
      assert.ok(island.top - islands[index - 1].top >= 1.25, 'each platform should be a substantial step up');
      for (let frame = 0; frame < 120; frame++) {
        const target = getIslandAtTime(island, player.time + STEP);
        stepPlayer(player, {
          x: (target.x - player.x) / (SPEED * STEP),
          z: (target.z - player.z) / (SPEED * STEP),
          jump: frame === 0,
        });
        if (player.island === index && Math.hypot(player.x - target.x, player.z - target.z) < 0.02) break;
      }
      assert.equal(player.island, index);
      assert.equal(player.y, getIslandAtTime(island, player.time).top);
      assert.equal(player.reached, index);
    }

    assert.equal(player.won, false);
    let result;
    while (player.z > portal.z && !player.won) {
      result = stepPlayer(player, { ...still, z: -1 });
    }
    assert.equal(result, 'win');
  });
}

test('standing on a drifting island preserves the player offset across full motion cycles', () => {
  const player = createPlayer();
  const island = islands[1];
  const start = getIslandAtTime(island, player.time);
  Object.assign(player, { island: 1, x: start.x + 0.5, y: start.top, z: start.z });
  let minX = player.x;
  let maxX = player.x;
  let minY = player.y;
  let maxY = player.y;
  for (let frame = 0; frame < 1200; frame++) {
    stepPlayer(player, still);
    const current = getIslandAtTime(island, player.time);
    assert.equal(player.island, 1);
    assert.ok(Math.abs(player.x - current.x - 0.5) < 1e-10);
    assert.equal(player.y, current.top);
    minX = Math.min(minX, player.x);
    maxX = Math.max(maxX, player.x);
    minY = Math.min(minY, player.y);
    maxY = Math.max(maxY, player.y);
  }
  assert.ok(maxX - minX > 1, 'island should travel in both horizontal directions');
  assert.ok(maxY - minY > 0.3, 'island should travel up and down');
});

for (const time of [0, 1.25, 2.5, 3.75]) {
  test(`jump detaches from a moving island and lands back on it at ${time}s`, () => {
    const player = createPlayer();
    const start = getIslandAtTime(islands[1], time);
    Object.assign(player, { time, island: 1, x: start.x, y: start.top, z: start.z });
    stepPlayer(player, { ...still, jump: true });
    assert.equal(player.island, null);
    const takeoffX = player.x;
    for (let frame = 0; frame < 120 && player.island === null; frame++) {
      stepPlayer(player, still);
      assert.equal(player.x, takeoffX, 'airborne player must not be carried by the platform');
    }
    assert.equal(player.island, 1);
    assert.equal(player.y, getIslandAtTime(islands[1], player.time).top);
  });
}

test('jump rises quickly and lands in under two thirds of a second', () => {
  const player = createPlayer();
  let apex = 0;
  let timeToApex = 0;
  let frames = 0;
  do {
    stepPlayer(player, { ...still, jump: frames === 0 });
    frames++;
    if (player.y > apex) {
      apex = player.y;
      timeToApex = frames * STEP;
    }
  } while (player.island === null && frames < 240);

  assert.equal(player.island, 0);
  assert.ok(timeToApex >= 0.28 && timeToApex <= 0.33, `time to apex: ${timeToApex}`);
  assert.ok(frames * STEP >= 0.55 && frames * STEP < 2 / 3, `airtime: ${frames * STEP}`);
  assert.ok(apex >= 2.1 && apex <= 2.4, `jump height: ${apex}`);
});

test('walking off an edge respawns the explorer with progress and velocity reset', () => {
  const player = createPlayer();
  player.reached = 2;
  let result;
  for (let frame = 0; frame < 240 && result !== 'respawn'; frame++) {
    result = stepPlayer(player, { ...still, z: 1 });
  }
  assert.equal(result, 'respawn');
  assert.deepEqual(player, createPlayer());
});

test('coins are collected on touch and kept through a fall back to the start', () => {
  const player = createPlayer();
  const coin = levels[0].coins[0];
  const target = { x: islands[coin.on].x + coin.x, z: islands[coin.on].z + coin.z };
  for (let frame = 0; frame < 240 && !player.coins; frame++) {
    stepPlayer(player, { x: (target.x - player.x) * 10, z: (target.z - player.z) * 10, jump: false });
  }
  assert.equal(player.coins, 1);
  let result;
  for (let frame = 0; frame < 240 && result !== 'respawn'; frame++) result = stepPlayer(player, { ...still, x: -1 });
  assert.equal(result, 'respawn');
  assert.deepEqual(player, { ...createPlayer(), coins: 1 });
});

test('pressing jump again in midair does not add height', () => {
  const player = createPlayer();
  const control = createPlayer();
  stepPlayer(player, { ...still, jump: true });
  stepPlayer(control, { ...still, jump: true });
  assert.ok(player.y > 0);
  stepPlayer(player, { ...still, jump: true });
  stepPlayer(control, still);
  assert.deepEqual(player, control);
});

test('interpolated rendering moves evenly when frames run an uneven number of steps', () => {
  const player = createPlayer();
  const previous = interpolateState(player, player, 1);
  const rendered = interpolateState(player, player, 1);
  let accumulator = 0;
  let lastZ;
  for (const dt of [0.016, 0.016, 0.011, 0.021, 0.016, 0.013, 0.019, 0.016]) {
    accumulator += dt;
    while (accumulator >= STEP) {
      accumulator -= STEP;
      interpolateState(player, player, 1, previous);
      stepPlayer(player, { x: 0, z: -1, jump: false });
    }
    interpolateState(previous, player, accumulator / STEP, rendered);
    if (lastZ !== undefined) assert.ok(Math.abs(lastZ - rendered.z - SPEED * dt) < 1e-9, `moved ${lastZ - rendered.z} in ${dt}s`);
    lastZ = rendered.z;
  }
});

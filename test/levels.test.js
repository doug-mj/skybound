import assert from 'node:assert/strict';
import test from 'node:test';
import { Box3, Frustum, Matrix4, PerspectiveCamera, Ray, Vector3 } from 'three';
import { createCameraRig, ROTATE_KEYS } from '../src/camera.js';
import { createPlayer, getEnemyAtTime, getGoalIsland, levels, stepPlayer } from '../src/game.js';
import { analyseJump } from './solver.js';

const spire = levels[1];
const drift = levels[2];
const storm = levels[3];

// Solve each level's main route once; several tests reuse the landing states and success rates.
const climbs = new Map();
function climb(level) {
  if (!climbs.has(level)) {
    const states = [createPlayer(level)];
    const rates = [1];
    for (let target = 1; target <= getGoalIsland(levels[level]); target++) {
      const { landed, successRate } = analyseJump(states.at(-1), target);
      assert.ok(landed, `level ${level + 1} island ${target} should be reachable`);
      states.push(landed);
      rates.push(successRate);
    }
    climbs.set(level, { states, rates });
  }
  return climbs.get(level);
}

const timingJumps = level => climb(level).rates.flatMap((rate, target) => (rate < 0.9 ? [target] : []));

test('every level can be completed with real jumps, and the Spire needs well-timed ones', () => {
  for (const [level, { portal }] of levels.entries()) {
    const player = { ...climb(level).states.at(-1) };
    for (let frame = 0; frame < 240 && !player.won; frame++) {
      stepPlayer(player, { x: (portal.x - player.x) * 10, z: (portal.z - player.z) * 10, jump: false });
    }
    assert.ok(player.won, `level ${level + 1} portal should finish the level`);
  }
  assert.ok(timingJumps(1).length >= 4, `timing-sensitive Spire jumps: ${timingJumps(1)}`);
  assert.ok(timingJumps(2).length >= 8, `Jelly Drift jumps that need timing: ${timingJumps(2)}`);
});

test('the Storm Crown main route combines moving islands, jellies, and timing', () => {
  assert.ok(storm.tower && storm.enemies.length >= 10);
  assert.ok(storm.islands.filter(island => island.motion && !island.shortcut).length >= 4);
  assert.ok(timingJumps(3).length >= 6, `Storm Crown jumps that need timing: ${timingJumps(3)}`);
});

test('each Storm Crown shortcut is quicker but harder than the main route it skips', () => {
  const { states, rates } = climb(3);
  for (const { from, via, to } of storm.shortcuts) {
    assert.ok(via.every(index => storm.islands[index].shortcut));
    let player = states[from];
    const shortcutRates = [];
    for (const target of [...via, to]) {
      const { landed, successRate } = analyseJump(player, target);
      assert.ok(landed, `shortcut ${from}→${to} should reach island ${target}`);
      shortcutRates.push(successRate);
      player = landed;
    }
    const skipped = rates.slice(from + 1, to + 1);
    assert.ok(shortcutRates.length <= skipped.length / 2, `shortcut ${from}→${to} jumps: ${shortcutRates.length}`);
    assert.ok(Math.min(...shortcutRates) < Math.min(...skipped),
      `shortcut ${from}→${to} hardest ${Math.min(...shortcutRates)} vs main ${Math.min(...skipped)}`);
  }
});

test('shortcut islands do not count as progress, but the main island they lead to does', () => {
  const ledge = storm.islands.find(island => island.shortcut);
  const player = { ...createPlayer(3), x: ledge.x, z: ledge.z, y: ledge.top + 3, island: null, vy: 0 };
  for (let frame = 0; frame < 120 && player.island === null; frame++) stepPlayer(player, { x: 0, z: 0, jump: false });
  assert.ok(storm.islands[player.island].shortcut);
  assert.equal(player.reached, 0);
  const { to } = storm.shortcuts[0];
  const target = storm.islands[to];
  Object.assign(player, { x: target.x, z: target.z, y: target.top + 3, island: null, vy: 0 });
  for (let frame = 0; frame < 120 && player.island === null; frame++) stepPlayer(player, { x: 0, z: 0, jump: false });
  assert.equal(player.reached, to);
});

test('without its jellies every Jelly Drift jump is easy, so the challenge comes from them', () => {
  const saved = drift.enemies;
  drift.enemies = [];
  try {
    let player = createPlayer(2);
    for (let target = 1; target < drift.islands.length; target++) {
      const { landed, successRate } = analyseJump(player, target);
      assert.ok(successRate >= 0.9, `island ${target} success without jellies: ${successRate}`);
      player = landed;
    }
  } finally {
    drift.enemies = saved;
  }
});

test('touching a sky jelly sends the player back to the Jelly Drift start', () => {
  const enemy = getEnemyAtTime(drift.enemies[0], 0);
  const player = { ...createPlayer(2), x: enemy.x + 1.5, y: enemy.y - 0.7, z: enemy.z, island: null, vy: 0 };
  let result;
  for (let frame = 0; frame < 30 && !result; frame++) result = stepPlayer(player, { x: -1, z: 0, jump: false });
  assert.equal(result, 'hit');
  assert.deepEqual(player, createPlayer(2));
});

test('no sky jelly can reach the player standing at the centre of the start island', () => {
  const player = createPlayer(2);
  for (let frame = 0; frame < 720; frame++) assert.equal(stepPlayer(player, { x: 0, z: 0, jump: false }), null);
});

test('the Spire climbs higher, on smaller platforms, than the Drifting Isles', () => {
  const [isles] = levels;
  const averageRise = ({ islands }) => (islands.at(-1).top - islands[0].top) / (islands.length - 1);
  const smallest = ({ islands }) => Math.min(...islands.map(island => Math.min(island.width, island.depth)));
  assert.ok(averageRise(spire) > averageRise(isles));
  assert.ok(smallest(spire) < 0.5 * smallest(isles));
  assert.ok(spire.islands.at(-1).top > 3 * isles.islands.at(-1).top);
});

test('the Spire spirals more than one full lap around its tower', () => {
  const { islands, tower } = spire;
  let winding = 0;
  for (let index = 1; index < islands.length; index++) {
    const before = Math.atan2(islands[index - 1].x - tower.x, islands[index - 1].z - tower.z);
    const after = Math.atan2(islands[index].x - tower.x, islands[index].z - tower.z);
    winding += Math.atan2(Math.sin(after - before), Math.cos(after - before));
  }
  assert.ok(winding > 2 * Math.PI, `winding: ${winding}`);
});

test('some Spire jumps are hidden from the default view but visible after a Q/E turn', () => {
  const { islands, tower } = spire;
  const towerBox = new Box3(
    new Vector3(tower.x - tower.half, tower.bottom, tower.z - tower.half),
    new Vector3(tower.x + tower.half, tower.top, tower.z + tower.half),
  );
  const canSee = (from, turns, point) => {
    const camera = new PerspectiveCamera(52, 1.5, 0.1, 120);
    const rig = createCameraRig(camera);
    rig.reset(from);
    for (const code of turns) rig.rotate(ROTATE_KEYS[code]);
    rig.advanceRotation(1);
    rig.follow(from, 1, true);
    camera.updateMatrixWorld();
    const frustum = new Frustum().setFromProjectionMatrix(
      new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    if (!frustum.containsPoint(point)) return false;
    const toPoint = point.clone().sub(camera.position);
    const hit = new Ray(camera.position, toPoint.clone().normalize()).intersectBox(towerBox, new Vector3());
    return !hit || hit.distanceTo(camera.position) > toPoint.length();
  };

  let hiddenByDefault = 0;
  for (let index = 0; index < islands.length - 1; index++) {
    const from = { x: islands[index].x, y: islands[index].top, z: islands[index].z };
    const next = islands[index + 1];
    const point = new Vector3(next.x, next.top + 0.1, next.z);
    if (!canSee(from, [], point)) hiddenByDefault++;
    const views = [['KeyQ'], ['KeyE'], ['KeyQ', 'KeyQ']];
    assert.ok(views.some(turns => canSee(from, turns, point)) || canSee(from, [], point),
      `island ${index + 1} should be visible from some camera angle`);
  }
  assert.ok(hiddenByDefault >= 3, `jumps hidden from the default view: ${hiddenByDefault}`);
});

test('the spire is solid: running into it does not pass through', () => {
  const { tower } = spire;
  const player = { ...createPlayer(1), x: tower.x, z: tower.z + tower.half + 1, y: 5, island: null, vy: 0 };
  for (let frame = 0; frame < 30; frame++) {
    stepPlayer(player, { x: 0, z: -1, jump: false });
    assert.ok(player.z - tower.z >= tower.half, `entered the spire at z=${player.z}`);
  }
});

test('falling in the Spire respawns at the Spire start', () => {
  const player = { ...createPlayer(1), x: 20, island: null };
  let result;
  for (let frame = 0; frame < 240 && result !== 'respawn'; frame++) result = stepPlayer(player, { x: 0, z: 0, jump: false });
  assert.equal(result, 'respawn');
  assert.deepEqual(player, createPlayer(1));
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { Frustum, Matrix4, PerspectiveCamera, Vector3 } from 'three';
import { createCameraRig, ROTATE_KEYS } from '../src/camera.js';
import { createPlayer, getEnemyAtTime, getGoalIsland, getIslandAtTime, isShocking, levels, skyProgress, stepPlayer, trunkAt } from '../src/game.js';
import { analyseJump, canCollectCoin, planFastestRun } from '../src/solver.js';

const spire = levels[1];
const drift = levels[2];
const storm = levels[3];

// Solve each level's main route once; several tests reuse the landing states and success rates.
// `shocks: false` solves it with the charged islands switched off.
const climbs = new Map();
function climb(level, { shocks = true } = {}) {
  const key = `${level}:${shocks}`;
  if (!climbs.has(key)) {
    const { islands } = levels[level];
    const saved = islands.map(island => island.shock);
    if (!shocks) for (const island of islands) delete island.shock;
    try {
      const states = [createPlayer(level)];
      const rates = [1];
      for (let target = 1; target <= getGoalIsland(levels[level]); target++) {
        const { landed, successRate } = analyseJump(states.at(-1), target);
        assert.ok(landed, `level ${level + 1} island ${target} should be reachable`);
        states.push(landed);
        rates.push(successRate);
      }
      climbs.set(key, { states, rates });
    } finally {
      for (const [index, shock] of saved.entries()) if (shock) islands[index].shock = shock;
    }
  }
  return climbs.get(key);
}

// Solve each Storm Crown shortcut once, from the main-route landing at its start.
const shortcutClimbs = new Map();
function shortcutClimb({ from, via, to }) {
  if (!shortcutClimbs.has(from)) {
    let player = climb(3).states[from];
    const states = [];
    const rates = [];
    for (const target of [...via, to]) {
      const { landed, successRate } = analyseJump(player, target);
      assert.ok(landed, `shortcut ${from}→${to} should reach island ${target}`);
      states.push(landed);
      rates.push(successRate);
      player = landed;
    }
    shortcutClimbs.set(from, { states, rates });
  }
  return shortcutClimbs.get(from);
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

test('autoplay plans replay to a win on every level, taking Storm Crown shortcuts when faster', () => {
  for (const level of levels.keys()) {
    const plan = planFastestRun(level);
    assert.ok(plan, `level ${level + 1} should have an autoplay plan`);
    const player = createPlayer(level);
    const events = plan.map(input => stepPlayer(player, input)).filter(Boolean);
    assert.deepEqual(events, ['win'], `level ${level + 1} replay events`);
    if (level === 3) assert.ok(plan.length * 0.0083 < climb(3).states.at(-1).time, 'shortcuts should beat the main route');
  }
});

test('the Storm Crown main route combines moving islands, jellies, and timing', () => {
  assert.ok(storm.tower && storm.enemies.length >= 10);
  assert.ok(storm.islands.filter(island => island.motion && !island.shortcut).length >= 4);
  assert.ok(timingJumps(3).length >= 6, `Storm Crown jumps that need timing: ${timingJumps(3)}`);
});

test('each Storm Crown shortcut is quicker but harder than the main route it skips', () => {
  // Charged islands make the main route slower (you wait them out) rather than harder to jump,
  // so compare against how hard its jumps are with the charge off.
  const { rates } = climb(3, { shocks: false });
  for (const shortcut of storm.shortcuts) {
    const { from, via, to } = shortcut;
    assert.ok(via.every(index => storm.islands[index].shortcut));
    const { rates: shortcutRates } = shortcutClimb(shortcut);
    const skipped = rates.slice(from + 1, to + 1);
    assert.ok(shortcutRates.length <= skipped.length / 2, `shortcut ${from}→${to} jumps: ${shortcutRates.length}`);
    assert.ok(Math.min(...shortcutRates) < Math.min(...skipped),
      `shortcut ${from}→${to} hardest ${Math.min(...shortcutRates)} vs main ${Math.min(...skipped)}`);
  }
});

test('charged Storm Crown islands shock on a steady cycle with a long safe window', () => {
  const charged = storm.islands.flatMap((island, index) => (island.shock ? [index] : []));
  assert.ok(charged.length >= 3, `charged islands: ${charged}`);
  for (const index of charged) {
    const island = storm.islands[index];
    assert.ok(!island.shortcut && index > 0 && index < getGoalIsland(storm));
    const { period, duration } = island.shock;
    assert.ok(period - duration >= 1.5, `island ${index} safe window: ${period - duration}s`);
    const live = time => isShocking(island, time);
    for (let time = 0; time < 9; time += 0.05) assert.equal(live(time), live(time + period));
  }
});

test('standing on a charged island while it shocks sends the player back to the start', () => {
  const index = storm.islands.findIndex(island => island.shock);
  const island = storm.islands[index];
  let time = 0;
  while (isShocking(island, time)) time += 0.01;
  const player = { ...createPlayer(3), time, x: island.x, y: island.top, z: island.z, island: index };
  let result = null;
  for (let frame = 0; frame < 4 / 0.0083 && !result; frame++) result = stepPlayer(player, { x: 0, z: 0, jump: false });
  assert.equal(result, 'shock');
  assert.deepEqual(player, createPlayer(3));
});

test('charged islands slow the Storm Crown main route without making it a precision test', () => {
  const charged = climb(3);
  const uncharged = climb(3, { shocks: false });
  assert.ok(charged.states.at(-1).time > uncharged.states.at(-1).time + 1,
    `climb ${charged.states.at(-1).time}s with shocks vs ${uncharged.states.at(-1).time}s without`);
  for (const [index, island] of storm.islands.entries()) {
    if (island.shock) assert.ok(charged.rates[index] >= 0.3, `landing on charged island ${index}: ${charged.rates[index]}`);
  }
});

test('every coin can be collected without dying, and coins between islands need a jump', () => {
  for (const [level, { coins, islands, shortcuts = [] }] of levels.entries()) {
    const goal = getGoalIsland(levels[level]);
    const landings = new Map(climb(level).states.map((state, island) => [island, state]));
    for (const shortcut of shortcuts) {
      for (const [step, state] of shortcutClimb(shortcut).states.entries()) {
        landings.set([...shortcut.via, shortcut.to][step], state);
      }
    }
    const coinIslands = new Set(coins.filter(coin => !coin.between).map(coin => coin.on));
    assert.ok(coins.length >= 5 && coinIslands.size < islands.length, `level ${level + 1} should leave some islands without coins`);
    for (const [index, coin] of coins.entries()) {
      // Coins on the goal island are approached from the island before it, so the portal doesn't end the run first.
      const [from, to] = coin.between ?? [coin.on === goal ? goal - 1 : coin.on, coin.on];
      assert.ok(canCollectCoin(landings.get(from), index, to), `level ${level + 1} coin ${index} should be collectable`);
      if (!coin.between) continue;
      // A standing player's body reaches 1.2 up plus the coin radius; check every island over time.
      for (const island of islands) {
        for (let time = 0; time < 7; time += 0.05) {
          const { x, z, top, width, depth } = getIslandAtTime(island, time);
          const gap = Math.hypot(Math.max(0, Math.abs(coin.x - x) - width / 2 - 0.24),
            Math.max(0, Math.abs(coin.z - z) - depth / 2 - 0.24), Math.max(0, coin.y - top - 1.2));
          assert.ok(coin.y < top || gap > 0.7, `level ${level + 1} coin ${index} can be reached without jumping`);
        }
      }
    }
    assert.ok(coins.some(coin => coin.between) && coins.some(coin => !coin.between && coin.y > 1),
      `level ${level + 1} should mix mid-jump and off-edge coins`);
  }
});

test('the Storm Crown has coins on its main route and on every shortcut', () => {
  const onIsland = coin => coin.on ?? coin.between[1];
  for (const { from, via, to } of storm.shortcuts) {
    assert.ok(storm.coins.some(coin => via.includes(onIsland(coin))), `shortcut ${from}→${to} coins`);
    const skipped = Array.from({ length: to - from - 1 }, (_, index) => from + 1 + index);
    assert.ok(storm.coins.some(coin => skipped.includes(onIsland(coin))), `main route ${from}→${to} coins`);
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
  // Distance along a ray to where it first enters the trunk, or null if it misses.
  const hitTrunk = (origin, direction, length) => {
    for (let t = 0; t < length; t += 0.05) {
      const y = origin.y + direction.y * t;
      if (y < tower.bottom || y > tower.top) continue;
      const trunk = trunkAt(tower, y);
      if (Math.hypot(origin.x + direction.x * t - trunk.x, origin.z + direction.z * t - trunk.z) < trunk.radius) return t;
    }
    return null;
  };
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
    return hitTrunk(camera.position, toPoint.clone().normalize(), toPoint.length()) === null;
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

test('the tree trunk is solid: running into it does not pass through', () => {
  const { tower } = spire;
  // Straight in, and diagonally where a square column's corner would have been.
  for (const [dirX, dirZ] of [[0, -1], [-Math.SQRT1_2, -Math.SQRT1_2]]) {
    const trunk = trunkAt(tower, 5.6);
    const start = trunk.radius + 1;
    const player = { ...createPlayer(1), x: trunk.x - dirX * start, z: trunk.z - dirZ * start, y: 5, island: null, vy: 0 };
    for (let frame = 0; frame < 30; frame++) {
      stepPlayer(player, { x: dirX, z: dirZ, jump: false });
      const at = trunkAt(tower, player.y + 0.6);
      assert.ok(Math.hypot(player.x - at.x, player.z - at.z) >= at.radius, `entered the trunk at ${player.x}, ${player.z}`);
    }
    const at = trunkAt(tower, player.y + 0.6);
    assert.ok(Math.hypot(player.x - at.x, player.z - at.z) < at.radius + 0.3, 'stopped well short of the bark');
  }
});

test('the trunks taper and sway, yet stay clear of every island', () => {
  for (const { tower, islands } of levels.filter(level => level.tower)) {
    assert.ok(trunkAt(tower, tower.bottom).radius > 1.4 * trunkAt(tower, tower.top).radius, 'wider at the roots than the crown');
    const centres = [tower.bottom, 0, 10, 20, tower.top].map(y => trunkAt(tower, y));
    assert.ok(centres.some(({ x, z }) => Math.hypot(x - tower.x, z - tower.z) > 0.2), 'the trunk is not dead straight');
    for (const island of islands.filter(({ stump }) => !stump)) {
      const { x = 0, y = 0, z = 0 } = island.motion ?? {};
      for (let height = island.top - Math.abs(y) - 0.3; height <= island.top + Math.abs(y) + 2.3; height += 0.1) {
        if (height > tower.top) continue;
        const trunk = trunkAt(tower, height);
        const gap = Math.hypot(Math.max(0, Math.abs(island.x - trunk.x) - island.width / 2 - Math.abs(x)),
          Math.max(0, Math.abs(island.z - trunk.z) - island.depth / 2 - Math.abs(z))) - trunk.radius;
        assert.ok(gap >= 0.5, `trunk within ${gap.toFixed(2)} of an island at y=${height.toFixed(1)}`);
      }
    }
  }
});

test('the Storm Crown ends on the burning tree\'s flat top, reached by jumping up from the last island', () => {
  const goal = getGoalIsland(storm);
  const summit = storm.islands[goal];
  assert.ok(summit.stump && summit.top === storm.tower.top);
  const trunk = trunkAt(storm.tower, storm.tower.top);
  assert.ok(Math.hypot(storm.portal.x - trunk.x, storm.portal.z - trunk.z) < 0.1, 'portal stands at the middle of the trunk');
  // The standable square stays inside the round top.
  assert.ok(Math.hypot(summit.width, summit.depth) / 2 <= trunk.radius);
  // Standing still on the top, the trunk does not shove the player off.
  const player = { ...createPlayer(3), x: summit.x + 0.5, y: summit.top, z: summit.z, island: goal };
  for (let frame = 0; frame < 60; frame++) stepPlayer(player, { x: 0, z: 0, jump: false });
  assert.equal(player.island, goal);
  assert.equal(player.x, summit.x + 0.5);
});

test('the Jelly Drift sets off from the great tree\'s crown toward the burning tree', () => {
  const [start] = drift.islands;
  assert.equal(drift.tower.kind, 'tree');
  assert.ok(Math.abs(drift.tower.top - start.top) < 3, 'the start island sits up in the canopy');
  const [burning] = drift.scenery;
  assert.equal(burning.kind, 'deadTree');
  const toPortal = Math.hypot(drift.portal.x - start.x, drift.portal.z - start.z);
  assert.ok(Math.hypot(burning.x - start.x, burning.z - start.z) > toPortal, 'the burning tree waits beyond the portal');
  assert.ok(drift.skyEnd?.storm, 'the sky turns stormy toward the end');
});

test('the Spire\'s sky turns to the Jelly Drift\'s dusk as you climb', () => {
  assert.deepEqual(spire.skyEnd, drift.sky);
  const [start] = spire.islands;
  const at = y => skyProgress(spire, { x: start.x, y, z: start.z });
  assert.equal(at(start.top), 0);
  assert.ok(at((start.top + spire.portal.top) / 2) > 0.5);
  assert.equal(at(spire.portal.top), 1);
});

test('falling in the Spire respawns at the Spire start', () => {
  const player = { ...createPlayer(1), x: 20, island: null };
  let result;
  for (let frame = 0; frame < 240 && result !== 'respawn'; frame++) result = stepPlayer(player, { x: 0, z: 0, jump: false });
  assert.equal(result, 'respawn');
  assert.deepEqual(player, createPlayer(1));
});

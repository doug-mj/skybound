import { createPlayer, getCoinAtTime, getGoalIsland, getIslandAtTime, levels, SPEED, STEP, stepPlayer } from './game.js';

const failed = event => event === 'respawn' || event === 'hit' || event === 'shock';

export const JUMP_DISTANCES = [1.5, 2, 2.5, 3, 3.5, 4, Infinity];

// Run toward the next island and jump once within `jumpDistance` of its centre,
// or on the last frame before walking off the current edge. Pass `inputs` to record every frame's input.
export function attemptJump(start, target, wait, jumpDistance, inputs = null) {
  const player = { ...start };
  const { islands } = levels[player.level];
  const from = player.island;
  const step = input => {
    inputs?.push(input);
    return stepPlayer(player, input);
  };
  for (let frame = 0; frame < wait; frame++) {
    if (failed(step({ x: 0, z: 0, jump: false }))) return null;
  }
  if (player.island !== from) return null;
  for (let frame = 0; frame < 240; frame++) {
    const goal = getIslandAtTime(islands[target], player.time + STEP);
    const input = { x: (goal.x - player.x) / (SPEED * STEP), z: (goal.z - player.z) / (SPEED * STEP), jump: false };
    if (player.island === from) {
      const preview = { ...player };
      stepPlayer(preview, input);
      input.jump = preview.island !== from || Math.hypot(goal.x - player.x, goal.z - player.z) <= jumpDistance;
    }
    const event = step(input);
    if (failed(event)) return null;
    if (player.island === target) {
      // Settle onto the island so the next attempt starts from solid footing.
      for (let settle = 0; settle < 60; settle++) {
        const here = getIslandAtTime(islands[target], player.time + STEP);
        const settled = step({ x: (here.x - player.x) / (SPEED * STEP), z: (here.z - player.z) / (SPEED * STEP), jump: false });
        if (failed(settled) || player.island !== target) return null;
      }
      return player;
    }
    if (player.island !== null && player.island !== from) return null;
  }
  return null;
}

export function waitFrames(level, from, target) {
  const { islands, enemies = [] } = levels[level];
  const periods = [islands[from], islands[target], ...enemies]
    .flatMap(({ motion, path, shock }) => [(motion ?? path)?.period ?? 0, shock?.period ?? 0]);
  return Math.round(Math.max(1, ...periods) / STEP);
}

export function analyseJump(start, target) {
  const total = waitFrames(start.level, start.island, target);
  let first = null;
  let successes = 0;
  let tries = 0;
  for (let wait = 0; wait < total; wait += 6) {
    tries++;
    const landed = JUMP_DISTANCES.map(distance => attemptJump(start, target, wait, distance)).find(Boolean);
    if (landed) {
      successes++;
      first ??= landed;
    }
  }
  return { landed: first, successRate: successes / tries };
}

// The islands a level's route visits, optionally swapping in every shortcut (`true`) or those
// starting from the listed islands.
export function routeTargets(level, { shortcuts = false } = {}) {
  const { shortcuts: paths = [] } = levels[level];
  const targets = [];
  for (let island = 1; island <= getGoalIsland(levels[level]); island++) {
    const path = shortcuts && paths.find(({ from }) => from === island - 1 && (shortcuts === true || shortcuts.includes(from)));
    if (path) {
      targets.push(...path.via, path.to);
      island = path.to;
    } else {
      targets.push(island);
    }
  }
  return targets;
}

// Earliest successful jump timings, so planning can back up and try a later one if needed.
function jumpOptions(start, target, limit = 3) {
  const options = [];
  const total = waitFrames(start.level, start.island, target);
  for (let wait = 0; wait < total && options.length < limit; wait += 6) {
    const distance = JUMP_DISTANCES.find(jumpDistance => attemptJump(start, target, wait, jumpDistance));
    if (distance !== undefined) options.push({ wait, distance });
  }
  return options;
}

function walkToPortal(start, inputs) {
  const player = { ...start };
  const { portal } = levels[player.level];
  for (let frame = 0; frame < 240 && !player.won; frame++) {
    const input = { x: (portal.x - player.x) * 10, z: (portal.z - player.z) * 10, jump: false };
    inputs.push(input);
    if (failed(stepPlayer(player, input))) return false;
  }
  return player.won;
}

// Plans a full run from the level start to the portal and returns every frame's input, or null.
export function planRun(level, targets = routeTargets(level)) {
  const solve = (start, index) => {
    if (index === targets.length) {
      const inputs = [];
      return walkToPortal(start, inputs) ? inputs : null;
    }
    for (const { wait, distance } of jumpOptions(start, targets[index])) {
      const inputs = [];
      const landed = attemptJump(start, targets[index], wait, distance, inputs);
      const rest = landed && solve(landed, index + 1);
      if (rest) return inputs.concat(rest);
    }
    return null;
  };
  return solve(createPlayer(level), 0);
}

// The fastest plan among the main route and the all-shortcuts route.
export function planFastestRun(level) {
  const routes = [routeTargets(level), routeTargets(level, { shortcuts: true })];
  const plans = routes.map(targets => planRun(level, targets)).filter(Boolean);
  return plans.sort((a, b) => a.length - b.length)[0] ?? null;
}

// Tries to collect coin `index` from a landed state: wait, run at the coin (jumping once within
// `jumpDistance` if it hangs in the air), then steer for island `to` once it is collected.
// Succeeds when the player is standing safely on an island with the coin in hand.
export function attemptCoin(start, index, to, wait, jumpDistance) {
  const player = { ...start };
  const { level } = player;
  const { islands, coins } = levels[level];
  const bit = 1 << index;
  for (let frame = 0; frame < wait; frame++) {
    if (failed(stepPlayer(player, { x: 0, z: 0, jump: false }))) return null;
  }
  let jumped = false;
  for (let frame = 0; frame < 360; frame++) {
    const collected = player.coins & bit;
    if (collected && player.island !== null) return player;
    const goal = collected
      ? { ...getIslandAtTime(islands[to], player.time + STEP), y: -Infinity }
      : getCoinAtTime(level, coins[index], player.time + STEP);
    const input = { x: (goal.x - player.x) / (SPEED * STEP), z: (goal.z - player.z) / (SPEED * STEP), jump: false };
    if (!collected && !jumped && player.island !== null && goal.y - player.y > 1.5) {
      const preview = { ...player };
      stepPlayer(preview, input);
      input.jump = preview.island === null || Math.hypot(goal.x - player.x, goal.z - player.z) <= jumpDistance;
      jumped = input.jump;
    }
    if (failed(stepPlayer(player, input))) return null;
  }
  return null;
}

// Whether any wait offset over a full cycle collects the coin from `start` and lands safely.
export function canCollectCoin(start, index, to) {
  const { islands, enemies = [] } = levels[start.level];
  const periods = [islands[start.island], islands[to], ...enemies]
    .flatMap(({ motion, path, shock }) => [(motion ?? path)?.period ?? 0, shock?.period ?? 0]);
  const total = Math.round(Math.max(1, ...periods) / STEP);
  for (let wait = 0; wait < total; wait += 6) {
    if (JUMP_DISTANCES.some(distance => attemptCoin(start, index, to, wait, distance))) return true;
  }
  return false;
}

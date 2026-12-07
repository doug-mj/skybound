import { getIslandAtTime, levels, SPEED, STEP, stepPlayer } from '../src/game.js';

const failed = event => event === 'respawn' || event === 'hit';

export const JUMP_DISTANCES = [1.5, 2, 2.5, 3, 3.5, 4, Infinity];

// Run toward the next island and jump once within `jumpDistance` of its centre,
// or on the last frame before walking off the current edge.
export function attemptJump(start, target, wait, jumpDistance) {
  const player = { ...start };
  const { islands } = levels[player.level];
  const from = player.island;
  for (let frame = 0; frame < wait; frame++) {
    if (failed(stepPlayer(player, { x: 0, z: 0, jump: false }))) return null;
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
    const event = stepPlayer(player, input);
    if (failed(event)) return null;
    if (player.island === target) {
      // Settle onto the island so the next attempt starts from solid footing.
      for (let settle = 0; settle < 60; settle++) {
        const here = getIslandAtTime(islands[target], player.time + STEP);
        const settled = stepPlayer(player, { x: (here.x - player.x) / (SPEED * STEP), z: (here.z - player.z) / (SPEED * STEP), jump: false });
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
  const periods = [islands[from], islands[target], ...enemies].map(({ motion, path }) => (motion ?? path)?.period ?? 0);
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

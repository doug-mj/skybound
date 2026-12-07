export const STEP = 1 / 120;
export const SPEED = 7;
const GRAVITY = 48;
const JUMP_SPEED = 15;
const FOOT_RADIUS = 0.24;
const FALL_LIMIT = -10;
// The player's body is treated as a vertical capsule for enemy contact.
const BODY_RADIUS = 0.3;
const BODY_BOTTOM = 0.25;
const BODY_TOP = 1.2;
export const COIN_RADIUS = 0.4;
// Charged islands flicker for this many seconds before they shock.
const SHOCK_WARNING = 0.6;

function ring(angle, radius) {
  const radians = angle * Math.PI / 180;
  return { x: Math.round(Math.sin(radians) * radius * 100) / 100, z: Math.round(Math.cos(radians) * radius * 100) / 100 };
}

export const levels = [
  {
    name: 'The Drifting Isles',
    islands: [
      { x: 0, z: 2, top: 0, width: 6.4, depth: 6, color: 0x93db91 },
      { x: 0, z: -3.4, top: 1.4, width: 4.4, depth: 4, color: 0x71d4ae,
        motion: { x: 0.6, y: 0.2, period: 5, phase: 0 } },
      { x: 2.1, z: -7.8, top: 2.85, width: 4, depth: 4.1, color: 0xbadf84,
        motion: { x: 0.7, y: 0.25, period: 6, phase: 1.2 } },
      { x: 0, z: -12.3, top: 4.3, width: 4.2, depth: 4.2, color: 0xffca7b,
        motion: { x: 0.65, y: 0.2, period: 5.5, phase: 2.4 } },
      { x: -1.9, z: -16.8, top: 5.8, width: 4.4, depth: 4.2, color: 0xe9a4ae,
        motion: { x: 0.7, y: 0.25, period: 6.5, phase: 3.6 } },
      { x: 0, z: -22, top: 7.3, width: 6.2, depth: 5.5, color: 0x9dd6aa },
    ],
    // Coins either ride an island (`on`, with x/y/z offsets from its centre and surface) or hang at a
    // fixed point between two islands (`between` names the jump they sit on, for the tests).
    coins: [
      { on: 0, x: -2.2, y: 0.7, z: 0.8 },
      { x: 0, y: 3.6, z: -1.2, between: [0, 1] },
      { on: 2, x: 1.4, y: 0.7, z: 1.4 },
      { on: 3, x: -2.9, y: 1.8, z: 0 },
      { x: -1, y: 8, z: -14.6, between: [3, 4] },
      { on: 5, x: 2.4, y: 0.7, z: 1.8 },
    ],
    portal: { x: 0, z: -23.4, top: 7.3, facing: 0 },
  },
  {
    name: 'The Spire',
    intro: {
      title: 'The Spire awaits.',
      description: 'Islands spiral up around a stone spire. Press Q or E to turn the camera and find the way.',
      play: 'Climb the Spire →',
    },
    // Islands spiral counter-clockwise (seen from above) around a solid spire, so the
    // default camera loses sight of the route behind the spire and on the way back.
    tower: { x: 0, z: 0, half: 1.4, bottom: -8, top: 31 },
    islands: [
      { x: 0, z: 6.4, top: 0, width: 5, depth: 3.4, color: 0x93db91 },
      { ...ring(45, 4.6), top: 1.5, width: 2, depth: 2, color: 0x71d4ae },
      { ...ring(90, 4.6), top: 3, width: 1.9, depth: 1.9, color: 0xbadf84 },
      { ...ring(135, 4.6), top: 4.5, width: 1.8, depth: 1.8, color: 0xffca7b,
        motion: { x: 0.6, period: 4, phase: 0 } },
      { ...ring(180, 4.6), top: 6, width: 2.2, depth: 2, color: 0xe9a4ae },
      { ...ring(225, 4.8), top: 7.7, width: 1.7, depth: 1.7, color: 0x9dd6aa },
      { ...ring(270, 4.8), top: 9.4, width: 1.7, depth: 1.7, color: 0x71d4ae,
        motion: { z: 0.7, period: 3.6, phase: 1 } },
      { ...ring(315, 4.8), top: 11.1, width: 1.7, depth: 1.7, color: 0xbadf84 },
      { ...ring(360, 5.2), top: 12.9, width: 2, depth: 1.8, color: 0xffca7b },
      { ...ring(45, 5.2), top: 14.8, width: 1.5, depth: 1.5, color: 0xe9a4ae,
        motion: { z: 0.8, period: 3.2, phase: 0 } },
      { ...ring(90, 5.2), top: 16.6, width: 1.6, depth: 1.6, color: 0x9dd6aa,
        motion: { y: 0.9, period: 3, phase: 0 } },
      { ...ring(135, 5.2), top: 18.4, width: 1.4, depth: 1.4, color: 0x71d4ae },
      { ...ring(180, 5.2), top: 20.2, width: 1.5, depth: 1.5, color: 0xbadf84,
        motion: { x: 1.1, period: 3.4, phase: 0.5 } },
      { x: -5, z: -4.5, top: 21.2, width: 1.4, depth: 1.4, color: 0xffca7b },
      { x: -5.4, z: -0.6, top: 23, width: 1.4, depth: 1.4, color: 0xe9a4ae,
        motion: { z: 0.9, y: 0.35, period: 3, phase: 2 } },
      { ...ring(315, 5.6), top: 24.9, width: 1.4, depth: 1.4, color: 0x9dd6aa },
      { x: 0.6, z: 6, top: 26.8, width: 3.6, depth: 2.8, color: 0xffca7b },
    ],
    coins: [
      { on: 0, x: -1.6, y: 0.7, z: 0.8 },
      { ...ring(112.5, 4.3), y: 6.3, between: [2, 3] },
      { ...ring(202.5, 4.4), y: 9.4, between: [4, 5] },
      { on: 8, x: 0, y: 1.8, z: 1.7 },
      { ...ring(112.5, 4.85), y: 19.4, between: [10, 11] },
      { on: 13, x: -0.4, y: 0.7, z: -0.4 },
      { x: -1.7, y: 28.8, z: 5, between: [15, 16] },
      { on: 16, x: -1.3, y: 0.7, z: -0.9 },
    ],
    portal: { x: 1.4, z: 6, top: 26.8, facing: Math.PI / 2 },
  },
  {
    name: 'The Jelly Drift',
    intro: {
      title: 'Dusk falls.',
      description: 'Glowing sky jellies patrol the islands ahead. One touch sends you back to the start.',
      play: 'Into the dusk →',
    },
    sky: { background: 0xd98f86, hemisphere: [0xffc59a, 0x4b3a6e], sun: 0xffa865, clouds: 0xf6c1b0 },
    // Islands zigzag left and right as they climb, so most jumps are sideways across the view.
    islands: [
      { x: 0, z: 2, top: 0, width: 5, depth: 4, color: 0xf2a679 },
      { x: -3, z: -2.2, top: 1.4, width: 2, depth: 2, color: 0xe58fa0 },
      { x: -3.4, z: -6, top: 2.9, width: 1.8, depth: 1.8, color: 0xc79be0,
        motion: { x: 0.8, period: 3.6, phase: 0 } },
      { x: 0.4, z: -7.6, top: 4.5, width: 2, depth: 1.8, color: 0xffc46b },
      { x: 4.2, z: -8, top: 5.9, width: 1.8, depth: 1.8, color: 0x9fb0e8,
        motion: { y: 0.6, period: 3.2, phase: 1 } },
      { x: 4.4, z: -11.8, top: 7.5, width: 2.2, depth: 2.2, color: 0xf2a679 },
      { x: 0.8, z: -13.6, top: 9, width: 1.6, depth: 1.6, color: 0xe58fa0,
        motion: { z: 0.8, period: 3.4, phase: 2 } },
      { x: -2.8, z: -14.2, top: 10.5, width: 1.7, depth: 1.7, color: 0xc79be0 },
      { x: -3, z: -18, top: 12.1, width: 2.2, depth: 2.2, color: 0xffc46b },
      { x: 0.6, z: -19.8, top: 13.6, width: 1.5, depth: 1.5, color: 0x9fb0e8,
        motion: { x: 0.9, period: 3, phase: 0.5 } },
      { x: 4.2, z: -20.4, top: 15.2, width: 1.6, depth: 1.6, color: 0xf2a679 },
      { x: 4, z: -24.2, top: 16.6, width: 1.6, depth: 1.6, color: 0xe58fa0,
        motion: { y: 0.6, period: 2.8, phase: 0 } },
      { x: 0.4, z: -26, top: 18.1, width: 1.5, depth: 1.5, color: 0xc79be0 },
      { x: -3.4, z: -28.6, top: 19.6, width: 3.6, depth: 3, color: 0xffc46b },
    ],
    // Patrols sweep across gaps (sin on x/z), bob through jump arcs (sin on y), or circle islands (orbit).
    enemies: [
      { x: -1.5, y: 1.9, z: -0.6, radius: 0.5, path: { x: 1.6, period: 3.2, phase: 0 } },
      { x: -3.2, y: 3, z: -4.1, radius: 0.5, path: { y: 1.2, period: 2.6, phase: 0 } },
      { x: -1.5, y: 4.6, z: -6.8, radius: 0.5, path: { z: 1.2, period: 3, phase: 1 } },
      { x: 4.4, y: 8.2, z: -11.8, radius: 0.5, path: { x: 1.2, z: 1.2, y: 0.15, period: 3.4, phase: 0, orbit: true } },
      { x: -1, y: 10.7, z: -13.9, radius: 0.5, path: { x: 1.3, period: 2.8, phase: 2 } },
      { x: -3, y: 12.8, z: -18, radius: 0.5, path: { x: -1.2, z: 1.2, y: 0.15, period: 3.6, phase: 1, orbit: true } },
      { x: -1.2, y: 13.8, z: -19, radius: 0.5, path: { y: 1.3, period: 2.4, phase: 0.6 } },
      { x: 2.4, y: 15.6, z: -20.1, radius: 0.5, path: { z: 1.3, period: 3.2, phase: 0 } },
      { x: 2.2, y: 17.8, z: -25.1, radius: 0.5, path: { y: 1.2, period: 2.6, phase: 2.5 } },
      { x: -3.4, y: 20.4, z: -28.6, radius: 0.5, path: { x: 1.6, z: 1.6, y: 0.2, period: 5, phase: 3, orbit: true } },
    ],
    coins: [
      { on: 0, x: 1.8, y: 0.7, z: 1.2 },
      { x: -3.2, y: 4.8, z: -4.1, between: [1, 2] },
      { on: 3, x: 0, y: 1.8, z: -1.7 },
      { x: 2.6, y: 10.3, z: -12.7, between: [5, 6] },
      { on: 7, x: -0.5, y: 0.7, z: 0.5 },
      { x: -1.2, y: 15.6, z: -18.9, between: [8, 9] },
      { on: 10, x: 1.6, y: 1.8, z: 0 },
      { on: 13, x: 1.2, y: 0.7, z: 0.9 },
    ],
    portal: { x: -3.4, z: -29.6, top: 19.6, facing: 0 },
  },
  {
    name: 'The Storm Crown',
    intro: {
      title: 'The storm breaks.',
      description: 'The last climb. Spiral around the Crown, or gamble on the glowing violet shortcuts: faster, but far more dangerous.',
      play: 'Face the storm →',
    },
    sky: { background: 0x1b2131, hemisphere: [0x7484b0, 0x0f121d], sun: 0x9fb2e8, clouds: 0x343c52, fog: [14, 60], storm: true },
    tower: { x: 0, z: 0, half: 1.6, bottom: -10, top: 36, color: 0x2a2f45, trim: 0x3d3658 },
    // The main route (islands 0–19) spirals about two and a half laps. Violet shortcut islands
    // (flagged `shortcut`) climb a whole lap straight up the outside on storm lifts.
    islands: [
      { x: 0, z: 7, top: 0, width: 5, depth: 3.4, color: 0x6f8f8a },
      { ...ring(45, 5), top: 1.5, width: 2, depth: 2, color: 0x5d7488 },
      { ...ring(90, 5), top: 3, width: 1.8, depth: 1.8, color: 0x7b6f8f },
      { ...ring(135, 5), top: 4.5, width: 1.7, depth: 1.7, color: 0x5d7488 },
      { ...ring(180, 5), top: 6, width: 2, depth: 2, color: 0x6f8f8a },
      { ...ring(225, 5), top: 7.6, width: 1.6, depth: 1.6, color: 0x7b6f8f,
        motion: { x: 0.6, period: 4, phase: 0 } },
      { ...ring(270, 5), top: 9.2, width: 1.6, depth: 1.6, color: 0x5d7488 },
      { ...ring(315, 5), top: 10.8, width: 1.6, depth: 1.6, color: 0x6f8f8a,
        motion: { z: 0.7, period: 3.6, phase: 1 } },
      { ...ring(360, 5.2), top: 12.4, width: 2.2, depth: 2, color: 0x7b6f8f },
      { ...ring(45, 5.2), top: 14, width: 1.5, depth: 1.5, color: 0x5d7488 },
      { ...ring(90, 5.2), top: 15.6, width: 1.6, depth: 1.6, color: 0x6f8f8a,
        motion: { y: 0.8, period: 3, phase: 0 } },
      { ...ring(135, 5.2), top: 17.2, width: 1.5, depth: 1.5, color: 0x7b6f8f },
      { ...ring(180, 5.2), top: 18.8, width: 2, depth: 2, color: 0x5d7488 },
      { ...ring(225, 5.4), top: 20.4, width: 1.5, depth: 1.5, color: 0x6f8f8a,
        motion: { x: 0.9, period: 3.2, phase: 0.5 } },
      { ...ring(270, 5.4), top: 22, width: 1.4, depth: 1.4, color: 0x7b6f8f },
      { ...ring(315, 5.4), top: 23.6, width: 1.4, depth: 1.4, color: 0x5d7488,
        motion: { z: 0.9, period: 3, phase: 2 } },
      { ...ring(360, 5.6), top: 25.2, width: 2, depth: 2, color: 0x6f8f8a },
      { ...ring(45, 5.6), top: 26.8, width: 1.4, depth: 1.4, color: 0x7b6f8f },
      { ...ring(90, 5.6), top: 28.4, width: 1.4, depth: 1.4, color: 0x5d7488 },
      { ...ring(135, 5.8), top: 30, width: 3.4, depth: 3.4, color: 0x8a7f9c },
      // Shortcut A: island 2 → 10.
      { ...ring(72, 8.2), top: 6.2, width: 1.3, depth: 1.3, color: 0x7a5cff, shortcut: true,
        motion: { y: 2.6, period: 3.4, phase: 0 } },
      { ...ring(98, 8.4), top: 10.1, width: 1.1, depth: 1.1, color: 0x7a5cff, shortcut: true,
        motion: { z: 0.7, period: 2.2, phase: 0 } },
      { ...ring(115, 7.8), top: 13.2, width: 1.2, depth: 1.2, color: 0x7a5cff, shortcut: true,
        motion: { y: 1.6, period: 3, phase: 1 } },
      // Shortcut C: island 4 → 12.
      { ...ring(195, 8.2), top: 9, width: 1.2, depth: 1.2, color: 0x7a5cff, shortcut: true,
        motion: { y: 2.4, period: 3, phase: 0 } },
      { ...ring(178, 8.6), top: 12.7, width: 1.1, depth: 1.1, color: 0x7a5cff, shortcut: true },
      { ...ring(200, 8), top: 16, width: 1.2, depth: 1.2, color: 0x7a5cff, shortcut: true,
        motion: { y: 1.8, period: 2.6, phase: 2 } },
      // Shortcut B: island 11 → the summit.
      { ...ring(120, 8.2), top: 20.2, width: 1.2, depth: 1.2, color: 0x7a5cff, shortcut: true,
        motion: { y: 2.4, period: 3.2, phase: 0 } },
      { ...ring(145, 9), top: 24.4, width: 1, depth: 1, color: 0x7a5cff, shortcut: true,
        motion: { x: 0.8, period: 2.2, phase: 1 } },
      { ...ring(160, 8.4), top: 27, width: 1.2, depth: 1.2, color: 0x7a5cff, shortcut: true,
        motion: { y: 1.8, period: 2.6, phase: 0 } },
    ],
    shortcuts: [
      { from: 2, via: [20, 21, 22], to: 10 },
      { from: 4, via: [23, 24, 25], to: 12 },
      { from: 11, via: [26, 27, 28], to: 19 },
    ],
    enemies: [
      { x: 4.6, y: 6, z: -1.8, radius: 0.5, path: { y: 1.4, period: 3, phase: 0 } },
      { x: 0, y: 13.2, z: 5.2, radius: 0.5, path: { x: 1.3, z: 1.3, y: 0.15, period: 3.6, phase: 0, orbit: true } },
      { x: 4.6, y: 16.3, z: 1.9, radius: 0.5, path: { x: 1.4, period: 3, phase: 1 } },
      { x: -4.8, y: 22.8, z: -1.9, radius: 0.5, path: { y: 1.2, period: 2.4, phase: 2 } },
      { x: 0, y: 26, z: 5.6, radius: 0.5, path: { x: -1.2, z: 1.2, y: 0.15, period: 3.4, phase: 1, orbit: true } },
      { x: 5.1, y: 30.4, z: 2, radius: 0.5, path: { z: 1.4, period: 3, phase: 0 } },
      { x: 7.7, y: 11.6, z: -2.2, radius: 0.5, path: { x: 1.3, period: 3, phase: 0 } },
      { x: 6.2, y: 15, z: -1.8, radius: 0.5, path: { z: 0.9, period: 3, phase: 1 } },
      { x: -1.2, y: 14.2, z: -8.05, radius: 0.5, path: { z: 0.9, period: 2.4, phase: 0 } },
      { x: -1.4, y: 18.8, z: -6.4, radius: 0.5, path: { y: 1.2, period: 2.2, phase: 1 } },
      { x: 6.1, y: 23.6, z: -5.7, radius: 0.5, path: { y: 1.3, period: 2.4, phase: 2 } },
      { x: 3.4, y: 29.6, z: -6, radius: 0.5, path: { x: 1.2, period: 2.6, phase: 0 } },
    ],
    // Coins sit on both the main route and the shortcuts, so collecting them all means climbing twice.
    coins: [
      { on: 0, x: -1.8, y: 0.7, z: 0.9 },
      { ...ring(157.5, 4.6), y: 7.8, between: [3, 4] },
      { on: 6, x: -0.5, y: 0.7, z: 0.5 },
      { on: 8, x: 0, y: 1.8, z: 1.9 },
      { ...ring(247.5, 5), y: 23.2, between: [13, 14] },
      { on: 16, x: 0.6, y: 0.7, z: -0.5 },
      { on: 19, x: -1.2, y: 0.7, z: 1.2 },
      { ...ring(85, 8.3), y: 12, between: [20, 21] },
      { on: 22, x: 1.09, y: 1.8, z: -0.51 },
      { ...ring(189, 8.2), y: 13.8, between: [23, 24] },
      { on: 25, x: 0.3, y: 0.7, z: 0.3 },
      { ...ring(132, 8.6), y: 25, between: [26, 27] },
      { on: 28, x: 0.3, y: 0.7, z: -0.3 },
    ],
    portal: { x: 3.96, z: -3.96, top: 30, facing: -Math.PI / 4 },
  },
];

// Storm-charged main-route islands: on a fixed cycle they arc with electricity for `duration`
// seconds out of every `period`, starting `offset` seconds into the run.
const STORM_SHOCKS = { 6: 1, 9: 2, 12: 0, 16: 1.5 };
for (const [index, offset] of Object.entries(STORM_SHOCKS)) {
  levels[3].islands[index].shock = { period: 3, duration: 1, offset };
}

export function getIslandAtTime(island, time) {
  if (!island.motion) return island;
  const { x = 0, y = 0, z = 0, period, phase } = island.motion;
  const angle = time * Math.PI * 2 / period + phase;
  return {
    ...island,
    x: island.x + Math.sin(angle) * x,
    z: island.z + Math.sin(angle) * z,
    top: island.top + Math.sin(angle + Math.PI / 2) * y,
  };
}

export function getEnemyAtTime(enemy, time) {
  const { x = 0, y = 0, z = 0, period, phase = 0, orbit = false } = enemy.path;
  const angle = time * Math.PI * 2 / period + phase;
  return {
    ...enemy,
    x: enemy.x + Math.sin(angle) * x,
    y: enemy.y + Math.sin(orbit ? angle * 2 : angle) * y,
    z: enemy.z + (orbit ? Math.cos(angle) : Math.sin(angle)) * z,
  };
}

// Seconds into the island's shock cycle; the shock is live for the first `duration` seconds.
function shockPhase({ period, duration, offset = 0 }, time) {
  return (((time - offset) % period) + period) % period;
}

export function isShocking(island, time) {
  return Boolean(island.shock) && shockPhase(island.shock, time) < island.shock.duration;
}

// 0 when idle, rising to 1 over the last `warning` seconds before the shock turns on.
export function shockWarning(island, time, warning = SHOCK_WARNING) {
  if (!island.shock) return 0;
  const untilShock = island.shock.period - shockPhase(island.shock, time);
  return untilShock < warning ? 1 - untilShock / warning : 0;
}

function touchesBody(player, { x, y, z }, radius) {
  const bodyY = Math.min(Math.max(y, player.y + BODY_BOTTOM), player.y + BODY_TOP);
  return Math.hypot(x - player.x, y - bodyY, z - player.z) < radius + BODY_RADIUS;
}

export function touchesEnemy(player, enemy) {
  return touchesBody(player, enemy, enemy.radius);
}

export function getCoinAtTime(level, coin, time) {
  if (coin.on === undefined) return coin;
  const island = getIslandAtTime(levels[level].islands[coin.on], time);
  return { ...coin, x: island.x + coin.x, y: island.top + coin.y, z: island.z + coin.z };
}

export const countCoins = mask => {
  let count = 0;
  for (let bits = mask; bits; bits &= bits - 1) count++;
  return count;
};

// The portal stands on the last main-route island; shortcut islands are listed after it.
export function getGoalIsland({ islands }) {
  return islands.findLastIndex(island => !island.shortcut);
}

export function createPlayer(level = 0) {
  const [start] = levels[level].islands;
  return {
    level,
    time: 0,
    x: start.x,
    y: start.top,
    z: start.z,
    vy: 0,
    island: 0,
    reached: 0,
    // Bitmask of collected coins (by index in the level's `coins`).
    coins: 0,
    won: false,
  };
}

function overlaps(player, island) {
  return Math.abs(player.x - island.x) < island.width / 2 + FOOT_RADIUS
    && Math.abs(player.z - island.z) < island.depth / 2 + FOOT_RADIUS;
}

function pushOutOfTower(player, tower) {
  if (!tower || player.y > tower.top || player.y < tower.bottom) return;
  const limit = tower.half + FOOT_RADIUS;
  const dx = player.x - tower.x;
  const dz = player.z - tower.z;
  if (Math.abs(dx) >= limit || Math.abs(dz) >= limit) return;
  if (limit - Math.abs(dx) < limit - Math.abs(dz)) player.x = tower.x + Math.sign(dx || 1) * limit;
  else player.z = tower.z + Math.sign(dz || 1) * limit;
}

// Blends two physics snapshots so rendering stays smooth when frames run a varying number of steps.
export function interpolateState(previous, current, alpha, out = {}) {
  for (const key of ['x', 'y', 'z', 'time']) out[key] = previous[key] + (current[key] - previous[key]) * alpha;
  return out;
}

export function stepPlayer(player, { x, z, jump }, dt = STEP) {
  if (player.won) return null;

  const { islands, portal, tower, enemies = [], coins = [] } = levels[player.level];
  const previousIslands = islands.map(island => getIslandAtTime(island, player.time));
  player.time += dt;
  const currentIslands = islands.map(island => getIslandAtTime(island, player.time));
  const previousY = player.y;
  if (player.island !== null) {
    const previous = previousIslands[player.island];
    const current = currentIslands[player.island];
    player.x += current.x - previous.x;
    player.z += current.z - previous.z;
    player.y = current.top;
  }

  const length = Math.max(1, Math.hypot(x, z));
  player.x += (x / length) * SPEED * dt;
  player.z += (z / length) * SPEED * dt;
  pushOutOfTower(player, tower);

  if (player.island !== null) {
    if (jump) {
      player.vy = JUMP_SPEED;
      player.island = null;
    } else if (!overlaps(player, currentIslands[player.island])) {
      player.island = null;
    }
  }

  if (player.island === null) {
    player.vy -= GRAVITY * dt;
    player.y += player.vy * dt;
    let landing = null;
    for (const [index, island] of currentIslands.entries()) {
      // Compare both surfaces in time so rising platforms can catch the player.
      if (previousY >= previousIslands[index].top && player.y <= island.top && overlaps(player, island)
        && (landing === null || island.top > currentIslands[landing].top)) {
        landing = index;
      }
    }
    if (landing !== null) {
      player.island = landing;
      if (!islands[landing].shortcut) player.reached = Math.max(player.reached, landing);
      player.y = currentIslands[landing].top;
      player.vy = 0;
    }
  }

  for (const [index, coin] of coins.entries()) {
    if (!(player.coins & (1 << index)) && touchesBody(player, getCoinAtTime(player.level, coin, player.time), COIN_RADIUS)) {
      player.coins |= 1 << index;
    }
  }

  // Back to the start, keeping the coins collected so far this run.
  const restart = (event) => {
    Object.assign(player, createPlayer(player.level), { coins: player.coins });
    return event;
  };
  if (player.island !== null && isShocking(islands[player.island], player.time)) return restart('shock');
  if (enemies.some(enemy => touchesEnemy(player, getEnemyAtTime(enemy, player.time)))) return restart('hit');
  if (player.y < FALL_LIMIT) return restart('respawn');
  if (player.island === getGoalIsland(levels[player.level]) && Math.hypot(player.x - portal.x, player.z - portal.z) < 0.85) {
    player.won = true;
    return 'win';
  }
  return null;
}

import * as THREE from 'three';
import { createAvatar } from './avatar.js';
import { createCameraRig, ROTATE_KEYS } from './camera.js';
import { createRecords, formatTime, getBrowserStorage } from './records.js';
import { countCoins, createPlayer, getCoinAtTime, getEnemyAtTime, getIslandAtTime, interpolateState, isShocking, levels, shockWarning, SPEED, STEP, stepPlayer } from './game.js';
import './style.css';

const stage = document.querySelector('#stage');
const panel = document.querySelector('#panel');
const label = document.querySelector('#panel-label');
const title = document.querySelector('#panel-title');
const description = document.querySelector('#panel-description');
const play = document.querySelector('#play');
const levelLabel = document.querySelector('#level-label');
const status = document.querySelector('#status');
const timer = document.querySelector('#timer');
const bestTime = document.querySelector('#best-time');
const panelTime = document.querySelector('#panel-time');
const coinCount = document.querySelector('#coin-count');
const coinBadge = document.querySelector('#coin-badge');
const records = createRecords(getBrowserStorage());

function init() {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('webgl2', { antialias: true });
  if (!context) {
    title.textContent = 'WebGL 2 is unavailable.';
    description.textContent = 'Try opening Skybound in a browser with WebGL 2 and hardware acceleration enabled.';
    play.hidden = true;
    return;
  }

  const renderer = new THREE.WebGLRenderer({ canvas, context, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label', 'Skybound game');
  canvas.setAttribute('aria-describedby', 'controls');
  stage.append(canvas);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color();
  scene.fog = new THREE.Fog(0, 26, 82);
  const camera = new THREE.PerspectiveCamera(52, 1, 0.1, 120);
  const sky = new THREE.HemisphereLight(0, 0, 2.2);
  scene.add(sky);
  const sun = new THREE.DirectionalLight(0, 2.4);
  const defaultSky = { background: 0x9ad7de, hemisphere: [0xfff6db, 0x587398], sun: 0xffedd0, clouds: 0xe5f6ee, fog: [26, 82] };
  let theme = defaultSky;
  const skyColor = new THREE.Color();
  const flashColor = new THREE.Color(0xc8d3ff);

  const RAIN_DROPS = 900;
  const RAIN_SIZE = 32;
  const rainPositions = new Float32Array(RAIN_DROPS * 6);
  const rainGeometry = new THREE.BufferGeometry();
  rainGeometry.setAttribute('position', new THREE.BufferAttribute(rainPositions, 3));
  const rain = new THREE.LineSegments(rainGeometry,
    new THREE.LineBasicMaterial({ color: 0xa9b8e0, transparent: true, opacity: 0.4 }));
  rain.frustumCulled = false;
  scene.add(rain);
  for (let drop = 0; drop < RAIN_DROPS; drop++) {
    rainPositions[drop * 6] = (Math.random() - 0.5) * RAIN_SIZE;
    rainPositions[drop * 6 + 1] = (Math.random() - 0.5) * RAIN_SIZE;
    rainPositions[drop * 6 + 2] = (Math.random() - 0.5) * RAIN_SIZE;
  }

  const boltGeometry = new THREE.BufferGeometry();
  boltGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(14 * 3), 3));
  const bolt = new THREE.Line(boltGeometry, new THREE.LineBasicMaterial({ color: 0xf2f5ff, transparent: true, fog: false }));
  bolt.frustumCulled = false;
  scene.add(bolt);
  let flash = 0;
  let nextStrike = 2;

  function strike(around) {
    const angle = Math.random() * Math.PI * 2;
    const distance = 28 + Math.random() * 14;
    let x = around.x + Math.sin(angle) * distance;
    let z = around.z + Math.cos(angle) * distance;
    const points = boltGeometry.attributes.position;
    for (let index = 0; index < points.count; index++) {
      points.setXYZ(index, x, around.y + 34 - index * 4, z);
      x += (Math.random() - 0.5) * 3;
      z += (Math.random() - 0.5) * 3;
    }
    points.needsUpdate = true;
    flash = 1;
  }

  function updateStorm(dt, focus) {
    rain.visible = Boolean(theme.storm);
    if (!theme.storm) {
      bolt.visible = false;
      return;
    }
    for (let drop = 0; drop < RAIN_DROPS; drop++) {
      const i = drop * 6;
      rainPositions[i] -= 3 * dt;
      rainPositions[i + 1] -= 24 * dt;
      // Keep the drops in a box that travels with the player.
      for (const [axis, centre] of [[0, focus.x], [1, focus.y + 4], [2, focus.z]]) {
        const offset = rainPositions[i + axis] - centre;
        if (Math.abs(offset) > RAIN_SIZE / 2) rainPositions[i + axis] -= Math.sign(offset) * RAIN_SIZE;
      }
      rainPositions[i + 3] = rainPositions[i] + 0.1;
      rainPositions[i + 4] = rainPositions[i + 1] + 0.7;
      rainPositions[i + 5] = rainPositions[i + 2];
    }
    rainGeometry.attributes.position.needsUpdate = true;

    nextStrike -= dt;
    if (nextStrike <= 0) {
      strike(focus);
      // Sometimes a quick second flicker follows the first strike.
      nextStrike = Math.random() < 0.35 ? 0.18 : 3 + Math.random() * 5;
    }
    flash = Math.max(0, flash - dt * 3.2);
    bolt.visible = flash > 0.35;
    bolt.material.opacity = flash;
    skyColor.set(theme.background).lerp(flashColor, flash * 0.55);
    scene.background.copy(skyColor);
    scene.fog.color.copy(skyColor);
    sky.intensity = 2.2 + flash * 3;
  }
  const cloudMaterials = [];
  const sunOffset = new THREE.Vector3(-12, 20, 9);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 24, bottom: -24, far: 60 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);

  function mesh(group, geometry, color, x, y, z, shaded = true) {
    const material = shaded
      ? new THREE.MeshStandardMaterial({ color, flatShading: true })
      : new THREE.MeshBasicMaterial({ color });
    const result = new THREE.Mesh(geometry, material);
    result.position.set(x, y, z);
    result.castShadow = shaded;
    result.receiveShadow = shaded;
    group.add(result);
    return result;
  }

  function box(group, w, h, d, color, x, y, z) {
    return mesh(group, new THREE.BoxGeometry(w, h, d), color, x, y, z);
  }

  function tree(group, x, z, scale) {
    const plant = new THREE.Group();
    plant.position.set(x, 0, z);
    plant.scale.setScalar(scale);
    group.add(plant);
    box(plant, 0.14, 0.8, 0.14, 0x835744, 0, 0.4, 0);
    mesh(plant, new THREE.ConeGeometry(0.56, 1.1, 5), 0x276b65, 0, 1.03, 0);
    mesh(plant, new THREE.ConeGeometry(0.42, 0.9, 5), 0x4a9a72, 0, 1.44, 0);
  }

  function jellyfish(group, radius) {
    const jelly = new THREE.Group();
    group.add(jelly);
    const glow = (color, opacity) => new THREE.MeshStandardMaterial({
      color, emissive: color, emissiveIntensity: 0.55, flatShading: true, transparent: true, opacity, side: THREE.DoubleSide,
    });
    const bell = new THREE.Mesh(new THREE.SphereGeometry(radius, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2), glow(0xd77cff, 0.85));
    bell.castShadow = true;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.95, radius * 0.12, 4, 10), glow(0xff8fd0, 0.9));
    rim.rotation.x = Math.PI / 2;
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(radius * 0.38, 0), glow(0xfff0a8, 1));
    core.position.y = radius * 0.3;
    jelly.add(bell, rim, core);
    for (const side of [-1, 1]) {
      mesh(jelly, new THREE.BoxGeometry(0.08, 0.11, 0.04), 0x2a1838, side * radius * 0.32, radius * 0.45, radius * 0.86);
    }
    const tendrils = [];
    for (let index = 0; index < 6; index++) {
      const angle = index / 6 * Math.PI * 2;
      const tendril = new THREE.Group();
      tendril.position.set(Math.sin(angle) * radius * 0.6, -0.02, Math.cos(angle) * radius * 0.6);
      jelly.add(tendril);
      const strand = new THREE.Mesh(new THREE.BoxGeometry(0.06, radius * 1.4, 0.06), glow(0xff8fd0, 0.8));
      strand.position.y = -radius * 0.7;
      tendril.add(strand);
      tendrils.push(tendril);
    }
    return { jelly, bell, tendrils };
  }

  const SPARK_BOLTS = 10;
  const SPARK_JOINTS = 4;
  const shockGlow = new THREE.Color(0x58c8ff);

  // Charged islands: corner coils, a glowing field, and arcs that crackle across the top while live.
  function chargeCoils(piece, { width, depth }, top) {
    const tips = [];
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const x = sx * (width / 2 - 0.12);
      const z = sz * (depth / 2 - 0.12);
      box(piece, 0.1, 0.32, 0.1, 0x3a4256, x, 0.16, z);
      const tip = mesh(piece, new THREE.OctahedronGeometry(0.09), 0x2e6f99, x, 0.38, z);
      tip.material.emissive = new THREE.Color(0x58c8ff);
      tip.material.emissiveIntensity = 0.3;
      tips.push(tip.material);
    }
    top.material.emissive = new THREE.Color(0x000000);
    const field = new THREE.Mesh(new THREE.BoxGeometry(width + 0.1, 0.5, depth + 0.1), new THREE.MeshBasicMaterial({
      color: 0x7fd8ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    field.position.y = 0.05;
    piece.add(field);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPARK_BOLTS * SPARK_JOINTS * 2 * 3), 3));
    const sparks = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({
      color: 0xd8f6ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    }));
    sparks.frustumCulled = false;
    sparks.visible = false;
    piece.add(sparks);
    return { top: top.material, tips, field, sparks, width, depth, nextArc: 0 };
  }

  function crackle(charge) {
    const { width, depth, sparks } = charge;
    const points = sparks.geometry.attributes.position;
    let vertex = 0;
    for (let bolt = 0; bolt < SPARK_BOLTS; bolt++) {
      // Each arc jumps between two random points on the rim or surface, kinked a few times on the way.
      let x = (Math.random() - 0.5) * width;
      let z = (Math.random() - 0.5) * depth;
      let y = 0.03;
      const endX = (Math.random() - 0.5) * width * 1.2;
      const endZ = (Math.random() - 0.5) * depth * 1.2;
      for (let joint = 0; joint < SPARK_JOINTS; joint++) {
        points.setXYZ(vertex++, x, y, z);
        const t = (joint + 1) / SPARK_JOINTS;
        x += (endX - x) * t + (Math.random() - 0.5) * 0.35;
        z += (endZ - z) * t + (Math.random() - 0.5) * 0.35;
        y = joint === SPARK_JOINTS - 1 ? 0.03 : 0.08 + Math.random() * 0.55;
        points.setXYZ(vertex++, x, y, z);
      }
    }
    points.needsUpdate = true;
  }

  function showCharge(charge, island, time, dt) {
    const live = isShocking(island, time);
    const warning = shockWarning(island, time);
    // Before a shock the coils flicker faster and faster so the timing is easy to read.
    const flicker = warning > 0 && Math.sin(time * (18 + warning * 40)) > 0 ? warning : 0;
    const level = live ? 1 : flicker * 0.45;
    charge.top.emissive.copy(shockGlow).multiplyScalar(live ? 0.9 + Math.random() * 0.3 : level);
    for (const tip of charge.tips) tip.emissiveIntensity = live ? 2.5 : 0.3 + flicker * 2;
    charge.field.material.opacity = live ? 0.22 + Math.random() * 0.12 : level * 0.25;
    charge.sparks.visible = live;
    if (live) {
      charge.nextArc -= dt;
      if (charge.nextArc <= 0) {
        crackle(charge);
        charge.nextArc = 0.05;
      }
      charge.sparks.material.opacity = 0.6 + Math.random() * 0.4;
    }
  }

  function buildLevel({ islands, portal, tower, enemies = [], coins = [] }) {
    const group = new THREE.Group();
    group.visible = false;
    scene.add(group);
    const islandGroups = [];
    const charges = [];
    for (const [index, island] of islands.entries()) {
      const { x, z, top, width, depth, color } = island;
      const piece = new THREE.Group();
      piece.position.set(x, top, z);
      group.add(piece);
      islandGroups.push(piece);
      const surface = box(piece, width, 0.36, depth, color, 0, -0.18, 0);
      const rock = mesh(piece, new THREE.CylinderGeometry(1, 0.36, 1.7 + Math.min(index, 6) * 0.18, 4, 1),
        index % 2 === 0 ? 0x526888 : 0x6c6790, 0, -1.2 - Math.min(index, 6) * 0.09, 0);
      rock.scale.set(width / Math.SQRT2, 1, depth / Math.SQRT2);
      rock.geometry.rotateY(Math.PI / 4);
      if (width >= 2.5 && depth >= 2.5) {
        tree(piece, -width / 2 + 0.48, -depth / 2 + 0.55, 0.9 + Math.min(index, 6) * 0.05);
        tree(piece, width / 2 - 0.47, depth / 2 - 0.55, 0.69);
      }
      box(piece, Math.min(0.48, width * 0.3), 0.035, 0.35, 0xfff2c2, 0, 0.02, 0);
      if (island.shortcut) {
        // A glowing rim marks the riskier shortcut islands.
        mesh(piece, new THREE.BoxGeometry(width + 0.12, 0.08, depth + 0.12), 0xc4b2ff, 0, -0.33, 0, false);
      }
      if (island.shock) charges.push({ index, ...chargeCoils(piece, island, surface) });
    }

    if (tower) {
      const height = tower.top - tower.bottom;
      const size = tower.half * 2;
      const { color = 0x4b4f78, trim = 0x6c6790 } = tower;
      box(group, size, height, size, color, tower.x, tower.bottom + height / 2, tower.z);
      for (let y = tower.bottom + 3; y < tower.top; y += 4.5) {
        box(group, size + 0.24, 0.32, size + 0.24, trim, tower.x, y, tower.z);
      }
      mesh(group, new THREE.ConeGeometry(tower.half * 1.15, 3, 4), trim, tower.x, tower.top + 1.5, tower.z)
        .rotation.y = Math.PI / 4;
      mesh(group, new THREE.OctahedronGeometry(0.5), 0xffefab, tower.x, tower.top + 3.6, tower.z, false);
    }

    const gate = new THREE.Group();
    gate.position.set(portal.x, portal.top, portal.z);
    gate.rotation.y = portal.facing;
    group.add(gate);
    box(gate, 2.15, 0.18, 0.75, 0x415579, 0, 0.09, 0);
    mesh(gate, new THREE.TorusGeometry(0.85, 0.15, 5, 12), 0xf8ab3e, 0, 1.12, 0);
    const spark = mesh(gate, new THREE.OctahedronGeometry(0.29), 0xffefab, 0, 1.12, 0, false);
    const jellies = enemies.map(({ radius }) => jellyfish(group, radius));
    const coinViews = coins.map(() => {
      const coin = new THREE.Group();
      group.add(coin);
      const gold = (color, emissive) => new THREE.MeshStandardMaterial({ color, emissive, emissiveIntensity: 0.45, metalness: 0.5, roughness: 0.35, flatShading: true });
      const face = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.08, 14), gold(0xf6c443, 0xb57a00));
      face.rotation.x = Math.PI / 2;
      face.castShadow = true;
      const stamp = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.11, 14), gold(0xffe48a, 0xc98f10));
      stamp.rotation.x = Math.PI / 2;
      coin.add(face, stamp);
      return { coin, pop: 0 };
    });
    return { group, islandGroups, charges, spark, jellies, coinViews };
  }

  const levelViews = levels.map(buildLevel);

  for (let index = 0; index < 31; index++) {
    const high = index >= 19;
    const angle = index * 2.4;
    const x = high ? Math.sin(angle) * (13 + (index * 5) % 9) : (index % 2 === 0 ? -1 : 1) * (8 + (index * 7) % 17);
    const z = high ? Math.cos(angle) * (13 + (index * 5) % 9) : 7 - index * 3.55;
    const y = high ? 6 + (index - 19) * 2.2 : -3.5 + (index % 5) * 1.6;
    for (let puff = 0; puff < 3; puff++) {
      const cloud = mesh(scene, new THREE.IcosahedronGeometry(1, 0), 0xe5f6ee,
        x + puff * 1.15, y + (puff === 1 ? 0.4 : 0), z, false);
      cloudMaterials.push(cloud.material);
      cloud.scale.set(1.75 + (index % 3) * 0.45, 0.62 + puff * 0.1, 1.15);
    }
  }

  const { group: avatar, animate: animateAvatar, face, resetPose } = createAvatar(box);
  scene.add(avatar);

  // ?level=3 starts on a later level, handy for testing.
  const params = new URLSearchParams(location.search);
  const requested = Number(params.get('level')) - 1;
  // ?autoplay replays the jump solver's planned route through the normal game loop. Its times are never saved.
  const autoplay = params.has('autoplay');
  const plans = new Map();
  const IDLE = { x: 0, z: 0, jump: false };
  let plan = null;
  let planFrame = 0;
  let lastInput = IDLE;
  let level = Number.isInteger(requested) && levels[requested] ? requested : 0;
  let nextLevel = level;
  const player = createPlayer(level);
  const previous = interpolateState(player, player, 1);
  const rendered = interpolateState(player, player, 1);
  const keys = new Set();
  const movementKeys = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight']);
  const cameraRig = createCameraRig(camera);
  let active = false;
  let queuedJump = false;
  let accumulator = 0;
  let lastTime;
  // Run time counts physics steps, so it is frame-rate independent and keeps running through respawns.
  let runTime = 0;

  function showTimes() {
    timer.textContent = formatTime(runTime);
    const best = records.best(levels[level].name);
    bestTime.textContent = best === null ? '--:--.--' : formatTime(best);
  }

  function showCoins() {
    const { name, coins } = levels[level];
    coinCount.textContent = `${countCoins(player.coins)} / ${coins.length}`;
    coinBadge.hidden = records.bestCoins(name) < coins.length;
  }

  function showPanelBest(forLevel) {
    const { name, coins } = levels[forLevel];
    const best = records.best(name);
    const mostCoins = records.bestCoins(name);
    const parts = [
      ...(best === null ? [] : [`Best time: ${formatTime(best)}`]),
      ...(mostCoins === 0 ? [] : [`Most coins: ${mostCoins} / ${coins.length}`]),
    ];
    panelTime.hidden = parts.length === 0;
    panelTime.textContent = parts.join(' · ');
  }

  function clearInput() {
    keys.clear();
    queuedJump = false;
  }

  function reset(newRun = true) {
    if (newRun) runTime = 0;
    // Coins collected this run survive falls; a fresh run puts them all back.
    Object.assign(player, createPlayer(level), { coins: newRun ? 0 : player.coins });
    if (newRun) for (const view of levelViews[level].coinViews) view.pop = 0;
    for (const [index, { group }] of levelViews.entries()) group.visible = index === level;
    theme = { ...defaultSky, ...levels[level].sky };
    flash = 0;
    sky.intensity = 2.2;
    bolt.visible = false;
    scene.background.set(theme.background);
    scene.fog.color.set(theme.background);
    [scene.fog.near, scene.fog.far] = theme.fog;
    sky.color.set(theme.hemisphere[0]);
    sky.groundColor.set(theme.hemisphere[1]);
    sun.color.set(theme.sun);
    for (const material of cloudMaterials) material.color.set(theme.clouds);
    levelLabel.textContent = `LEVEL ${String(level + 1).padStart(2, '0')}${autoplay ? ' · AUTOPLAY' : ''}`;
    planFrame = 0;
    lastInput = IDLE;
    resetPose();
    clearInput();
    accumulator = 0;
    interpolateState(player, player, 1, previous);
    showTimes();
    showCoins();
    cameraRig.reset(player);
  }

  async function start() {
    level = nextLevel;
    reset();
    panel.hidden = true;
    canvas.focus();
    if (autoplay) {
      if (!plans.has(level)) {
        status.textContent = 'Autoplay is planning the fastest route…';
        const { planFastestRun } = await import('./solver.js');
        // Let the status paint before the (synchronous) planning blocks the page.
        await new Promise(resolve => setTimeout(resolve, 50));
        plans.set(level, planFastestRun(level));
      }
      plan = plans.get(level);
      status.textContent = plan
        ? `Autoplay: watching the solver climb ${levels[level].name}. Q / E still turn the camera.`
        : 'Autoplay could not find a route through this level.';
    } else {
      status.textContent = `Exploring ${levels[level].name}.`;
    }
    active = true;
  }

  function finish() {
    active = false;
    clearInput();
    panelTime.hidden = false;
    const { name, coins } = levels[level];
    const collected = countCoins(player.coins);
    const coinResult = collected === coins.length ? `All ${coins.length} coins!` : `Coins ${collected} / ${coins.length}.`;
    if (autoplay) {
      panelTime.textContent = `Autoplay time ${formatTime(runTime)}. ${coinResult} (Not recorded.)`;
    } else {
      const { time, previous, isRecord } = records.submit(name, runTime);
      panelTime.textContent = `${isRecord
        ? `Time ${formatTime(time)}. ${previous === null ? 'First clear!' : `New best! Beat ${formatTime(previous)}.`}`
        : `Time ${formatTime(time)}. Best ${formatTime(previous)}.`} ${coinResult}`;
    }
    showTimes();
    showCoins();
    if (level < levels.length - 1) {
      nextLevel = level + 1;
      const { intro } = levels[nextLevel];
      label.textContent = `LEVEL ${String(level + 1).padStart(2, '0')} COMPLETE`;
      title.textContent = intro.title;
      description.textContent = intro.description;
      play.textContent = intro.play;
    } else {
      nextLevel = 0;
      label.textContent = 'ROUTE COMPLETE';
      title.textContent = 'Above it all.';
      description.textContent = `You conquered ${levels[level].name}.`;
      play.textContent = 'Play again';
    }
    status.textContent = `${title.textContent} ${panelTime.textContent}`;
    panel.hidden = false;
    title.focus();
  }

  play.addEventListener('click', start);
  canvas.addEventListener('keydown', (event) => {
    if (!active || event.altKey || event.ctrlKey || event.metaKey) return;
    const { code } = event;
    if (!movementKeys.has(code) && code !== 'Space' && code !== 'KeyR' && !(code in ROTATE_KEYS)) return;
    event.preventDefault();
    if (autoplay && (movementKeys.has(code) || code === 'Space')) return;
    if (movementKeys.has(code)) keys.add(code);
    else if (!event.repeat && code === 'Space') queuedJump = true;
    else if (!event.repeat && code in ROTATE_KEYS) cameraRig.rotate(ROTATE_KEYS[code]);
    else if (!event.repeat && code === 'KeyR') {
      reset();
      status.textContent = 'Restarted at the first island.';
    }
  });
  window.addEventListener('keyup', ({ code }) => keys.delete(code));
  canvas.addEventListener('blur', clearInput);
  window.addEventListener('blur', clearInput);
  canvas.addEventListener('click', () => { if (active) canvas.focus(); });
  new ResizeObserver(() => {
    const { clientWidth: width, clientHeight: height } = stage;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }).observe(stage);

  function collectCoins(newCoins) {
    const { coinViews } = levelViews[level];
    const { coins } = levels[level];
    for (const [index, view] of coinViews.entries()) if (newCoins & (1 << index)) view.pop = 1;
    const collected = countCoins(player.coins);
    // Saved immediately, so collecting every coin earns the level's badge even without finishing.
    if (!autoplay) records.submitCoins(levels[level].name, collected);
    status.textContent = collected === coins.length ? `All ${coins.length} coins collected!` : `Coin ${collected} of ${coins.length}.`;
    showCoins();
    const counter = coinCount.parentElement;
    counter.classList.remove('got');
    void counter.offsetWidth;
    counter.classList.add('got');
  }

  const axis = (positive, positiveArrow, negative, negativeArrow) =>
    Number(keys.has(positive) || keys.has(positiveArrow)) - Number(keys.has(negative) || keys.has(negativeArrow));

  reset();
  if (level > 0) {
    const { intro } = levels[level];
    label.textContent = `LEVEL ${String(level + 1).padStart(2, '0')}`;
    title.textContent = intro.title;
    description.textContent = intro.description;
    play.textContent = intro.play;
  }
  showPanelBest(level);
  renderer.setAnimationLoop((time) => {
    const dt = lastTime === undefined ? 0 : Math.min((time - lastTime) / 1000, 0.05);
    lastTime = time;
    cameraRig.advanceRotation(dt);

    let moving = false;
    let runSpeed = SPEED;
    if (active) {
      accumulator += dt;
      const { x, z } = cameraRig.getMovement(
        axis('KeyD', 'ArrowRight', 'KeyA', 'ArrowLeft'),
        axis('KeyS', 'ArrowDown', 'KeyW', 'ArrowUp'),
      );
      if (!autoplay) {
        moving = x !== 0 || z !== 0;
        if (moving) face(Math.atan2(-x, -z), dt);
      }
      while (active && accumulator >= STEP) {
        accumulator -= STEP;
        interpolateState(player, player, 1, previous);
        runTime += STEP;
        const input = autoplay ? (plan?.[planFrame++] ?? IDLE) : { x, z, jump: queuedJump };
        if (autoplay) lastInput = input;
        const coinsBefore = player.coins;
        const event = stepPlayer(player, input);
        if (player.coins !== coinsBefore) collectCoins(player.coins & ~coinsBefore);
        queuedJump = false;
        if (event === 'respawn' || event === 'hit' || event === 'shock') {
          reset(false);
          moving = false;
          status.textContent = {
            hit: 'Stung by a sky jelly! Back at the first island.',
            shock: 'Electrocuted! Back at the first island.',
            respawn: 'You fell. Back at the first island.',
          }[event];
          if (event !== 'respawn') {
            stage.classList.remove('hit', 'shock');
            void stage.offsetWidth;
            stage.classList.add(event);
          }
        } else if (event === 'win') {
          finish();
        }
      }
      if (autoplay && active) {
        // The solver's inputs are world-space and may be shorter than full speed while it lines up a jump.
        const pace = Math.min(1, Math.hypot(lastInput.x, lastInput.z));
        moving = pace > 0.05;
        runSpeed = pace * SPEED;
        if (moving) face(Math.atan2(-lastInput.x, -lastInput.z), dt);
      }
      const shown = formatTime(runTime);
      if (timer.textContent !== shown) timer.textContent = shown;
    }

    interpolateState(previous, player, accumulator / STEP, rendered);
    const { islandGroups, charges, spark, jellies, coinViews } = levelViews[level];
    for (const [index, view] of coinViews.entries()) {
      const { x, y, z } = getCoinAtTime(level, levels[level].coins[index], rendered.time);
      const collected = player.coins & (1 << index);
      // A collected coin spins up, rises, and shrinks away.
      if (collected) view.pop = Math.max(0, view.pop - dt * 3.5);
      const rise = collected ? 1 - view.pop : 0;
      view.coin.visible = !collected || view.pop > 0;
      view.coin.position.set(x, y + Math.sin(time * 0.003 + index) * 0.08 + rise * 0.9, z);
      view.coin.rotation.y = time * (0.0025 + rise * 0.02) + index;
      view.coin.scale.setScalar(collected ? view.pop * (1 + rise * 0.5) : 1);
    }
    for (const charge of charges) showCharge(charge, levels[level].islands[charge.index], rendered.time, dt);
    for (const [index, { jelly, bell, tendrils }] of jellies.entries()) {
      const { x, y, z } = getEnemyAtTime(levels[level].enemies[index], rendered.time);
      jelly.position.set(x, y, z);
      const pulse = Math.sin(time * 0.006 + index);
      bell.scale.set(1 + pulse * 0.06, 1 - pulse * 0.1, 1 + pulse * 0.06);
      for (const [strand, tendril] of tendrils.entries()) {
        tendril.rotation.x = Math.sin(time * 0.004 + strand + index) * 0.3;
        tendril.rotation.z = Math.cos(time * 0.0035 + strand * 1.7) * 0.25;
      }
    }
    for (const [index, piece] of islandGroups.entries()) {
      const { x, top, z } = getIslandAtTime(levels[level].islands[index], rendered.time);
      piece.position.set(x, top, z);
    }
    sun.target.position.set(rendered.x, rendered.y, rendered.z);
    sun.position.copy(sun.target.position).add(sunOffset);
    avatar.position.set(rendered.x, rendered.y, rendered.z);
    animateAvatar(dt, active && moving ? runSpeed : 0, player.island === null);
    spark.rotation.y = time * 0.0015;
    spark.position.y = 1.12 + Math.sin(time * 0.003) * 0.12;
    cameraRig.follow(rendered, dt);
    updateStorm(dt, rendered);
    renderer.render(scene, camera);
  });
}

init();

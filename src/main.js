import * as THREE from 'three';
import { createAvatar } from './avatar.js';
import { createCameraRig, ROTATE_KEYS } from './camera.js';
import { createRecords, formatTime, getBrowserStorage } from './records.js';
import { createPlayer, getEnemyAtTime, getIslandAtTime, interpolateState, levels, SPEED, STEP, stepPlayer } from './game.js';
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

  function buildLevel({ islands, portal, tower, enemies = [] }) {
    const group = new THREE.Group();
    group.visible = false;
    scene.add(group);
    const islandGroups = [];
    for (const [index, island] of islands.entries()) {
      const { x, z, top, width, depth, color } = island;
      const piece = new THREE.Group();
      piece.position.set(x, top, z);
      group.add(piece);
      islandGroups.push(piece);
      box(piece, width, 0.36, depth, color, 0, -0.18, 0);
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
    return { group, islandGroups, spark, jellies };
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
  const requested = Number(new URLSearchParams(location.search).get('level')) - 1;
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

  function showPanelBest(forLevel) {
    const best = records.best(levels[forLevel].name);
    panelTime.hidden = best === null;
    panelTime.textContent = best === null ? '' : `Best time: ${formatTime(best)}`;
  }

  function clearInput() {
    keys.clear();
    queuedJump = false;
  }

  function reset(newRun = true) {
    if (newRun) runTime = 0;
    Object.assign(player, createPlayer(level));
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
    levelLabel.textContent = `LEVEL ${String(level + 1).padStart(2, '0')}`;
    resetPose();
    clearInput();
    accumulator = 0;
    interpolateState(player, player, 1, previous);
    showTimes();
    cameraRig.reset(player);
  }

  function start() {
    level = nextLevel;
    reset();
    active = true;
    panel.hidden = true;
    canvas.focus();
    status.textContent = `Exploring ${levels[level].name}.`;
  }

  function finish() {
    active = false;
    clearInput();
    const { time, previous, isRecord } = records.submit(levels[level].name, runTime);
    showTimes();
    panelTime.hidden = false;
    panelTime.textContent = isRecord
      ? `Time ${formatTime(time)}. ${previous === null ? 'First clear!' : `New best! Beat ${formatTime(previous)}.`}`
      : `Time ${formatTime(time)}. Best ${formatTime(previous)}.`;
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
    if (active) {
      accumulator += dt;
      const { x, z } = cameraRig.getMovement(
        axis('KeyD', 'ArrowRight', 'KeyA', 'ArrowLeft'),
        axis('KeyS', 'ArrowDown', 'KeyW', 'ArrowUp'),
      );
      moving = x !== 0 || z !== 0;
      if (moving) face(Math.atan2(-x, -z), dt);
      while (active && accumulator >= STEP) {
        accumulator -= STEP;
        interpolateState(player, player, 1, previous);
        runTime += STEP;
        const event = stepPlayer(player, { x, z, jump: queuedJump });
        queuedJump = false;
        if (event === 'respawn' || event === 'hit') {
          reset(false);
          moving = false;
          status.textContent = event === 'hit'
            ? 'Stung by a sky jelly! Back at the first island.'
            : 'You fell. Back at the first island.';
          if (event === 'hit') {
            stage.classList.remove('hit');
            void stage.offsetWidth;
            stage.classList.add('hit');
          }
        } else if (event === 'win') {
          finish();
        }
      }
      const shown = formatTime(runTime);
      if (timer.textContent !== shown) timer.textContent = shown;
    }

    interpolateState(previous, player, accumulator / STEP, rendered);
    const { islandGroups, spark, jellies } = levelViews[level];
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
    animateAvatar(dt, active && moving ? SPEED : 0, player.island === null);
    spark.rotation.y = time * 0.0015;
    spark.position.y = 1.12 + Math.sin(time * 0.003) * 0.12;
    cameraRig.follow(rendered, dt);
    updateStorm(dt, rendered);
    renderer.render(scene, camera);
  });
}

init();

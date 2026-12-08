import * as THREE from 'three';
import { createSound } from './audio.js';
import { createAvatar } from './avatar.js';
import { createBackdrop } from './backdrop.js';
import { createCameraRig, ROTATE_KEYS } from './camera.js';
import { createCRT, CRT_LOOKS } from './crt.js';
import { createRecords, formatTime, getBrowserStorage } from './records.js';
import { countCoins, createPlayer, getCoinAtTime, getEnemyAtTime, getIslandAtTime, interpolateState, isShocking, levels, shockWarning, skyProgress, SPEED, STEP, stepPlayer } from './game.js';
import { buildIsland } from './terrain.js';
import { buildGiantTree, glowTexture } from './tree.js';
import '@fontsource/silkscreen/latin-400.css';
import '@fontsource/silkscreen/latin-700.css';
import './style.css';

const game = document.querySelector('.game');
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
const coinCounter = document.querySelector('#coins');
// Silkscreen has no tabular figures, so each digit gets its own fixed-width cell to keep the timer still.
function showTimer(text) {
  if (timer.textContent === text) return;
  timer.replaceChildren(...[...text].map(char => {
    const cell = document.createElement('span');
    cell.textContent = char;
    if (/\d/.test(char)) cell.className = 'digit';
    return cell;
  }));
}
// How close (world units) a jelly or fire mote must be before you can hear it.
const FOE_EARSHOT = 4.5;
const records = createRecords(getBrowserStorage());
const soundButton = document.querySelector('#sound');
const sound = createSound();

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
  // CRT screen look, on by default: `?crt=off` turns it off, C toggles it, and the choice is remembered.
  const crt = createCRT(renderer);
  const crtParam = new URLSearchParams(location.search).get('crt');
  let savedLook = null;
  try { savedLook = localStorage.getItem('skybound.crt'); } catch {}
  crt.setLook(crtParam === null ? savedLook ?? 'skybound' : crtParam || 'skybound');
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label', 'Skybound game');
  canvas.setAttribute('aria-describedby', 'controls');
  stage.append(canvas);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color();
  scene.fog = new THREE.Fog(0, 26, 82);
  const camera = new THREE.PerspectiveCamera(52, 1, 0.1, 200);
  const backdrop = createBackdrop();
  scene.add(backdrop.group);
  const sky = new THREE.HemisphereLight(0, 0, 2.2);
  scene.add(sky);
  const sun = new THREE.DirectionalLight(0, 2.4);
  const defaultSky = { background: 0x9ad7de, hemisphere: [0xfff6db, 0x587398], sun: 0xffedd0, clouds: 0xe5f6ee, fog: [26, 82] };
  let theme = defaultSky;
  // Levels with a `skyEnd` blend toward it as the player nears the portal; `skyMix` eases along behind.
  let themeEnd = null;
  let skyMix = 0;
  let stormAmount = 0;
  const skyBase = new THREE.Color();
  const skyTarget = new THREE.Color();
  const cloudColor = new THREE.Color();
  const flashColor = new THREE.Color(0xc8d3ff);

  function applySky(mix) {
    const end = themeEnd ?? theme;
    const blend = (color, from, to) => color.set(from).lerp(skyTarget.set(to), mix);
    blend(skyBase, theme.background, end.background);
    blend(sky.color, theme.hemisphere[0], end.hemisphere[0]);
    blend(sky.groundColor, theme.hemisphere[1], end.hemisphere[1]);
    blend(sun.color, theme.sun, end.sun);
    blend(cloudColor, theme.clouds, end.clouds);
    for (const material of cloudMaterials) material.color.copy(cloudColor);
    scene.fog.near = THREE.MathUtils.lerp(theme.fog[0], end.fog[0], mix);
    scene.fog.far = THREE.MathUtils.lerp(theme.fog[1], end.fog[1], mix);
    // A blended storm builds in over the last part of the way.
    stormAmount = theme.storm ? 1 : end.storm ? THREE.MathUtils.smoothstep(mix, 0.4, 0.9) : 0;
  }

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

  function strike(around, strength) {
    const angle = Math.random() * Math.PI * 2;
    // A distant, building storm strikes further away and flashes more faintly.
    const distance = 28 + Math.random() * 14 + (1 - strength) * 16;
    let x = around.x + Math.sin(angle) * distance;
    let z = around.z + Math.cos(angle) * distance;
    const points = boltGeometry.attributes.position;
    for (let index = 0; index < points.count; index++) {
      points.setXYZ(index, x, around.y + 34 - index * 4, z);
      x += (Math.random() - 0.5) * 3;
      z += (Math.random() - 0.5) * 3;
    }
    points.needsUpdate = true;
    flash = 0.35 + strength * 0.65;
    sound.thunder(strength, distance);
  }

  function updateStorm(dt, focus) {
    rain.visible = stormAmount > 0.05;
    if (rain.visible) updateRain(dt, focus);
    if (stormAmount > 0.05) {
      nextStrike -= dt;
      if (nextStrike <= 0) {
        strike(focus, stormAmount);
        // Sometimes a quick second flicker follows the first strike.
        nextStrike = Math.random() < 0.35 ? 0.18 : 3 + Math.random() * 5;
      }
    }
    flash = Math.max(0, flash - dt * 3.2);
    bolt.visible = flash > 0.35;
    bolt.material.opacity = flash;
    scene.background.copy(skyBase).lerp(flashColor, flash * 0.55);
    scene.fog.color.copy(scene.background);
    backdrop.tint(scene.background);
    sky.intensity = 2.2 + flash * 3;
  }

  function updateRain(dt, focus) {
    rain.material.opacity = 0.4 * stormAmount;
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
    return {
      object: jelly,
      animate(time, index) {
        const pulse = Math.sin(time * 0.006 + index);
        bell.scale.set(1 + pulse * 0.06, 1 - pulse * 0.1, 1 + pulse * 0.06);
        for (const [strand, tendril] of tendrils.entries()) {
          tendril.rotation.x = Math.sin(time * 0.004 + strand + index) * 0.3;
          tendril.rotation.z = Math.cos(time * 0.0035 + strand * 1.7) * 0.25;
        }
      },
    };
  }

  // A drifting ball of living flame with a little face that keeps turning to look at the camera.
  function fireMote(group, radius) {
    const mote = new THREE.Group();
    group.add(mote);
    const body = new THREE.Group();
    mote.add(body);
    const additive = (color, opacity) => new THREE.MeshBasicMaterial({
      color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(radius * 0.62, 1), new THREE.MeshStandardMaterial({
      color: 0xffb13d, emissive: 0xff6a10, emissiveIntensity: 0.9, flatShading: true,
    }));
    const heart = new THREE.Mesh(new THREE.IcosahedronGeometry(radius * 0.4, 0), additive(0xfff2b0, 0.5));
    heart.position.z = radius * 0.3;
    const shell = new THREE.Mesh(new THREE.IcosahedronGeometry(radius * 0.85, 0), additive(0xff5a14, 0.3));
    body.add(core, heart, shell);
    // Tongues of flame licking up from the crown.
    const flames = [];
    for (let index = 0; index < 6; index++) {
      const inner = index >= 4;
      const height = radius * (inner ? 0.9 : 1.2 + (index % 2) * 0.3);
      const geometry = new THREE.ConeGeometry(radius * (inner ? 0.22 : 0.3), height, 5);
      geometry.translate(0, height / 2, 0);
      const flame = new THREE.Mesh(geometry, additive(inner ? 0xffe08a : index % 2 ? 0xff4a14 : 0xff8a2a, inner ? 0.85 : 0.7));
      const angle = index / 4 * Math.PI * 2;
      const spread = inner ? 0.1 : 0.32;
      flame.position.set(Math.sin(angle) * radius * spread, radius * 0.25, Math.cos(angle) * radius * spread);
      flame.rotation.set(Math.cos(angle) * spread, 0, -Math.sin(angle) * spread);
      body.add(flame);
      flames.push(flame);
    }
    // A sleepy-mischievous face: two dark eyes and a small open mouth.
    const eyes = [-1, 1].map(side => {
      const eye = mesh(body, new THREE.BoxGeometry(radius * 0.17, radius * 0.26, 0.04), 0x2a0f05, side * radius * 0.22, radius * 0.06, radius * 0.6, false);
      eye.rotation.y = side * 0.25;
      return eye;
    });
    const mouth = mesh(body, new THREE.BoxGeometry(radius * 0.2, radius * 0.1, 0.04), 0x2a0f05, 0, -radius * 0.22, radius * 0.6, false);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTexture(), color: 0xff6a1a, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    halo.scale.setScalar(radius * 3.4);
    mote.add(halo);
    const sparks = Array.from({ length: 3 }, () => {
      const spark = new THREE.Mesh(new THREE.OctahedronGeometry(radius * 0.09), additive(0xffd36a, 1));
      mote.add(spark);
      return spark;
    });
    return {
      object: mote,
      animate(time, index) {
        const seconds = time / 1000 + index * 1.7;
        const flicker = 1 + Math.sin(seconds * 9) * 0.06 + Math.sin(seconds * 23) * 0.04;
        core.scale.setScalar(flicker);
        shell.scale.setScalar(1 + Math.sin(seconds * 6) * 0.1);
        for (const [tongue, flame] of flames.entries()) {
          const lick = Math.sin(seconds * 12 + tongue * 1.9) * 0.5 + Math.sin(seconds * 19 + tongue) * 0.5;
          flame.scale.set(1 - lick * 0.1, 0.85 + lick * 0.35, 1 - lick * 0.1);
        }
        // Blink every few seconds.
        const blink = (seconds % 3.7) < 0.12 ? 0.15 : 1;
        for (const eye of eyes) eye.scale.y = blink;
        mouth.scale.set(1 + Math.sin(seconds * 2.3) * 0.25, 1 + Math.sin(seconds * 3.1) * 0.5, 1);
        halo.material.opacity = 0.45 + (flicker - 1) * 1.5;
        for (const [orbit, spark] of sparks.entries()) {
          const angle = seconds * 2.6 + orbit * Math.PI * 2 / 3;
          spark.position.set(Math.cos(angle) * radius * 1.05, Math.sin(seconds * 3 + orbit * 2) * radius * 0.5, Math.sin(angle) * radius * 1.05);
          spark.rotation.y = seconds * 4;
        }
        body.rotation.y = Math.atan2(camera.position.x - mote.position.x, camera.position.z - mote.position.z);
        body.rotation.z = Math.sin(seconds * 2) * 0.12;
      },
    };
  }

  const SPARK_BOLTS = 10;
  const SPARK_JOINTS = 4;
  const shockGlow = new THREE.Color(0x58c8ff);

  // Charged islands: corner coils, a glowing field, and arcs that crackle across the top while live.
  function chargeCoils(piece, { width, depth }, top) {
    const tips = [];
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const x = sx * (width / 2 - 0.25);
      const z = sz * (depth / 2 - 0.25);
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

  function buildLevel({ islands, portal, tower, scenery = [], terrain, enemies = [], coins = [], foe }, levelIndex) {
    const group = new THREE.Group();
    group.visible = false;
    scene.add(group);
    const islandGroups = [];
    const charges = [];
    for (const [index, island] of islands.entries()) {
      const { x, z, top, width, depth } = island;
      const piece = new THREE.Group();
      piece.position.set(x, top, z);
      group.add(piece);
      islandGroups.push(piece);
      // A tree's flat top is drawn with the tree.
      if (island.stump) continue;
      // Keep scattered grass and pebbles away from trees, charge coils, and the portal.
      const clear = [];
      const trees = width >= 2.5 && depth >= 2.5
        ? [[-width / 2 + 0.55, -depth / 2 + 0.6, 0.9 + Math.min(index, 6) * 0.05], [width / 2 - 0.55, depth / 2 - 0.6, 0.69]]
        : [];
      for (const [treeX, treeZ] of trees) clear.push({ x: treeX, z: treeZ, radius: 0.5 });
      if (island.shock) for (const sx of [-1, 1]) for (const sz of [-1, 1]) clear.push({ x: sx * (width / 2 - 0.25), z: sz * (depth / 2 - 0.25), radius: 0.25 });
      if (Math.hypot(portal.x - x, portal.z - z) < Math.max(width, depth)) clear.push({ x: portal.x - x, z: portal.z - z, radius: 1.3 });
      const { cap } = buildIsland(piece, island, terrain, levelIndex * 1000 + index + 1, { clear });
      for (const [treeX, treeZ, scale] of trees) tree(piece, treeX, treeZ, scale);
      if (island.shortcut) {
        // A glowing rim marks the riskier shortcut islands.
        const rim = mesh(piece, new THREE.BoxGeometry(width + 0.04, 0.06, depth + 0.04), 0xc4b2ff, 0, -0.2, 0, false);
        rim.material.transparent = true;
        rim.material.opacity = 0.85;
      }
      if (island.shock) charges.push({ index, ...chargeCoils(piece, island, cap) });
    }

    const giantTrees = [tower, ...scenery].filter(Boolean).map((giant, index) =>
      buildGiantTree(group, giant, { islands, coins, terrain, seed: levelIndex * 1000 + 900 + index * 50 }));

    const gate = new THREE.Group();
    gate.position.set(portal.x, portal.top, portal.z);
    gate.rotation.y = portal.facing;
    group.add(gate);
    box(gate, 2.15, 0.18, 0.75, 0x415579, 0, 0.09, 0);
    mesh(gate, new THREE.TorusGeometry(0.85, 0.15, 5, 12), 0xf8ab3e, 0, 1.12, 0);
    const spark = mesh(gate, new THREE.OctahedronGeometry(0.29), 0xffefab, 0, 1.12, 0, false);
    const foes = enemies.map(({ radius }) => (foe === 'mote' ? fireMote : jellyfish)(group, radius));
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
    return { group, islandGroups, charges, spark, foes, coinViews, giantTrees };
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
    showTimer(formatTime(runTime));
    const best = records.best(levels[level].name);
    bestTime.textContent = best === null ? '--:--.--' : formatTime(best);
  }

  function showCoins() {
    const { name, coins } = levels[level];
    coinCount.textContent = `${countCoins(player.coins)} / ${coins.length}`;
    const complete = records.bestCoins(name) >= coins.length;
    coinCounter.classList.toggle('complete', complete);
    coinCounter.title = complete ? 'All coins collected before' : 'Coins this run';
    coinBadge.hidden = !complete;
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
    const { sky: levelSky, skyEnd } = levels[level];
    theme = { ...defaultSky, ...levelSky };
    themeEnd = skyEnd ? { ...theme, ...skyEnd } : null;
    // After a fall the sky eases back toward the start's; a new run begins there.
    if (newRun) skyMix = 0;
    applySky(skyMix);
    flash = 0;
    sky.intensity = 2.2;
    bolt.visible = false;
    scene.background.copy(skyBase);
    scene.fog.color.copy(skyBase);
    game.dataset.level = level + 1;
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

  // Looping, positioned sounds for the current level: burning hollows, charged islands, foes, the portal, and the storm.
  let soundscape = null;
  const listenerForward = new THREE.Vector3();

  function buildSoundscape() {
    soundscape?.stop();
    const { enemies = [], portal, foe, tower } = levels[level];
    const { giantTrees, charges } = levelViews[level];
    const loops = [];
    const add = (kind, options) => {
      const handle = sound.loop(kind, options);
      loops.push(handle);
      return handle;
    };
    const placed = (kind, { x, y, z }, options) => {
      const handle = add(kind, options);
      handle.setPosition(x, y, z);
      handle.setLevel(1, 0.4);
      return handle;
    };
    for (const point of giantTrees.flatMap(({ fires }) => fires)) placed('fire', point, { volume: 0.4 });
    placed('portal', { x: portal.x, y: portal.top + 1.1, z: portal.z }, { volume: 0.6 });
    // A low roar follows the burning hollow nearest the player, so it swells as you climb past the fires.
    const roarFrom = tower?.kind === 'deadTree' ? giantTrees[0].fires : [];
    const roar = roarFrom.length ? add('roar', { volume: 0.3 }) : null;
    roar?.setLevel(1, 0.4);
    soundscape = {
      shocks: charges.map(({ index }) => ({ index, loop: add('shock') })),
      foes: enemies.map(() => add(foe === 'mote' ? 'mote' : 'jelly', { volume: foe === 'mote' ? 0.45 : 0.35 })),
      roar, roarFrom,
      rain: add('rain', { spatial: false, volume: 0.05 }),
      wind: add('wind', { spatial: false, volume: 0.12 }),
      stop() { for (const handle of loops) handle.stop(); },
    };
  }

  function updateSoundscape() {
    camera.getWorldDirection(listenerForward);
    sound.setListener({ x: rendered.x, y: rendered.y + 0.9, z: rendered.z }, listenerForward);
    for (const { index, loop } of soundscape.shocks) {
      const island = levels[level].islands[index];
      const { x, top, z } = getIslandAtTime(island, rendered.time);
      loop.setPosition(x, top + 0.3, z);
      // A faint fizz as the coils warm up, then the full crackle while it is live.
      loop.setLevel(isShocking(island, rendered.time) ? 1 : shockWarning(island, rendered.time) * 0.3, 0.02);
    }
    if (soundscape.roar) {
      let nearest = null;
      let nearestDistance = Infinity;
      for (const point of soundscape.roarFrom) {
        const distance = Math.hypot(point.x - rendered.x, point.y - rendered.y, point.z - rendered.z);
        if (distance < nearestDistance) [nearest, nearestDistance] = [point, distance];
      }
      soundscape.roar.setPosition(nearest.x, nearest.y, nearest.z);
    }
    // The storm fades in over several seconds instead of starting at full volume.
    soundscape.rain.setLevel(stormAmount, 2);
    soundscape.wind.setLevel(stormAmount, 2);
  }

  function setMuted(muted) {
    sound.setMuted(muted);
    soundButton.setAttribute('aria-pressed', String(muted));
    status.textContent = muted ? 'Sound muted. Press M to unmute.' : 'Sound on.';
  }

  async function start() {
    level = nextLevel;
    reset();
    panel.hidden = true;
    canvas.focus();
    sound.unlock();
    sound.playSong(levels[level].name);
    buildSoundscape();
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
    sound.stopSong();
    sound.play('win');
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
    else if (!event.repeat && code in ROTATE_KEYS) {
      cameraRig.rotate(ROTATE_KEYS[code]);
      sound.play('rotate');
    }
    else if (!event.repeat && code === 'KeyR') {
      reset();
      status.textContent = 'Restarted at the first island.';
    }
  });
  window.addEventListener('keyup', ({ code }) => keys.delete(code));
  window.addEventListener('keydown', (event) => {
    if (event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.code === 'KeyC') {
      const look = crt.setLook(CRT_LOOKS[(CRT_LOOKS.indexOf(crt.look) + 1) % CRT_LOOKS.length]);
      try { localStorage.setItem('skybound.crt', look); } catch {}
      status.textContent = look === 'off' ? 'Screen effect off.' : 'Screen effect on.';
      return;
    }
    if (event.code !== 'KeyM') return;
    sound.unlock();
    setMuted(!sound.muted);
  });
  soundButton.addEventListener('click', () => {
    sound.unlock();
    setMuted(!sound.muted);
    if (active) canvas.focus();
  });
  canvas.addEventListener('blur', clearInput);
  window.addEventListener('blur', clearInput);
  canvas.addEventListener('click', () => { if (active) canvas.focus(); });
  new ResizeObserver(() => {
    const { clientWidth: width, clientHeight: height } = stage;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    crt.setSize();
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
    sound.play('coin');
    if (collected === coins.length) sound.play('allCoins');
    showCoins();
    coinCounter.classList.remove('got');
    void coinCounter.offsetWidth;
    coinCounter.classList.add('got');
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
        const wasGrounded = player.island !== null;
        const fallSpeed = -player.vy;
        const event = stepPlayer(player, input);
        if (!event && wasGrounded && player.island === null && input.jump) sound.play('jump');
        if (!event && !wasGrounded && player.island !== null) sound.play('land', { strength: Math.min(1, fallSpeed / 14) });
        if (player.coins !== coinsBefore) collectCoins(player.coins & ~coinsBefore);
        queuedJump = false;
        if (event === 'respawn' || event === 'hit' || event === 'shock') {
          reset(false);
          moving = false;
          status.textContent = {
            hit: levels[level].foe === 'mote' ? 'Scorched by a fire mote! Back at the first island.' : 'Stung by a sky jelly! Back at the first island.',
            shock: 'Electrocuted! Back at the first island.',
            respawn: 'You fell. Back at the first island.',
          }[event];
          sound.play({ hit: levels[level].foe === 'mote' ? 'burn' : 'sting', shock: 'shock', respawn: 'fall' }[event]);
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
      showTimer(shown);
    }

    interpolateState(previous, player, accumulator / STEP, rendered);
    const { islandGroups, charges, spark, foes, coinViews, giantTrees } = levelViews[level];
    for (const giantTree of giantTrees) giantTree.update(time / 1000, flash);
    if (themeEnd) {
      skyMix += (skyProgress(levels[level], rendered) - skyMix) * (1 - Math.exp(-1.5 * dt));
      applySky(skyMix);
      sound.setMood(skyMix);
    }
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
    for (const [index, { object, animate }] of foes.entries()) {
      const { x, y, z } = getEnemyAtTime(levels[level].enemies[index], rendered.time);
      object.position.set(x, y, z);
      const foeSound = soundscape?.foes[index];
      if (foeSound) {
        foeSound.setPosition(x, y, z);
        // Silent until the foe is within a few units, then rising quickly as it closes in.
        const near = Math.max(0, 1 - Math.hypot(x - rendered.x, y - rendered.y - 0.9, z - rendered.z) / FOE_EARSHOT);
        foeSound.setLevel(near * near, 0.15);
      }
      animate(time, index);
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
    // The far scenery stays on the horizon like a skybox, but you still climb past it.
    backdrop.group.position.set(camera.position.x, 0, camera.position.z);
    updateStorm(dt, rendered);
    if (soundscape) updateSoundscape();
    crt.render(scene, camera, time / 1000);
  });
}

init();

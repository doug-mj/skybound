import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { trunkAt } from './game.js';
import { boulder, buildIsland, colored, createRandom, hash, paintFaces, roundOutline, shade } from './terrain.js';

const LIVING = {
  bark: [0x6e4c34, 0x5f412d, 0x7b573b],
  groove: 0x3d2a1d,
  leaves: [0x4d8c3e, 0x5c9c46, 0x437c39, 0x69aa4b],
  ivy: [0x3f7a35, 0x548f3f],
  fungus: [0xe9c88f, 0xd6a56a],
  beacon: 0xffefab,
};
const DEAD = {
  bark: [0x4b4442, 0x403a38, 0x574e4a],
  groove: 0x262122,
  crack: [0x0b1622, 0xbfeaff],
  beacon: 0xbfe8ff,
};
// How far the trunk carries on above the tower's collision top, into the canopy or broken crown.
// A `summit` tree is snapped off flat at its top instead.
const CROWN = { tree: 3, deadTree: 2.5 };

// Islands (with their swing, rock undersides, and headroom) and mid-air coins that scenery must avoid.
function clearance(islands, coins) {
  const boxes = islands.map(({ x, z, top, width, depth, motion = {} }) => {
    const sway = axis => Math.abs(motion[axis] ?? 0);
    return {
      minX: x - width / 2 - sway('x'), maxX: x + width / 2 + sway('x'),
      minZ: z - depth / 2 - sway('z'), maxZ: z + depth / 2 + sway('z'),
      minY: top - sway('y') - (1.8 + Math.min(width, depth) * 0.45), maxY: top + sway('y') + 2.8,
    };
  });
  for (const coin of coins) {
    if (coin.between) boxes.push({ minX: coin.x - 0.5, maxX: coin.x + 0.5, minZ: coin.z - 0.5, maxZ: coin.z + 0.5, minY: coin.y - 0.5, maxY: coin.y + 0.5 });
  }
  return (point, radius) => boxes.every(box => point.x < box.minX - radius || point.x > box.maxX + radius
    || point.z < box.minZ - radius || point.z > box.maxZ + radius
    || point.y < box.minY - radius || point.y > box.maxY + radius);
}

// A wandering curve from `start`, bending by `bend` (added to the direction's y each third).
function limbCurve(random, start, direction, length, bend, wander = 0.5) {
  const heading = direction.clone().normalize();
  const points = [start.clone()];
  for (let step = 0; step < 3; step++) {
    heading.x += (random() - 0.5) * wander;
    heading.z += (random() - 0.5) * wander;
    heading.y += bend;
    heading.normalize();
    points.push(points.at(-1).clone().addScaledVector(heading, length / 3));
  }
  return new THREE.CatmullRomCurve3(points);
}

// A tube along `curve` that tapers from `radius` to `endRadius`.
function taperedTube(curve, radius, endRadius, segments = 8, radial = 6) {
  const geometry = new THREE.TubeGeometry(curve, segments, radius, radial, false);
  const position = geometry.attributes.position;
  const vertex = new THREE.Vector3();
  for (let ring = 0; ring <= segments; ring++) {
    const centre = curve.getPointAt(ring / segments);
    const scale = THREE.MathUtils.lerp(1, endRadius / radius, ring / segments);
    for (let side = 0; side <= radial; side++) {
      const index = ring * (radial + 1) + side;
      vertex.fromBufferAttribute(position, index).sub(centre).multiplyScalar(scale).add(centre);
      position.setXYZ(index, vertex.x, vertex.y, vertex.z);
    }
  }
  return geometry;
}

const fits = (fitsAt, curve, radius) => Array.from({ length: 11 }, (_, step) => curve.getPointAt(step / 10))
  .every(point => fitsAt(point, radius));

// The trunk's centre (relative to the tower) and radius at height `y`, following the shared collision profile.
function axisAt(tower, y) {
  const { x, z, radius } = trunkAt(tower, y);
  return { x: x - tower.x, z: z - tower.z, radius };
}

// A point on (or `scale` times out from) the trunk's surface.
function surface(tower, angle, y, scale = 1) {
  const { x, z, radius } = axisAt(tower, y);
  return new THREE.Vector3(x + Math.cos(angle) * radius * scale, y, z + Math.sin(angle) * radius * scale);
}

// The trunk: bark ridges spiralling up, roots flaring at the base, and a taper into the crown.
function trunk(tower, crown, random, palette, charred) {
  const { radius, bottom, top } = tower;
  const base = bottom - 3;
  const height = top + crown - base;
  const rows = Math.ceil(height / 0.7);
  const geometry = new THREE.CylinderGeometry(1, 1, height, 20, rows, true);
  geometry.translate(0, base + height / 2, 0);
  const position = geometry.attributes.position;
  for (let index = 0; index < position.count; index++) {
    const y = position.getY(index);
    const angle = Math.atan2(position.getZ(index), position.getX(index));
    const ridge = Math.sin(angle * 9 + y * 0.35);
    const lump = Math.sin(angle * 3 + y * 0.5) * Math.sin(angle * 2 - y * 0.23);
    // Stays within a few centimetres of the collision profile across the climb.
    const axis = axisAt(tower, y);
    let reach = axis.radius * (1.02 + 0.04 * ridge + 0.025 * lump);
    const flare = bottom + 4 - y;
    if (flare > 0) reach += (Math.min(flare, 4) / 4) ** 2 * radius * 0.6 * (1 + 0.35 * Math.sin(angle * 5));
    if (crown > 0 && y > top) reach *= 1 - (charred ? 0.6 : 0.45) * (y - top) / crown;
    position.setXYZ(index, axis.x + Math.cos(angle) * reach, y, axis.z + Math.sin(angle) * reach);
  }
  // Smooth normals (welded across the seam) keep the trunk round; colour runs in vertical bark strips.
  geometry.deleteAttribute('uv');
  geometry.deleteAttribute('normal');
  const welded = mergeVertices(geometry);
  welded.computeVertexNormals();
  const flat = welded.toNonIndexed();
  const points = flat.attributes.position;
  const colors = new Float32Array(points.count * 3);
  for (let face = 0; face < points.count; face += 3) {
    // The cylinder's two triangles per quad come in pairs; share one colour so bark reads as strips, not a checkerboard.
    if (face % 6 === 3) {
      colors.copyWithin(face * 3, (face - 3) * 3, face * 3);
      continue;
    }
    let x = 0, y = 0, z = 0;
    for (let corner = 0; corner < 3; corner++) {
      x += points.getX(face + corner) / 3;
      y += points.getY(face + corner) / 3;
      z += points.getZ(face + corner) / 3;
    }
    const centre = axisAt(tower, y);
    const angle = Math.atan2(z - centre.z, x - centre.x);
    const groove = Math.sin(angle * 9 + y * 0.35) < -0.55;
    const strip = Math.floor(((angle + y * 0.35 / 9) / (Math.PI * 2) + 1) * 27);
    const base = groove ? palette.groove : palette.bark[Math.floor(hash(strip, Math.floor(y / 2.5), 0, 3) * palette.bark.length)];
    // Dead bark blackens toward the scorched top.
    const burn = charred ? Math.max(0, Math.min(1, (y - top + 12) / 14)) : 0;
    const color = shade(new THREE.Color(base).multiplyScalar(1 - burn * 0.3), random, 0.03);
    for (let corner = 0; corner < 3; corner++) color.toArray(colors, (face + corner) * 3);
  }
  flat.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return flat;
}

function roots(tower, random, color, parts) {
  const count = 7;
  for (let root = 0; root < count; root++) {
    const angle = (root + random() * 0.6) / count * Math.PI * 2;
    const out = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
    const start = surface(tower, angle, tower.bottom + 1.2 + random() * 0.8, 1.1);
    const curve = limbCurve(random, start, out.clone().setY(-0.15), 4 + random() * 2, -0.35, 0.3);
    parts.push(paintFaces(taperedTube(curve, 0.5 + random() * 0.2, 0.06, 10), () => shade(color, random, 0.08)));
  }
}

// Builds a giant tree (`kind: 'tree'`) or a dead, storm-scorched one (`'deadTree'`) for a level's tower.
// Returns an `update(seconds, flash)` hook for the glowing parts.
export function buildGiantTree(group, tower, { islands, coins = [], terrain, seed }) {
  const charred = tower.kind === 'deadTree';
  const palette = charred ? DEAD : LIVING;
  const summit = Boolean(tower.summit);
  const crown = summit ? 0 : CROWN[tower.kind] ?? CROWN.tree;
  const random = createRandom(seed);
  const { radius, bottom, top } = tower;
  const tree = new THREE.Group();
  tree.position.set(tower.x, 0, tower.z);
  // The summit island is the trunk's own top; keep the space above it open instead.
  const open = clearance(islands.filter(island => !island.stump), coins);
  const head = trunkAt(tower, top);
  const fitsAt = summit
    ? (point, size) => open(point, size) && (point.y < top - 0.3 - size || Math.hypot(point.x - head.x, point.z - head.z) > head.radius + 0.4 + size)
    : open;
  group.add(tree);
  const bark = new THREE.Mesh(trunk(tower, crown, random, palette, charred), new THREE.MeshStandardMaterial({ vertexColors: true }));
  bark.castShadow = true;
  bark.receiveShadow = true;
  tree.add(bark);
  const parts = [];
  roots(tower, random, palette.bark[0], parts);

  // The floating rock the tree grows from.
  const rock = new THREE.Group();
  rock.position.y = bottom;
  tree.add(rock);
  const rockRadius = radius * 3.1;
  buildIsland(rock, { width: rockRadius * 1.3, depth: rockRadius * 1.3 }, terrain, seed + 1,
    { outline: roundOutline(rockRadius, random), rockHeight: 6.5, clear: [{ x: 0, z: 0, radius: radius * 2.6 }] });

  const leafClusters = [];
  const leaves = (centre, size, count) => {
    for (let blob = 0; blob < count; blob++) {
      const spot = centre.clone().add(new THREE.Vector3((random() - 0.5) * size * 1.4, (random() - 0.3) * size * 0.8, (random() - 0.5) * size * 1.4));
      const blobRadius = size * (0.55 + random() * 0.45);
      if (!fitsAt(spot.clone().add(tree.position), blobRadius)) continue;
      leafClusters.push(colored(boulder(blobRadius, spot.x, spot.y, spot.z, seed + leafClusters.length),
        shade(palette.leaves[Math.floor(random() * palette.leaves.length)], random, 0.08)));
    }
  };
  const addLimb = (start, direction, length, from, to, bend, wander) => {
    const curve = limbCurve(random, start, direction, length, bend, wander);
    const world = new THREE.CatmullRomCurve3(curve.points.map(point => point.clone().add(tree.position)));
    if (!fits(fitsAt, world, from + 0.15)) return null;
    parts.push(paintFaces(taperedTube(curve, from, to), (y) => shade(palette.bark[Math.abs(Math.floor(y * 2)) % palette.bark.length], random, 0.08)));
    return curve;
  };
  const around = (angle, height, inset = 0.85) => surface(tower, angle, height, inset);
  const outward = (angle, rise) => new THREE.Vector3(Math.cos(angle), rise, Math.sin(angle));

  if (charred) {
    // Snapped-off stubs dotted up the climb, clear of the route.
    for (let height = bottom + 11.5; height < top - 3; height += 3.2 + random() * 1.6) {
      for (let attempt = 0; attempt < 8; attempt++) {
        const angle = random() * Math.PI * 2;
        if (addLimb(around(angle, height), outward(angle, 0.35), 0.9 + random() * 0.7, 0.26, 0.05, 0.15, 0.3)) break;
      }
    }
  } else {
    // Leafy branches all the way up, forking into twigs, wherever they clear the route.
    for (let height = bottom + 8.5; height < top - 2; height += 1.6 + random() * 1.2) {
      for (let attempt = 0, grown = 0; attempt < 12 && grown < 2; attempt++) {
        const angle = random() * Math.PI * 2;
        const curve = addLimb(around(angle, height), outward(angle, 0.3 + random() * 0.5), 1.6 + random() * 1.3, 0.3, 0.09, 0.12, 0.7);
        if (!curve) continue;
        grown++;
        leaves(curve.getPointAt(1), 0.75, 3);
        const twig = addLimb(curve.getPointAt(0.5 + random() * 0.2), outward(angle + (random() - 0.5) * 2.2, 0.4 + random() * 0.6),
          0.8 + random() * 0.7, 0.12, 0.04, 0.15, 1);
        if (twig) leaves(twig.getPointAt(1), 0.5, 2);
      }
    }
  }

  // Big limbs spreading out at the top.
  const limbs = charred ? 8 : 9;
  for (let index = 0; index < limbs; index++) {
    const angle = (index + random() * 0.7) / limbs * Math.PI * 2;
    const height = top - (charred ? 5 : 2) + random() * (crown + (charred ? 5 : 1.5));
    const curve = addLimb(around(angle, height, 0.7), outward(angle, charred ? 0.2 + random() * 0.8 : 0.6 + random() * 0.4),
      (charred ? 2.6 : 3) + random() * 1.4, charred ? 0.4 : 0.55, charred ? 0.07 : 0.18, charred ? (random() - 0.5) * 0.5 : 0.1, charred ? 1 : 0.4);
    if (!curve) continue;
    if (charred) {
      // Bare limbs fork into crooked twigs.
      const fork = curve.getPointAt(0.55 + random() * 0.3);
      addLimb(fork, outward(angle + (random() - 0.5) * 2, random() * 1.2), 1.2 + random(), 0.14, 0.03, 0.2, 1.2);
    } else {
      leaves(curve.getPointAt(1), 1.5, 4);
      const fork = addLimb(curve.getPointAt(0.45 + random() * 0.2), outward(angle + (random() - 0.5) * 1.8, 0.5 + random() * 0.6),
        1.4 + random(), 0.2, 0.06, 0.1, 0.8);
      leaves((fork ?? curve).getPointAt(fork ? 1 : 0.6), 1.1, fork ? 3 : 2);
    }
  }

  const peak = top + crown;
  let embers = null;
  if (summit) embers = stumpTop(tree, tower, random, palette, parts);
  else if (charred) {
    // A shattered crown of splinters where lightning split the trunk.
    for (let splinter = 0; splinter < 6; splinter++) {
      const angle = splinter / 6 * Math.PI * 2 + random() * 0.6;
      const length = 0.8 + random() * 1.6;
      const geometry = new THREE.ConeGeometry(0.22 + random() * 0.12, length, 4);
      geometry.rotateZ((random() - 0.5) * 0.5);
      geometry.rotateX((random() - 0.5) * 0.5);
      const spot = surface(tower, angle, peak, 0.4);
      geometry.translate(spot.x, peak - 0.2 + length / 2, spot.z);
      parts.push(colored(geometry, shade(palette.groove, random, 0.05)));
    }
  } else {
    leaves(new THREE.Vector3(0, peak + 0.6, 0), 2.4, 7);
    // Ivy winding up the trunk.
    for (const start of [0, Math.PI]) {
      for (let y = bottom + 4; y < top; y += 0.2) {
        // The vine thins out in patches.
        if (Math.sin(y * 0.6 + start * 3) < -0.3) continue;
        for (let leaf = 0; leaf < 2; leaf++) {
          const angle = start + y * 0.28 + (random() - 0.5) * 0.35;
          const spot = surface(tower, angle, y, 1.07 + random() * 0.04);
          const geometry = new THREE.OctahedronGeometry(0.17 + random() * 0.08, 0);
          geometry.scale(1, 0.75, 0.4);
          geometry.rotateZ((random() - 0.5) * 1.2);
          geometry.rotateY(Math.PI / 2 - angle);
          geometry.translate(spot.x, y + (random() - 0.5) * 0.15, spot.z);
          parts.push(colored(geometry, shade(palette.ivy[Math.floor(random() * 2)], random, 0.06)));
        }
      }
    }
    // Shelf fungi on the bark.
    for (let y = bottom + 5; y < top - 1; y += 3.5 + random() * 3) {
      const angle = random() * Math.PI * 2;
      for (let shelf = 0; shelf < 3; shelf++) {
        const size = 0.28 - shelf * 0.06;
        const geometry = new THREE.CylinderGeometry(size, size * 0.9, 0.07, 7, 1, false, 0, Math.PI);
        geometry.rotateY(Math.PI / 2 - angle);
        const spot = angle + (shelf - 1) * 0.18;
        const at = surface(tower, spot, y + shelf * 0.22, 1.02);
        geometry.translate(at.x, at.y, at.z);
        parts.push(colored(geometry, shade(palette.fungus[shelf % 2], random, 0.06)));
      }
    }
  }

  const body = mergeGeometries([...parts, ...leafClusters].map(part => {
    const flat = part.index ? part.toNonIndexed() : part;
    if (flat.attributes.uv) flat.deleteAttribute('uv');
    if (!flat.attributes.normal) flat.computeVertexNormals();
    return flat;
  }));
  const wood = new THREE.Mesh(body, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true }));
  wood.castShadow = true;
  wood.receiveShadow = true;
  tree.add(wood);

  // A beacon marks the top, unless the level's portal stands there.
  const beacon = new THREE.Mesh(new THREE.OctahedronGeometry(0.5), new THREE.MeshBasicMaterial({ color: palette.beacon }));
  beacon.position.y = peak + (charred ? 2.4 : 3.6);
  beacon.visible = !summit;
  tree.add(beacon);

  let cracks = null;
  if (charred) {
    // Glowing cracks zigzag up the trunk and blaze when lightning strikes.
    const tubes = [];
    for (let crack = 0; crack < 14; crack++) {
      let angle = random() * Math.PI * 2;
      const start = bottom + 4.5 + random() * (peak - bottom - 8);
      const length = 2 + random() * 4;
      for (let y = start; y < Math.min(start + length, peak - 0.3);) {
        const next = y + 0.4 + random() * 0.5;
        const nextAngle = angle + (random() - 0.5) * 0.45;
        const reach = (height) => 1.075 * (crown > 0 && height > top ? 1 - 0.6 * (height - top) / crown : 1);
        const from = surface(tower, angle, y, reach(y));
        const to = surface(tower, nextAngle, next, reach(next));
        const geometry = new THREE.CylinderGeometry(0.035, 0.035, from.distanceTo(to), 3);
        geometry.translate(0, from.distanceTo(to) / 2, 0);
        geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize()));
        geometry.translate(from.x, from.y, from.z);
        tubes.push(geometry.toNonIndexed());
        y = next;
        angle = nextAngle;
      }
    }
    cracks = new THREE.Mesh(mergeGeometries(tubes), new THREE.MeshBasicMaterial({ color: palette.crack[0] }));
    tree.add(cracks);
  }
  const [dim, bright] = charred ? palette.crack.map(color => new THREE.Color(color)) : [];
  const fire = charred ? burningSpots(tree, tower, peak, random, fitsAt) : null;
  let last = null;
  // World positions that crackle and roar, for spatial sound.
  const fires = (fire?.points ?? []).map(point => point.clone().add(tree.position));
  if (summit) fires.push(new THREE.Vector3(tower.x + head.x, top + 0.3, tower.z + head.z));

  return {
    fires,
    update(seconds, flash = 0) {
      const dt = last === null ? 0 : Math.min(0.1, Math.max(0, seconds - last));
      last = seconds;
      fire?.update(seconds, dt);
      if (embers) embers.material.opacity = 0.55 + Math.sin(seconds * 2.1) * 0.15 + Math.sin(seconds * 5.3) * 0.08 + flash * 0.3;
      beacon.rotation.y = seconds * 0.8;
      beacon.position.y = peak + (charred ? 2.4 : 3.6) + Math.sin(seconds * 1.6) * 0.15;
      if (cracks) {
        const glow = Math.min(1, 0.03 + Math.max(0, Math.sin(seconds * 1.3)) ** 4 * 0.2 + flash * 1.2);
        cracks.material.color.copy(dim).lerp(bright, glow);
        beacon.scale.setScalar(1 + flash * 0.6 + Math.random() * 0.08);
      }
    },
  };
}

// The flat, broken-off top of a summit tree: a charred cut face, a smouldering ring of embers just
// inside the bark, and jagged splinters around the rim. Returns the ember ring so it can pulse.
function stumpTop(tree, tower, random, palette, parts) {
  const { top } = tower;
  const { x, z, radius } = axisAt(tower, top);
  const cap = new THREE.CircleGeometry(radius * 1.09, 22);
  cap.rotateX(-Math.PI / 2);
  cap.translate(x, top + 0.01, z);
  // Darker growth rings toward the middle.
  parts.push(paintFaces(cap, (_, face) => shade(new THREE.Color(palette.groove).multiplyScalar(face % 3 ? 0.75 : 1), random, 0.06)));
  for (let splinter = 0; splinter < 9; splinter++) {
    const angle = (splinter + random() * 0.6) / 9 * Math.PI * 2;
    const length = 0.35 + random() * 0.7;
    const geometry = new THREE.ConeGeometry(0.12 + random() * 0.1, length, 4);
    geometry.translate(0, length / 2, 0);
    // Lean outward, away from where the explorer stands.
    geometry.rotateX(0.15 + random() * 0.25);
    geometry.rotateY(Math.PI / 2 - angle);
    const spot = surface(tower, angle, top, 1.0);
    geometry.translate(spot.x, top - 0.05, spot.z);
    parts.push(colored(geometry, shade(palette.bark[splinter % palette.bark.length], random, 0.05)));
  }
  const ring = new THREE.Mesh(new THREE.RingGeometry(radius * 0.78, radius * 1.02, 28),
    new THREE.MeshBasicMaterial({ color: 0xff5a1a, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(x, top + 0.03, z);
  tree.add(ring);
  return ring;
}

let glowMap = null;
// A soft radial blob for fire halos.
export function glowTexture() {
  if (glowMap) return glowMap;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const context = canvas.getContext('2d');
  const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.35, 'rgba(255,255,255,0.45)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 64, 64);
  glowMap = new THREE.CanvasTexture(canvas);
  return glowMap;
}

const EMBERS = 90;
const FIRE_LIGHTS = 4;

// Smouldering hollows up the dead trunk: glowing coals, flickering flames, a warm halo, and rising embers.
function burningSpots(tree, tower, peak, random, fitsAt) {
  const { bottom } = tower;
  const spots = [];
  for (let y = bottom + 11; y < peak - 1.5 && spots.length < 10; y += 2.6 + random() * 2.2) {
    for (let attempt = 0; attempt < 10; attempt++) {
      const angle = random() * Math.PI * 2;
      const out = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
      const centre = surface(tower, angle, y);
      if (!fitsAt(centre.clone().addScaledVector(out, 0.5).add(tree.position), 0.6)) continue;
      spots.push({ centre, out, angle });
      break;
    }
  }

  const additive = (color, opacity = 1) => new THREE.MeshBasicMaterial({
    color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const facing = (angle) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2 - angle);
  const views = spots.map(({ centre, out, angle }, index) => {
    const spot = new THREE.Group();
    spot.position.copy(centre);
    spot.quaternion.copy(facing(angle));
    tree.add(spot);
    // Local axes: +z points out of the bark, +x along it.
    const hollow = new THREE.Mesh(new THREE.SphereGeometry(0.5, 8, 6), new THREE.MeshBasicMaterial({ color: 0x120806 }));
    hollow.scale.set(0.9, 1.5, 0.3);
    hollow.position.z = 0.03;
    const coals = new THREE.Mesh(new THREE.SphereGeometry(0.34, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff6a1a }));
    coals.scale.set(0.8, 1.2, 0.3);
    coals.position.set(0, -0.15, 0.1);
    spot.add(hollow, coals);
    const flames = [];
    // Outer red-orange tongues, then a hotter yellow core in front.
    for (let flame = 0; flame < 7; flame++) {
      const inner = flame >= 4;
      const height = inner ? 0.6 + random() * 0.3 : 0.9 + random() * 0.6;
      const geometry = new THREE.ConeGeometry(inner ? 0.12 : 0.2, height, 6);
      geometry.translate(0, height / 2, 0);
      const cone = new THREE.Mesh(geometry, additive(inner ? 0xffe08a : flame % 2 ? 0xff4a14 : 0xff8a2a, inner ? 0.9 : 0.7));
      cone.position.set((inner ? flame - 5 : flame - 1.5) * (inner ? 0.16 : 0.2), -0.5, 0.2 + (inner ? 0.08 : 0));
      spot.add(cone);
      flames.push({ cone, seed: random() * 10, size: 0.8 + random() * 0.4 });
    }
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTexture(), color: 0xff7a2a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    halo.position.set(0, 0, 0.5);
    halo.scale.setScalar(2.4);
    spot.add(halo);
    let light = null;
    if (index < FIRE_LIGHTS) {
      light = new THREE.PointLight(0xff7a30, 10, 6, 1.6);
      light.position.set(0, 0.1, 0.9);
      spot.add(light);
    }
    return { coals, flames, halo, light, origin: centre.clone().addScaledVector(out, 0.3), out };
  });

  const positions = new Float32Array(EMBERS * 3);
  const colors = new Float32Array(EMBERS * 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const embers = new THREE.Points(geometry, new THREE.PointsMaterial({
    size: 0.1, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  embers.frustumCulled = false;
  if (views.length) tree.add(embers);
  const ember = new THREE.Color(0xffa040);
  const particles = Array.from({ length: EMBERS }, () => ({ age: 1, life: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 }));

  return {
    points: views.map(({ origin }) => origin),
    update(seconds, dt) {
      for (const [index, view] of views.entries()) {
        const t = seconds * 9 + index * 2.3;
        const flicker = 0.75 + Math.sin(t) * 0.12 + Math.sin(t * 2.7 + 1) * 0.08 + Math.sin(t * 5.1) * 0.05;
        for (const { cone, seed, size } of view.flames) {
          const lick = Math.sin(seconds * 11 + seed) * 0.5 + Math.sin(seconds * 17 + seed * 2) * 0.5;
          cone.scale.set(size * (1 - lick * 0.12), size * flicker * (1 + lick * 0.3), size);
          cone.rotation.z = Math.sin(seconds * 6 + seed) * 0.18;
        }
        view.coals.material.color.setHSL(0.05 + flicker * 0.03, 1, 0.42 + flicker * 0.12);
        view.halo.material.opacity = 0.55 + (flicker - 0.75) * 1.6;
        view.halo.scale.setScalar(2.2 + flicker * 0.5);
        if (view.light) view.light.intensity = 10 * flicker;
      }
      if (!views.length) return;
      for (const [index, particle] of particles.entries()) {
        particle.age += dt;
        if (particle.age >= particle.life) {
          const { origin, out } = views[Math.floor(Math.random() * views.length)];
          Object.assign(particle, {
            age: 0, life: 0.9 + Math.random() * 1.3,
            x: origin.x + (Math.random() - 0.5) * 0.4, y: origin.y - 0.2, z: origin.z + (Math.random() - 0.5) * 0.4,
            vx: out.x * 0.35 + (Math.random() - 0.5) * 0.3, vy: 0.9 + Math.random() * 0.8, vz: out.z * 0.35 + (Math.random() - 0.5) * 0.3,
          });
        }
        particle.x += (particle.vx + Math.sin(seconds * 3 + index) * 0.2) * dt;
        particle.y += particle.vy * dt;
        particle.z += (particle.vz + Math.cos(seconds * 3 + index) * 0.2) * dt;
        positions.set([particle.x, particle.y, particle.z], index * 3);
        // Additive blending: fading the colour to black fades the ember out.
        const fade = Math.max(0, 1 - particle.age / particle.life);
        colors.set([ember.r * fade, ember.g * fade * fade, ember.b * fade * fade], index * 3);
      }
      geometry.attributes.position.needsUpdate = true;
      geometry.attributes.color.needsUpdate = true;
    },
  };
}

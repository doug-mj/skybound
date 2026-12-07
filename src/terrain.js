import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const DEFAULT_TERRAIN = {
  grass: [0x7cbf5f, 0x8ccb66, 0x6fb15a],
  soil: 0x8a5d3b,
  rock: [0x857a6c, 0x74695d, 0x948a7b],
  flowers: [0xfff4d6, 0xffd34d, 0xf39bb5],
};

// Small seeded generator so every island keeps the same look between visits.
export function createRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Hash a position so duplicated vertices (seams, shared edges) always move together.
export function hash(x, y, z, seed) {
  const n = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + seed * 17.3) * 43758.5453;
  return n - Math.floor(n);
}

// A rounded, slightly wobbly outline around the island's collision rectangle. Its points stay within
// `MAX_OVERHANG` outside the rectangle and never cut its corners by more than `MAX_CORNER_CUT`, so the
// grass you see is almost exactly the ground you can stand on.
export const MAX_OVERHANG = 0.16;
export const MAX_CORNER_CUT = 0.2;

export function islandOutline({ width, depth }, random) {
  const halfX = width / 2 + 0.06;
  const halfZ = depth / 2 + 0.06;
  const outline = [];
  // Walk a rounded rectangle corner by corner; each corner gets its own radius.
  const corners = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
  for (const [corner, [sx, sz]] of corners.entries()) {
    const radius = Math.min(0.45, Math.min(halfX, halfZ) * 0.5) * (0.4 + random() * 0.6);
    const cx = sx * (halfX - radius);
    const cz = sz * (halfZ - radius);
    const start = corner * Math.PI / 2;
    for (let step = 0; step <= 3; step++) {
      const angle = start + (step / 3) * Math.PI / 2;
      outline.push({ x: cx + Math.cos(angle) * radius, z: cz + Math.sin(angle) * radius });
    }
    // Then the straight edge to the next corner, split so it can wobble.
    const [nx, nz] = corners[(corner + 1) % 4];
    const edgeLength = corner % 2 === 0 ? halfX * 2 : halfZ * 2;
    const splits = Math.max(1, Math.round(edgeLength / 0.6));
    const from = outline.at(-1);
    const nextRadius = Math.min(halfX, halfZ) * 0.15;
    const to = corner % 2 === 0
      ? { x: nx * (halfX - nextRadius), z: from.z }
      : { x: from.x, z: nz * (halfZ - nextRadius) };
    for (let split = 1; split < splits; split++) {
      const t = split / splits;
      const inward = random() * 0.08;
      outline.push({
        x: from.x + (to.x - from.x) * t - (corner % 2 === 0 ? 0 : Math.sign(from.x) * inward),
        z: from.z + (to.z - from.z) * t - (corner % 2 === 0 ? Math.sign(from.z) * inward : 0),
      });
    }
  }
  return outline;
}

export function shade(color, random, amount) {
  return new THREE.Color(color).offsetHSL((random() - 0.5) * 0.02, 0, (random() - 0.5) * amount);
}

// Give each triangle one colour for a faceted low-poly look. `pick` gets the face centre.
export function paintFaces(geometry, pick) {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  const { count } = flat.attributes.position;
  const colors = new Float32Array(count * 3);
  const position = flat.attributes.position;
  for (let face = 0; face < count; face += 3) {
    const centre = (get) => (get.call(position, face) + get.call(position, face + 1) + get.call(position, face + 2)) / 3;
    const color = pick(centre(position.getY), face / 3, centre(position.getX), centre(position.getZ));
    for (let corner = 0; corner < 3; corner++) color.toArray(colors, (face + corner) * 3);
  }
  flat.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  if (flat.attributes.uv) flat.deleteAttribute('uv');
  flat.computeVertexNormals();
  return flat;
}

// A flat-topped slab following `outline`, from y = 0 down to -thickness. The bottom edge is ragged.
function slab(outline, scale, top, thickness, ragged, seed) {
  const shape = new THREE.Shape(outline.map(({ x, z }) => new THREE.Vector2(x * scale, -z * scale)));
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, top - thickness, 0);
  const position = geometry.attributes.position;
  for (let index = 0; index < position.count; index++) {
    const x = position.getX(index);
    const y = position.getY(index);
    const z = position.getZ(index);
    if (y < top - thickness + 0.001) position.setY(index, y - hash(x, 0, z, seed) * ragged);
  }
  return geometry;
}

// The rocky underside: rings of the outline shrinking toward a drifting, lumpy tip.
function underside(outline, height, top, random, seed) {
  const rings = 5;
  const lean = { x: (random() - 0.5) * 0.5, z: (random() - 0.5) * 0.5 };
  const vertices = [];
  const ring = (step) => {
    const t = step / rings;
    const scale = 0.94 * (1 - t) ** 1.25 + 0.05;
    const y = top - t * height;
    return outline.map(({ x, z }, index) => {
      const bump = 1 + (hash(index, step, 0, seed) - 0.5) * (step === 0 ? 0 : 0.35);
      return new THREE.Vector3(x * scale * bump + lean.x * t * t, y + (hash(index, step, 1, seed) - 0.5) * 0.18 * (step > 0), z * scale * bump + lean.z * t * t);
    });
  };
  const levels = Array.from({ length: rings }, (_, step) => ring(step));
  const tip = new THREE.Vector3(lean.x, top - height - 0.15 - random() * 0.3, lean.z);
  const push = (...corners) => corners.forEach(corner => vertices.push(corner.x, corner.y, corner.z));
  for (let step = 0; step < rings; step++) {
    const upper = levels[step];
    const lower = levels[step + 1];
    for (let index = 0; index < upper.length; index++) {
      const next = (index + 1) % upper.length;
      if (lower) {
        push(upper[index], upper[next], lower[index]);
        push(upper[next], lower[next], lower[index]);
      } else {
        push(upper[index], upper[next], tip);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  // Triangles above wind clockwise seen from outside; flip them so normals face out.
  const position = geometry.attributes.position;
  for (let face = 0; face < position.count; face += 3) {
    const [ax, ay, az] = [position.getX(face + 1), position.getY(face + 1), position.getZ(face + 1)];
    position.setXYZ(face + 1, position.getX(face + 2), position.getY(face + 2), position.getZ(face + 2));
    position.setXYZ(face + 2, ax, ay, az);
  }
  return geometry;
}

export function boulder(radius, x, y, z, seed) {
  const geometry = new THREE.DodecahedronGeometry(radius, 0);
  const position = geometry.attributes.position;
  for (let index = 0; index < position.count; index++) {
    const px = position.getX(index);
    const py = position.getY(index);
    const pz = position.getZ(index);
    const bump = 0.8 + hash(Math.round(px * 100), Math.round(py * 100), Math.round(pz * 100), seed) * 0.4;
    position.setXYZ(index, px * bump, py * bump * 0.8, pz * bump);
  }
  geometry.translate(x, y, z);
  return geometry;
}

export function colored(geometry, color) {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  if (flat.attributes.uv) flat.deleteAttribute('uv');
  if (flat.attributes.normal) flat.deleteAttribute('normal');
  const colors = new Float32Array(flat.attributes.position.count * 3);
  for (let index = 0; index < colors.length; index += 3) color.toArray(colors, index);
  flat.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return flat;
}

// Builds one island's meshes into `piece`. Returns the grass cap so effects can tint it.
// A wobbly circle, for round islands such as the rock a giant tree grows from.
export function roundOutline(radius, random, points = 18) {
  return Array.from({ length: points }, (_, index) => {
    const angle = index / points * Math.PI * 2;
    const reach = radius * (0.92 + random() * 0.12);
    return { x: Math.cos(angle) * reach, z: Math.sin(angle) * reach };
  });
}

// `outline` and `rockHeight` override the island's usual shape and depth.
export function buildIsland(piece, island, terrain, seed, { clear = [], outline: shape, rockHeight: depthOverride } = {}) {
  const random = createRandom(seed);
  const palette = { ...DEFAULT_TERRAIN, ...terrain };
  const { width, depth } = island;
  const size = Math.min(width, depth);
  const outline = shape ?? islandOutline(island, random);
  const grassBase = island.shortcut ? island.color : palette.grass[Math.floor(random() * palette.grass.length)];

  const cap = paintFaces(slab(outline, 1, 0, 0.16, 0.1, seed), (y) => (y > -0.01 ? shade(grassBase, random, 0.025) : shade(new THREE.Color(grassBase).multiplyScalar(0.82), random, 0.07)));
  const capMesh = new THREE.Mesh(cap, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true }));
  capMesh.castShadow = true;
  capMesh.receiveShadow = true;
  piece.add(capMesh);

  const soilHeight = 0.28 + random() * 0.14;
  const soil = paintFaces(slab(outline, 0.97, -0.14, soilHeight, 0.12, seed + 1), () => shade(palette.soil, random, 0.08));
  const rockHeight = depthOverride ?? Math.min(4.2, 1.1 + size * 0.45 + random() * 1.1);
  const rockTop = -0.1 - soilHeight;
  const rockColors = palette.rock;
  const rock = paintFaces(underside(outline, rockHeight, rockTop, random, seed), (y) => {
    // Horizontal strata with a little per-face noise.
    const band = Math.floor((rockTop - y) / 0.45 + hash(0, y, 0, seed) * 0.6);
    return shade(rockColors[Math.abs(band) % rockColors.length], random, 0.1);
  });
  const parts = [soil, rock];

  // A couple of loose boulders cling to the underside on bigger islands.
  const chunks = Math.floor(random() * (size > 2.5 ? 3 : 2));
  for (let chunk = 0; chunk < chunks; chunk++) {
    const angle = random() * Math.PI * 2;
    const reach = 0.35 + random() * 0.25;
    const radius = 0.14 + random() * size * 0.07;
    parts.push(colored(boulder(radius, Math.cos(angle) * width * reach * 0.5, rockTop - 0.3 - random() * rockHeight * 0.35,
      Math.sin(angle) * depth * reach * 0.5, seed + chunk), shade(rockColors[chunk % rockColors.length], random, 0.1)));
  }

  // Grass tufts, pebbles, and flowers scattered over the top, kept clear of trees and other props.
  const area = width * depth;
  const props = Math.round(area * 1.6) + 2;
  const blocked = (x, z) => clear.some(spot => Math.hypot(x - spot.x, z - spot.z) < spot.radius);
  for (let prop = 0, tries = 0; prop < props && tries < props * 6; tries++) {
    const x = (random() - 0.5) * (width - 0.35);
    const z = (random() - 0.5) * (depth - 0.35);
    if (blocked(x, z)) continue;
    prop++;
    const kind = random();
    if (kind < 0.55) {
      const color = shade(new THREE.Color(grassBase).multiplyScalar(0.85 + random() * 0.3), random, 0.05);
      for (let blade = 0; blade < 3; blade++) {
        const geometry = new THREE.ConeGeometry(0.035, 0.14 + random() * 0.12, 3);
        geometry.rotateZ((random() - 0.5) * 0.6);
        geometry.translate(x + (random() - 0.5) * 0.12, 0.07, z + (random() - 0.5) * 0.12);
        parts.push(colored(geometry, color));
      }
    } else if (kind < 0.8 || !palette.flowers.length) {
      parts.push(colored(boulder(0.05 + random() * 0.07, x, 0.02, z, seed + prop), shade(rockColors[0], random, 0.15)));
    } else {
      const geometry = new THREE.OctahedronGeometry(0.05, 0);
      geometry.translate(x, 0.12, z);
      parts.push(colored(geometry, new THREE.Color(palette.flowers[Math.floor(random() * palette.flowers.length)])));
      const stem = new THREE.CylinderGeometry(0.012, 0.012, 0.12, 3);
      stem.translate(x, 0.06, z);
      parts.push(colored(stem, new THREE.Color(grassBase).multiplyScalar(0.7)));
    }
  }

  const body = mergeGeometries(parts.map(part => {
    if (!part.attributes.normal) part.computeVertexNormals();
    return part;
  }));
  const bodyMesh = new THREE.Mesh(body, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true }));
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  piece.add(bodyMesh);
  return { cap: capMesh, outline };
}

import * as THREE from 'three';

// Seeded so the skyline is the same on every visit.
function random(seed) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

const LIGHT = new THREE.Vector3(0.5, 0.6, 0.62).normalize();
const normal = new THREE.Vector3();

// Bakes soft side lighting and a height gradient into vertex colours, since the backdrop is unlit.
function shade(geometry, low, high, dark = 0.45) {
  geometry.computeVertexNormals();
  const positions = geometry.attributes.position;
  const normals = geometry.attributes.normal;
  const colors = new Float32Array(positions.count * 3);
  for (let index = 0; index < positions.count; index++) {
    normal.fromBufferAttribute(normals, index);
    const lift = THREE.MathUtils.clamp((positions.getY(index) - low) / (high - low), 0, 1);
    const value = (dark + (1 - dark) * Math.max(0, normal.dot(LIGHT))) * (0.8 + lift * 0.3);
    // Upward faces (island tops and crowns) pick up a hint of green.
    const grass = normal.y > 0.75 ? 1 : 0;
    colors.set([value * (1 - grass * 0.16), value * (1 + grass * 0.1), value * (1 - grass * 0.22)], index * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

function mountainRange(rand, radius, low, high, peaks) {
  const segments = 220;
  const phases = Array.from({ length: 4 }, () => rand() * Math.PI * 2);
  const positions = [];
  const indices = [];
  for (let index = 0; index <= segments; index++) {
    const angle = (index / segments) * Math.PI * 2;
    // Ridged noise from a few sine octaves gives sharp peaks and soft valleys.
    let ridge = 0;
    for (let octave = 0; octave < 4; octave++) {
      const wave = Math.sin(angle * peaks * 2 ** octave + phases[octave]);
      ridge += (1 - Math.abs(wave)) ** 2 / 2 ** octave;
    }
    const height = low + (high - low) * Math.min(1, ridge / 1.6) + (rand() - 0.5) * 1.5;
    const x = Math.sin(angle) * radius;
    const z = Math.cos(angle) * radius;
    positions.push(x, -60, z, x * 1.02, height, z * 1.02);
    if (index < segments) {
      const base = index * 2;
      indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  return shade(geometry, -10, high);
}

// One archtree: a ribbed trunk that flares into roots below and splits into a few heavy boughs under a wide crown.
function archtree(rand, height, radius) {
  const parts = [];
  const twist = (rand() - 0.5) * 3;
  const ribs = 6 + Math.floor(rand() * 4);
  const trunk = new THREE.CylinderGeometry(radius * 0.55, radius, height, 18, 28, true);
  const positions = trunk.attributes.position;
  for (let index = 0; index < positions.count; index++) {
    const y = positions.getY(index);
    const t = y / height + 0.5;
    const angle = Math.atan2(positions.getX(index), positions.getZ(index));
    const roots = 1 + 2.2 * (1 - t) ** 9;
    const ribbing = 1 + 0.2 * Math.sin(angle * ribs + t * twist);
    const scale = roots * ribbing;
    const lean = Math.sin(t * 2.4 + twist) * radius * 0.5;
    positions.setX(index, positions.getX(index) * scale + lean);
    positions.setZ(index, positions.getZ(index) * scale);
  }
  trunk.translate(0, height / 2, 0);
  parts.push(trunk);
  const crownY = height;
  const topX = Math.sin(2.4 + twist) * radius * 0.5;
  for (let bough = 0; bough < 4; bough++) {
    const angle = bough * 1.7 + rand() * 0.8;
    const length = height * (0.14 + rand() * 0.08);
    const branch = new THREE.CylinderGeometry(radius * 0.12, radius * 0.3, length, 7, 1, true);
    branch.translate(0, length / 2, 0);
    branch.rotateZ(-0.75 - rand() * 0.35);
    branch.rotateY(angle);
    branch.translate(topX, crownY - height * (0.1 + bough * 0.04), 0);
    parts.push(branch);
  }
  for (let puff = 0; puff < 7; puff++) {
    const angle = puff * 2.1 + rand();
    const spread = puff === 0 ? 0 : radius * (2.2 + rand() * 1.6);
    const leaves = new THREE.IcosahedronGeometry(radius * (2.2 + rand() * 1.2), 1);
    leaves.scale(1, 0.42 + rand() * 0.15, 1);
    leaves.translate(topX + Math.sin(angle) * spread, crownY + height * 0.02 + rand() * radius * 1.4, Math.cos(angle) * spread);
    parts.push(leaves);
  }
  // Little islands drift in a loose spiral around the trunk, like the ones the player climbs.
  const islands = 5 + Math.floor(rand() * 4);
  let angle = rand() * Math.PI * 2;
  for (let index = 0; index < islands; index++) {
    const t = 0.2 + (index / islands) * 0.6 + rand() * 0.05;
    const size = radius * (0.5 + rand() * 0.45);
    const reach = radius * (1 - 0.45 * t) * 1.2 + size + rand() * radius * 0.8;
    const x = Math.sin(t * 2.4 + twist) * radius * 0.5 + Math.sin(angle) * reach;
    const z = Math.cos(angle) * reach;
    const y = t * height;
    parts.push(floatingIsland(rand, size).translate(x, y, z));
    if (rand() < 0.5) {
      const pine = new THREE.ConeGeometry(size * 0.28, size * 0.95, 5);
      pine.translate(x + (rand() - 0.5) * size, y + size * 0.47, z + (rand() - 0.5) * size);
      parts.push(pine);
    }
    angle += 1 + rand() * 0.9;
  }
  return parts.map((part) => shade(part.index ? part.toNonIndexed() : part, 0, height));
}

// A flat-topped island tapering to a rocky point below.
function floatingIsland(rand, size) {
  const island = new THREE.CylinderGeometry(size, size * 0.12, size * 1.5, 7, 3);
  const positions = island.attributes.position;
  for (let index = 0; index < positions.count; index++) {
    const y = positions.getY(index);
    if (y > size * 0.7) continue;
    // The first ring below the top flares back out into a soil band, so the silhouette reads as an island, not a cone.
    const wobble = (y > 0 ? 1.3 : 0.8 + rand() * 0.35);
    positions.setX(index, positions.getX(index) * wobble);
    positions.setZ(index, positions.getZ(index) * wobble);
  }
  island.translate(0, -size * 0.75, 0);
  return island;
}

function mistTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 2;
  canvas.height = 128;
  const context = canvas.getContext('2d');
  const gradient = context.createLinearGradient(0, 0, 0, 128);
  // alphaMap reads brightness, so the fade is drawn from black to white.
  gradient.addColorStop(0, '#000');
  gradient.addColorStop(0.3, '#2e2e2e');
  gradient.addColorStop(0.65, '#b3b3b3');
  gradient.addColorStop(1, '#fff');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 2, 128);
  return new THREE.CanvasTexture(canvas);
}

// The far-off world: hazy mountains and a forest of colossal archtrees rising from a sea of mist.
// Everything is tinted from the sky colour every frame, so it darkens with storms and flashes with lightning.
export function createBackdrop() {
  const group = new THREE.Group();
  const layers = [];
  const rand = random(7);

  function layer(haze, tone, transparent = false) {
    const material = new THREE.MeshBasicMaterial({
      vertexColors: !transparent, fog: false, transparent, depthWrite: !transparent,
      side: transparent ? THREE.BackSide : THREE.FrontSide,
    });
    layers.push({ material, haze, tone: new THREE.Color(tone) });
    return material;
  }

  const add = (geometry, material) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    group.add(mesh);
    return mesh;
  };

  add(mountainRange(rand, 182, 18, 72, 3), layer(0.6, 0x6f7f9a));
  add(mountainRange(rand, 165, 6, 38, 5), layer(0.42, 0x52627a));

  const mist = mistTexture();
  const mistRing = (radius, top, haze) => {
    const material = layer(haze, 0xffffff, true);
    material.alphaMap = mist;
    const ring = add(new THREE.CylinderGeometry(radius, radius, top + 70, 64, 1, true), material);
    ring.position.y = (top - 70) / 2;
    ring.updateMatrix();
  };
  mistRing(158, 6, 1.05);

  const forest = (count, near, far, haze, tone, minHeight, girth) => {
    const material = layer(haze, tone);
    for (let index = 0; index < count; index++) {
      const angle = ((index + rand() * 0.7) / count) * Math.PI * 2;
      const distance = near + rand() * (far - near);
      const height = minHeight + rand() * 45;
      for (const part of archtree(rand, height, girth * (1 + rand()))) {
        const mesh = add(part, material);
        mesh.position.set(Math.sin(angle) * distance, -70, Math.cos(angle) * distance);
        mesh.updateMatrix();
      }
    }
  };
  forest(18, 136, 152, 0.5, 0x3c544c, 135, 2.6);
  mistRing(130, 4, 1.0);
  forest(9, 110, 124, 0.34, 0x2a3f39, 125, 2.1);
  mistRing(104, 0, 1.0);

  const scratch = new THREE.Color();
  const white = new THREE.Color(1, 1, 1);
  return {
    group,
    // Called each frame with the current sky colour (including lightning flashes).
    tint(skyColor) {
      for (const { material, haze, tone } of layers) {
        scratch.copy(tone).lerp(white, Math.min(1, haze));
        material.color.copy(skyColor).multiply(scratch);
        if (haze > 1) material.color.multiplyScalar(haze);
      }
    },
  };
}

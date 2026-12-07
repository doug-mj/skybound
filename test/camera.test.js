import assert from 'node:assert/strict';
import test from 'node:test';
import { PerspectiveCamera, Vector3 } from 'three';
import { createCameraRig, ROTATE_KEYS } from '../src/camera.js';

const player = { x: 0, y: 0, z: 0 };
const up = new Vector3(0, 1, 0);

for (const direction of [-1, 1]) {
  test(`camera tweens a ${direction === 1 ? 'left' : 'right'} quarter-turn without cutting the orbit`, () => {
    const camera = new PerspectiveCamera();
    const rig = createCameraRig(camera);
    rig.reset(player);
    const start = camera.position.clone();
    const advance = (dt) => {
      rig.advanceRotation(dt);
      rig.follow(player, dt);
    };

    rig.rotate(direction);
    advance(0);
    assert.ok(camera.position.distanceTo(start) < 1e-10);

    advance(0.35 / 4);
    const expected = start.clone().applyAxisAngle(up, direction * Math.PI / 2 * 0.15625);
    assert.ok(camera.position.distanceTo(expected) < 1e-10, 'first quarter of the tween should ease in');
    assert.ok(Math.abs(camera.position.length() - start.length()) < 1e-10);
    assert.equal(camera.position.y, start.y);

    advance(0.35 * 3 / 4);
    const finish = start.clone().applyAxisAngle(up, direction * Math.PI / 2);
    assert.ok(camera.position.distanceTo(finish) < 1e-10, 'turn must end at exactly 90 degrees');
    advance(1);
    assert.ok(camera.position.distanceTo(finish) < 1e-10);
  });
}

for (const [code, side] of [['KeyQ', 'left'], ['KeyE', 'right']]) {
  test(`${code} orbits the camera so the view turns 90 degrees to the ${side}`, () => {
    const camera = new PerspectiveCamera();
    const rig = createCameraRig(camera);
    rig.reset(player);
    const before = camera.getWorldDirection(new Vector3()).setY(0).normalize();
    const screenRight = before.clone().cross(up);
    rig.rotate(ROTATE_KEYS[code]);
    rig.advanceRotation(1);
    rig.follow(player, 1);
    const after = camera.getWorldDirection(new Vector3()).setY(0).normalize();
    const expected = screenRight.multiplyScalar(side === 'left' ? -1 : 1);
    assert.ok(after.distanceTo(expected) < 1e-10, `${code} should face the old screen ${side}`);
  });
}

test('movement stays aligned with the rendered camera throughout a turn', () => {
  const camera = new PerspectiveCamera();
  const rig = createCameraRig(camera);
  rig.reset(player);
  rig.rotate(1);

  for (let frame = 0; frame < 60; frame++) {
    rig.advanceRotation(1 / 120);
    rig.follow(player, 1 / 120);
    const forward = camera.getWorldDirection(new Vector3());
    forward.y = 0;
    forward.normalize();
    const right = forward.clone().cross(up);

    for (const [x, z] of [[0, -1], [1, 0], [0, 1], [-1, 0], [1, -1], [0, 0]]) {
      const movement = rig.getMovement(x, z);
      const actual = new Vector3(movement.x, 0, movement.z);
      const expected = right.clone().multiplyScalar(x).addScaledVector(forward, -z);
      assert.ok(actual.distanceTo(expected) < 1e-10);
      assert.ok(Math.abs(actual.length() - Math.hypot(x, z)) < 1e-10);
    }
  }
});

test('rapid turns accumulate, reversals stay continuous, and reset cancels the tween', () => {
  const camera = new PerspectiveCamera();
  const rig = createCameraRig(camera);
  rig.reset(player);
  const start = camera.position.clone();
  const advance = (dt) => {
    rig.advanceRotation(dt);
    rig.follow(player, dt);
  };

  rig.rotate(1);
  advance(0.1);
  const partial = camera.position.clone();
  rig.rotate(1);
  advance(0);
  assert.ok(camera.position.distanceTo(partial) < 1e-10, 'retargeting should not snap');
  advance(0.35);
  assert.ok(camera.position.distanceTo(start.clone().applyAxisAngle(up, Math.PI)) < 1e-10);

  rig.rotate(-1);
  advance(0.35);
  assert.ok(camera.position.distanceTo(start.clone().applyAxisAngle(up, Math.PI / 2)) < 1e-10);
  rig.rotate(-1);
  advance(0.1);
  rig.rotate(1);
  advance(0.35);
  assert.ok(camera.position.distanceTo(start.clone().applyAxisAngle(up, Math.PI / 2)) < 1e-10);

  rig.rotate(1);
  advance(0.1);
  rig.reset(player);
  advance(1);
  assert.ok(camera.position.distanceTo(start) < 1e-10);
});

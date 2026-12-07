import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import { createAvatar } from '../src/avatar.js';
import { SPEED, STEP } from '../src/game.js';

test('running alternates planted feet and swings the arms opposite the legs', () => {
  const { group, animate } = createAvatar(() => {});
  const ankles = ['left-ankle', 'right-ankle'].map(name => group.getObjectByName(name));
  const shoulders = ['left-shoulder', 'right-shoulder'].map(name => group.getObjectByName(name));
  const previous = ankles.map(() => new Vector3());
  const plantedFrames = [0, 0];
  const oppositeSwing = [false, false];

  for (let frame = 0; frame < 120; frame++) {
    group.position.z -= SPEED * STEP;
    animate(STEP, SPEED, false);

    for (const [index, ankle] of ankles.entries()) {
      const foot = ankle.getWorldPosition(new Vector3());
      if (frame > 30) {
        if (Math.abs(foot.y - 0.065) < 0.001 && foot.distanceTo(previous[index]) < 0.001) {
          plantedFrames[index]++;
        }
        if (foot.z < group.position.z - 0.2 && shoulders[index].rotation.x < -0.3
          && shoulders[1 - index].rotation.x > 0.3) {
          oppositeSwing[index] = true;
        }
      }
      previous[index].copy(foot);
    }
  }

  assert.ok(plantedFrames.every(count => count > 10), `planted frames: ${plantedFrames}`);
  assert.deepEqual(oppositeSwing, [true, true]);
});

test('the avatar settles when movement stops and does not run in midair', () => {
  const { group, animate, resetPose } = createAvatar(() => {});
  const ankle = group.getObjectByName('left-ankle');
  const shoulder = group.getObjectByName('left-shoulder');
  const anklePosition = () => group.worldToLocal(ankle.getWorldPosition(new Vector3()));
  const idleFoot = anklePosition();

  for (let frame = 0; frame < 60; frame++) animate(STEP, SPEED, false);
  for (let frame = 0; frame < 60; frame++) {
    group.position.x += STEP;
    animate(STEP, 0, false);
  }
  assert.ok(anklePosition().distanceTo(idleFoot) < 0.001);
  assert.ok(Math.abs(shoulder.rotation.x) < 0.001);

  for (let frame = 0; frame < 60; frame++) animate(STEP, SPEED, true);
  const airborneFoot = anklePosition();
  assert.ok(airborneFoot.y > idleFoot.y + 0.15);
  assert.ok(Math.abs(shoulder.rotation.z) > 0.3);
  for (let frame = 0; frame < 30; frame++) animate(STEP, SPEED, true);
  assert.ok(anklePosition().distanceTo(airborneFoot) < 0.001);

  resetPose();
  assert.ok(anklePosition().distanceTo(idleFoot) < 1e-10);
});

test('turning sweeps through intermediate headings along the shortest arc', () => {
  const { group, face, resetPose } = createAvatar(() => {});
  const right = -Math.PI / 2;
  face(right, STEP);
  assert.ok(group.rotation.y < 0 && group.rotation.y > right, 'first frame should only start the turn');
  for (let frame = 0; frame < 30; frame++) face(right, STEP);
  assert.ok(Math.abs(group.rotation.y - right) < 0.02, `quarter-turn is within 1 degree after 0.25s: ${group.rotation.y}`);

  // From facing right, turning to face backward must go clockwise, not the long way round.
  const back = Math.PI;
  const before = group.rotation.y;
  face(back, STEP);
  assert.ok(group.rotation.y < before, 'should keep turning clockwise');
  for (let frame = 0; frame < 60; frame++) face(back, STEP);
  assert.ok(Math.abs(Math.sin(group.rotation.y - back)) < 0.01);

  resetPose();
  assert.equal(group.rotation.y, 0);
});

test('running hips bob gently once per footstep without sharp jolts', () => {
  const { group, animate } = createAvatar(() => {});
  const hips = group.getObjectByName('hips');
  for (let frame = 0; frame < 120; frame++) animate(STEP, SPEED, false);
  const heights = [];
  for (let frame = 0; frame < 120; frame++) {
    animate(STEP, SPEED, false);
    heights.push(hips.position.y);
  }
  assert.ok(Math.max(...heights) - Math.min(...heights) < 0.025);
  const velocity = heights.slice(1).map((y, index) => y - heights[index]);
  const jolt = Math.max(...velocity.slice(1).map((v, index) => Math.abs(v - velocity[index])));
  assert.ok(jolt < 0.002, `hip acceleration spike ${jolt}`);
});

import { Group, MathUtils } from 'three';

const STRIDE_DISTANCE = 2.32;
const STANCE_FRACTION = 0.24;
const LEG_SEGMENT = 0.25;
const ANKLE_HEIGHT = 0.065;
const HIP_HEIGHT = ANKLE_HEIGHT + 2 * LEG_SEGMENT;
const TAU = 2 * Math.PI;
const TURN_RATE = 18;
const REACH = STRIDE_DISTANCE * STANCE_FRACTION / 2;
// Low enough that a planted foot at either end of its stance is reachable, so the hips never get yanked down.
const RUN_HIP_HEIGHT = ANKLE_HEIGHT + Math.sqrt((2 * LEG_SEGMENT) ** 2 - REACH ** 2);
const RUN_BOB = 0.018;
const { clamp, damp, lerp } = MathUtils;

export function createAvatar(box) {
  function pivot(parent, name, x = 0, y = 0) {
    const joint = new Group();
    joint.name = name;
    joint.position.set(x, y, 0);
    parent.add(joint);
    return joint;
  }

  const group = new Group();
  const hips = pivot(group, 'hips');
  const torso = pivot(hips, 'torso');
  const jacket = 0xe6614b;
  const skin = 0xffcc9c;
  const boots = 0x263952;
  const trousers = 0x3d526b;
  box(hips, 0.45, 0.15, 0.34, trousers, 0, 0.025, 0);
  box(torso, 0.54, 0.46, 0.43, jacket, 0, 0.24, 0);
  box(torso, 0.39, 0.3, 0.37, skin, 0, 0.61, 0);
  box(torso, 0.48, 0.13, 0.45, boots, 0, 0.775, 0);
  box(torso, 0.29, 0.29, 0.16, 0xffd273, 0, 0.25, 0.26);

  const sides = [-1, 1].map((side) => {
    const name = side === -1 ? 'left' : 'right';
    const hip = pivot(hips, `${name}-hip`, side * 0.135);
    const knee = pivot(hip, `${name}-knee`, 0, -LEG_SEGMENT);
    const ankle = pivot(knee, `${name}-ankle`, 0, -LEG_SEGMENT);
    box(hip, 0.18, 0.27, 0.21, trousers, 0, -0.125, 0);
    box(knee, 0.16, 0.25, 0.18, trousers, 0, -0.125, 0);
    box(ankle, 0.19, 2 * ANKLE_HEIGHT, 0.29, boots, 0, 0, -0.05);

    const shoulder = pivot(torso, `${name}-shoulder`, side * 0.33, 0.39);
    const elbow = pivot(shoulder, `${name}-elbow`, 0, -0.215);
    box(shoulder, 0.165, 0.23, 0.185, jacket, 0, -0.095, 0);
    box(elbow, 0.145, 0.15, 0.165, jacket, 0, -0.055, 0);
    box(elbow, 0.135, 0.1, 0.15, skin, 0, -0.156, 0);
    return { side, hip, knee, ankle, shoulder, elbow };
  });

  let phase = 0;
  let run = 0;
  let air = 0;

  function applyPose() {
    const stride = (phase + 0.25 - STANCE_FRACTION / 2) * TAU;
    torso.rotation.x = lerp(-0.14 * run, -0.16, air);
    torso.rotation.y = 0.13 * run * (1 - air) * Math.cos(stride);
    const reach = REACH;
    const feet = sides.map(({ side }, index) => {
      const step = (phase + index * 0.5) % 1;
      const planted = step < STANCE_FRACTION;
      const recovery = clamp((step - STANCE_FRACTION) / (1 - STANCE_FRACTION), 0, 1);
      // Move the planted foot backward at the player's forward speed, then lift it for recovery.
      const travel = planted ? reach * (1 - 2 * step / STANCE_FRACTION)
        : lerp(-reach, reach, MathUtils.smoothstep(recovery, 0, 1));
      const lift = 0.2 * Math.sin(Math.PI * recovery) ** 2;
      return {
        forward: lerp(travel * run, side === -1 ? 0.23 : -0.17, air),
        height: ANKLE_HEIGHT + lerp(lift * run, side === -1 ? 0.23 : 0.16, air),
      };
    });

    // One smooth dip per footstep, lowest at mid-stance.
    const bob = RUN_BOB * (1 + Math.cos((phase - STANCE_FRACTION / 2) * TAU * 2)) / 2;
    hips.position.y = lerp(lerp(HIP_HEIGHT, RUN_HIP_HEIGHT - bob, run), 0.54, air);
    for (const { forward, height } of feet) {
      hips.position.y = Math.min(hips.position.y, height + Math.sqrt((2 * LEG_SEGMENT) ** 2 - forward ** 2));
    }

    for (const [index, { side, hip, knee, ankle, shoulder, elbow }] of sides.entries()) {
      const { forward, height } = feet[index];
      const down = hips.position.y - height;
      // Solve the two equal leg segments from hip to ankle and keep the sole level.
      knee.rotation.x = -2 * Math.acos(clamp(Math.hypot(forward, down) / (2 * LEG_SEGMENT), 0, 1));
      hip.rotation.x = Math.atan2(forward, down) - knee.rotation.x / 2;
      ankle.rotation.x = -hip.rotation.x - knee.rotation.x;

      const swing = Math.cos(stride + index * Math.PI);
      shoulder.rotation.x = lerp(-0.62 * swing * run, side === -1 ? 0.26 : 0.54, air);
      shoulder.rotation.z = side * lerp(0.11, 0.37, air);
      elbow.rotation.x = lerp(0.12 + (0.49 - 0.19 * swing) * run, 0.63, air);
    }
  }

  function animate(dt, speed, airborne) {
    if (!airborne) phase = (phase + speed * dt / STRIDE_DISTANCE) % 1;
    run = damp(run, !airborne && speed > 0 ? 1 : 0, 23, dt);
    air = damp(air, Number(airborne), 24, dt);
    applyPose();
  }

  // Ease toward the movement heading along the shortest arc, so turns sweep rather than snap.
  function face(heading, dt) {
    const turn = Math.atan2(Math.sin(heading - group.rotation.y), Math.cos(heading - group.rotation.y));
    group.rotation.y = MathUtils.euclideanModulo(
      group.rotation.y + turn * (1 - Math.exp(-TURN_RATE * dt)) + Math.PI, TAU) - Math.PI;
  }

  function resetPose() {
    group.rotation.y = 0;
    phase = 0;
    run = 0;
    air = 0;
    applyPose();
  }

  resetPose();
  return { group, animate, face, resetPose };
}

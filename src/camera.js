import { MathUtils, Vector3 } from 'three';

const TURN_DURATION = 0.35;
const QUARTER_TURN = Math.PI / 2;
const OFFSET = new Vector3(0.65, 4, 6.6);
const VIEW_DIRECTION = new Vector3(-0.65, -3.35, -10);
const UP = new Vector3(0, 1, 0);
// Q orbits the camera to the player's right (the view turns left); E orbits it to the left.
export const ROTATE_KEYS = { KeyQ: 1, KeyE: -1 };
const VIEW_YAW = Math.atan2(-VIEW_DIRECTION.x, -VIEW_DIRECTION.z);

export function createCameraRig(camera) {
  const focus = new Vector3();
  const targetFocus = new Vector3();
  const offset = new Vector3();
  const lookAt = new Vector3();
  let angle = 0;
  let from = 0;
  let target = 0;
  let elapsed = TURN_DURATION;

  function rotate(direction) {
    from = angle;
    target += direction * QUARTER_TURN;
    elapsed = 0;
  }

  function advanceRotation(dt) {
    elapsed = Math.min(elapsed + dt, TURN_DURATION);
    angle = MathUtils.lerp(from, target, MathUtils.smoothstep(elapsed / TURN_DURATION, 0, 1));
  }

  function follow(player, dt, snap = false) {
    targetFocus.set(player.x, Math.max(player.y, -1), player.z);
    focus.lerp(targetFocus, snap ? 1 : 1 - Math.exp(-9 * dt));
    // Smooth only the follow target; smoothing the orbit position would cut across the turn.
    offset.copy(OFFSET).applyAxisAngle(UP, angle);
    camera.position.copy(focus).add(offset);
    lookAt.copy(VIEW_DIRECTION).applyAxisAngle(UP, angle).add(camera.position);
    camera.lookAt(lookAt);
  }

  function getMovement(x, z) {
    const yaw = angle + VIEW_YAW;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    return { x: x * cos + z * sin, z: z * cos - x * sin };
  }

  function reset(player) {
    angle = 0;
    from = 0;
    target = 0;
    elapsed = TURN_DURATION;
    follow(player, 0, true);
  }

  return { rotate, advanceRotation, follow, getMovement, reset };
}

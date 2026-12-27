/**
 * The match from a camera on a player's chest.
 *
 * The camera hangs on the same skeleton everybody else sees, so every step,
 * jump, tackle and fall moves it by itself; nothing is shaken on purpose. Like
 * a real action camera it is steadied: it keeps the horizon while he runs and
 * lets go of it when he goes down.
 *
 * Blur comes from the picture's own movement. For every pixel the depth tells
 * where that point was one frame earlier, and the pixel is smeared along that
 * line for as long as a shutter would have been open. Standing still gives a
 * sharp picture, a sprint or a quick turn does not.
 */
import * as THREE from "three/webgpu";
import {
  Fn,
  Loop,
  float,
  int,
  interleavedGradientNoise,
  length,
  min,
  pass,
  screenCoordinate,
  smoothstep,
  step,
  uniform,
  uv,
  vec2,
  vec4,
} from "three/tsl";

type N = any; // TSL nodes chain at runtime; their static types add nothing here
export type Chest = {
  x: number;
  y: number;
  z: number;
  /** Out of the chest, and up along the back. */ fx: number;
  fy: number;
  fz: number;
  ux: number;
  uy: number;
  uz: number;
  /** Where his feet are. */ rootX: number;
  rootZ: number;
  down: boolean;
};

/** Seconds the shutter is open. */
const SHUTTER = 1 / 96;
/** The longest smear, as a share of the picture. */
const LONGEST = 0.028;
/** How far in front of the breastbone the lens sits, in metres. */
const OUT = 0.19;
const TAPS = 9;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v)),
  wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export function createBodycam(
  renderer: THREE.WebGPURenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  still: boolean,
) {
  /* ---------- the picture ---------- */
  const past = uniform(new THREE.Matrix4()),
    open = uniform(0),
    own = uniform(0.9),
    flat = renderer.coordinateSystem === THREE.WebGPUCoordinateSystem;
  const shot = pass(scene, camera),
    colour: N = shot.getTextureNode(),
    depth: N = shot.getTextureNode("depth");
  const pipeline = new THREE.RenderPipeline(renderer);
  pipeline.outputNode = Fn(() => {
    const at: N = uv(),
      d: N = depth.sample(at).r.toVar(),
      clip: N = vec4(at.x.mul(2).sub(1), at.y.oneMinus().mul(2).sub(1), flat ? d : d.mul(2).sub(1), 1),
      was: N = (past as N).mul(clip).toVar(),
      then: N = vec2(was.x.div(was.w).mul(0.5).add(0.5), was.y.div(was.w).mul(0.5).add(0.5).oneMinus());
    // His own arms travel with the lens: they stay sharp and never bleed into the grass behind them.
    const far: N = smoothstep(own, (own as N).add(float(1).sub(own).mul(0.25)), d),
      move: N = at.sub(then).mul(open).mul(far).toVar(),
      l: N = length(move).max(1e-6);
    move.mulAssign(min(float(LONGEST), l).div(l));
    const sum: N = vec4(0).toVar(),
      n: N = float(0).toVar(),
      grain: N = (interleavedGradientNoise as N)(screenCoordinate.xy);
    Loop({ start: int(0), end: int(TAPS), type: "int", condition: "<" }, ({ i }: N) => {
      const p: N = at.add(move.mul(float(i).add(grain).div(TAPS).sub(0.5))).clamp(0.001, 0.999),
        keep: N = far.lessThan(0.5).select(float(1), step(own, depth.sample(p).r));
      sum.addAssign(colour.sample(p).mul(keep));
      n.addAssign(keep);
    });
    return n.greaterThan(0.5).select(sum.div(n.max(1)), colour.sample(at));
  })();

  /* ---------- the mount ---------- */
  const off = { x: 0, y: 1.3, z: 0 },
    look = { yaw: 0, pitch: 0 },
    turn = new THREE.Quaternion(),
    body = new THREE.Quaternion(),
    steady = new THREE.Quaternion(),
    basis = new THREE.Matrix4(),
    e = new THREE.Euler(0, 0, 0, "YXZ"),
    X = new THREE.Vector3(),
    Y = new THREE.Vector3(),
    Z = new THREE.Vector3(),
    before = new THREE.Matrix4(),
    now = new THREE.Matrix4();
  let loose = 0,
    fresh = true,
    tall = 0;
  const ease = (a: number, b: number, time: number, dt: number) => b + (a - b) * Math.exp(-dt / time);

  /** The lens takes in more of the ground on a narrow screen, so the ball at his feet stays in the picture. */
  const lens = (aspect: number) => (aspect < 1 ? 92 : aspect < 1.4 ? 82 : 74);

  const place = (c: Chest, ball: { x: number; y: number; z: number }, has: boolean, dt: number, cut: boolean) => {
    if (cut || fresh) fresh = true;
    const step = fresh ? 1e3 : dt;
    // Where the lens is, measured from his feet: the feet move smoothly, the rest is his own stride.
    const px = c.x + c.fx * OUT - c.rootX,
      py = c.y + c.fy * OUT,
      pz = c.z + c.fz * OUT - c.rootZ,
      bob = still ? 0.6 : 0.035;
    off.x = ease(off.x, px, still ? 0.3 : 0.05, step);
    off.y = ease(off.y, py, c.down ? 0.03 : bob, step);
    off.z = ease(off.z, pz, still ? 0.3 : 0.05, step);
    const x = c.rootX + off.x,
      y = Math.max(0.17, off.y),
      z = c.rootZ + off.z,
      dx = ball.x - x,
      dz = ball.z - z,
      gap = Math.hypot(dx, dz),
      near = clamp(1 - (gap - 1.2) / 9, 0, 1);
    // He faces where his chest faces, and turns towards the ball as far as a body can.
    const front = Math.atan2(c.fx, c.fz),
      aside = gap > 0.35 ? clamp(wrap(Math.atan2(dx, dz) - front), -0.95, 0.95) * 0.8 : 0,
      yaw = front + aside;
    const dip = clamp(Math.atan2(ball.y - y, Math.max(0.45, gap)), -0.72, 0.5),
      pitch = clamp(-0.1 + (dip + 0.1) * (has ? 0.72 : 0.2 + 0.4 * near), -0.62, 0.42);
    look.yaw = fresh ? yaw : look.yaw + wrap(yaw - look.yaw) * (1 - Math.exp(-dt / (still ? 0.5 : 0.17)));
    look.pitch = ease(look.pitch, pitch, still ? 0.5 : 0.2, step);
    // The chest as it really is, for falls and for the little roll of a stride.
    Z.set(-c.fx, -c.fy, -c.fz);
    Y.set(c.ux, c.uy, c.uz);
    X.crossVectors(Y, Z).normalize();
    Y.crossVectors(Z, X).normalize();
    body.setFromRotationMatrix(basis.makeBasis(X, Y, Z));
    steady.setFromEuler(e.set(look.pitch, look.yaw + Math.PI, 0));
    loose = ease(loose, still ? 0 : c.down ? 0.55 : 0.1, c.down ? 0.12 : 0.45, step);
    steady.slerp(body, loose);
    if (fresh) turn.copy(steady);
    else turn.slerp(steady, 1 - Math.exp(-dt / 0.045));

    const wide = lens(camera.aspect);
    if (tall !== wide || camera.near !== 0.05) {
      tall = wide;
      camera.near = 0.05;
      camera.fov = wide;
    }
    camera.position.set(x, y, z);
    camera.quaternion.copy(turn);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    now.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (fresh) before.copy(now);
    (past.value as THREE.Matrix4).copy(now).invert().premultiply(before);
    before.copy(now);
    // Depth of a point an arm's length away: everything closer belongs to him.
    X.set(0, 0, -0.75).applyMatrix4(camera.projectionMatrix);
    own.value = flat ? X.z : X.z * 0.5 + 0.5;
    open.value = still || fresh || dt <= 0 ? 0 : clamp(SHUTTER / dt, 0, 1);
    fresh = false;
  };

  return {
    place,
    draw: () => pipeline.render(),
    /** The next picture starts afresh: another man, or another minute. */ cut: () => {
      fresh = true;
    },
    /** Gives the lens back to the other cameras. */
    leave: () => {
      camera.near = 1;
      camera.rotation.set(0, 0, 0);
      fresh = true;
      tall = 0;
    },
    dispose: () => {
      pipeline.dispose();
      shot.dispose();
    },
  };
}
export type Bodycam = ReturnType<typeof createBodycam>;

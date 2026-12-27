/** One row of paint on the grass: a canvas on a flat strip that can slide over the pitch and still look like paint. */
import * as THREE from "three/webgpu";
import { float, mix, positionWorld, smoothstep, texture, uniform, uv } from "three/tsl";
import type { Pitch } from "./pitch.ts";

type N = any;
export type Strip = { mesh: THREE.Mesh; tex: THREE.CanvasTexture; g: CanvasRenderingContext2D; fade: N };
let plane: THREE.PlaneGeometry | null = null;
export function createStrip(pitch: Pitch, wide: number): Strip {
  plane ??= new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).rotateY(Math.PI / 2); // reads left to right along -z
  const cv = document.createElement("canvas");
  cv.width = wide;
  cv.height = 64;
  const g = cv.getContext("2d")!;
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const m = new THREE.MeshLambertNodeMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
    fade: N = uniform(0);
  const wp: N = positionWorld.xz,
    blades: N = (texture(pitch.bladeTexture as N, wp.div(1.7)) as N).r.sub(0.44).mul(0.8).add(0.5),
    s: N = texture(tex, uv());
  m.colorNode = s.rgb.mul(blades.mul(0.22).add(0.92)) as N;
  m.emissiveNode = s.rgb.mul(0.34) as N; // paint, a little brighter than the lamps make it so small figures stay readable
  m.opacityNode = s.a.mul(mix(float(1), smoothstep(0.02, 0.62, blades.add(s.a.mul(0.46))), 0.35)).mul(fade) as N;
  const mesh = new THREE.Mesh(plane, m);
  mesh.receiveShadow = true;
  mesh.renderOrder = 2;
  mesh.position.y = 0.012;
  return { mesh, tex, g, fade };
}

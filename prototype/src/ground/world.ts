/** The one persistent scene of direction B: pitch, stands, light and a camera that travels. */
import { asset, take } from "../lib/where.ts";
import * as THREE from "three/webgpu";
import { color, mix, smoothstep, texture, uv } from "three/tsl";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
import gsap from "gsap";
import { createStage, quiet, type Stage } from "../gpu/stage.ts";
import { reduced } from "../lib/dom.ts";
import { createPitch, type Pitch } from "./pitch.ts";
import { createStadium, crowdClock, netTexture, type Stadium } from "./stadium.ts";
import { makeBoard, type CrestBoard } from "../gpu/crests.ts";

type N = any;
export type Pose = { pos: [number, number, number]; at: [number, number, number]; fov: number };
export type World = {
  stage: Stage;
  pitch: Pitch;
  stadium: Stadium;
  ball: THREE.Mesh;
  pose: { pos: THREE.Vector3; at: THREE.Vector3; fov: number };
  /** The part of the screen no panel covers, in canvas pixels. The view is composed inside it. */
  hole: { x: number; y: number; w: number; h: number };
  frameIn: (r: { x: number; y: number; w: number; h: number } | null) => void;
  apply: () => void;
  /** Builds every pipeline before anything is shown. */ warm: () => Promise<void>;
  /** Puts the camera on a pose at once, or travels there. */
  look: (p: Pose) => void;
  travel: (p: () => Pose, seconds?: number, lift?: number) => Promise<void>;
  /** Raises the floodlights one after another. Skipped with reduced motion. */ lightsUp: () => void;
  shadowOnce: () => void;
  /** For things that move: two of the four lamps per frame, in turn. */ shadowRoll: () => void;
  shadowLive: (on: boolean) => void;
  board: (slug: string, px?: number) => Promise<CrestBoard>;
  project: (x: number, y: number, z: number) => { x: number; y: number; behind: boolean };
  destroy: () => void;
};

const readBin = async (url: string) => {
  const b = await (await take(url)).arrayBuffer(),
    [verts, idx, extra] = new Uint32Array(b, 0, 3) as unknown as [number, number, number];
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(b, 16, verts * 3), 3));
  if (extra)
    g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(b, 16 + verts * 12, verts * extra), extra));
  g.setIndex(new THREE.BufferAttribute(new Uint16Array(b, 16 + verts * (12 + extra * 4), idx), 1));
  g.computeVertexNormals();
  return g;
};

export async function createWorld(host: HTMLElement, onLost: (why: string) => void): Promise<World | null> {
  const stage = await createStage(host, onLost);
  if (!stage) return null;
  const { scene, camera, renderer, tier } = stage;
  const aniso = Math.min(8, renderer.getMaxAnisotropy());
  const [person, ballGeo, sky] = await Promise.all([
    readBin("/assets/seated.bin"),
    readBin("/assets/ball.bin"),
    new HDRLoader().loadAsync(asset("/assets/sky.hdr")),
    document.fonts.load('700 40px "Chakra Petch"'),
    document.fonts.load('600 40px "Chakra Petch"'),
  ]);

  scene.background = new THREE.Color(0x0a0b0d);
  sky.mapping = THREE.EquirectangularReflectionMapping;
  scene.environment = sky;
  scene.environmentIntensity = 0.16; // a little sky so nothing is pure black
  const pitch = createPitch(tier, aniso);
  scene.add(pitch.group);
  const stadium = createStadium(tier, person, { netTex: netTexture() });
  scene.add(stadium.group);

  // four floodlights, each with its own shadow: every player stands in a cross of four
  const floods = stadium.lampAt.map((p, i) => {
    const s = new THREE.SpotLight(0xeef4ff, 2.5, 0, 0.82, 0.55, 0);
    s.position.copy(p);
    s.target.position.set(-Math.sign(p.x) * 6, 0, -Math.sign(p.z) * 4);
    s.castShadow = tier === "full" || i < 2;
    const m = tier === "full" ? 2048 : 1024;
    s.shadow.mapSize.set(m, m);
    s.shadow.radius = 1.6;
    s.shadow.bias = -0.0004;
    s.shadow.normalBias = 0.03;
    s.shadow.camera.near = 25;
    s.shadow.camera.far = 170;
    s.shadow.autoUpdate = false;
    s.shadow.needsUpdate = true;
    scene.add(s, s.target);
    return s;
  });

  const ballMat = new THREE.MeshPhysicalNodeMaterial({ roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.3 });
  const tex = new THREE.TextureLoader().load(asset("/assets/ball.webp"), () => stage.invalidate());
  tex.flipY = false;
  tex.anisotropy = 4;
  // the scanned ball is an old one: keep its seams, make the leather match-day white
  const lum: N = (texture(tex, uv()) as N).g;
  ballMat.colorNode = mix(color(0x23282b), color(0xf7f8f8), smoothstep(0.2, 0.5, lum)) as N;
  {
    const at = ballGeo.getAttribute("position"),
      v = new THREE.Vector3(),
      n = ballGeo.getAttribute("normal");
    for (let i = 0; i < at.count; i++) {
      v.fromBufferAttribute(at, i).normalize();
      n.setXYZ(i, v.x, v.y, v.z);
    }
  } // round, also across the seams of the texture
  const ball = new THREE.Mesh(ballGeo, ballMat);
  ball.castShadow = true;
  ball.visible = false;
  ball.position.y = 0.11;
  scene.add(ball);

  const pose = { pos: new THREE.Vector3(60, 20, 0), at: new THREE.Vector3(), fov: 30 };
  const hole = { x: 0, y: 0, w: stage.size.w, h: stage.size.h };
  let holed = false;
  const apply = () => {
    const { w, h } = stage.size;
    if (!holed) {
      hole.w = w;
      hole.h = h;
    }
    // from very far away the ground and the soil under it are millimetres apart: a near plane that follows keeps them in order
    camera.near = Math.max(0.3, pose.pos.distanceTo(pose.at) * 0.1 - 6);
    camera.position.copy(pose.pos);
    camera.aspect = w / h;
    camera.fov = holed
      ? (2 * Math.atan((Math.tan((pose.fov * Math.PI) / 360) * h) / hole.h) * 180) / Math.PI
      : pose.fov;
    if (holed) camera.setViewOffset(w, h, w / 2 - hole.x - hole.w / 2, h / 2 - hole.y - hole.h / 2, w, h);
    else if (camera.view?.enabled) camera.clearViewOffset();
    else camera.updateProjectionMatrix();
    camera.lookAt(pose.at);
    camera.updateMatrixWorld();
  };
  stage.onFrame((dt, t) => {
    apply();
    stadium.slide(dt * 0.014);
    if (stadium.crowd.mesh?.visible) crowdClock(stadium, t);
  });
  let trip: gsap.core.Tween | null = null,
    release = () => {},
    arrive = () => {};
  const look = (p: Pose) => {
    if (trip) {
      trip.kill();
      trip = null;
      release();
      arrive();
    }
    pose.pos.set(...p.pos);
    pose.at.set(...p.at);
    pose.fov = p.fov;
    apply();
    stage.invalidate();
  };
  const travel: World["travel"] = (to, seconds = 2.2, lift = 0) =>
    new Promise((done) => {
      trip?.kill();
      trip = null;
      release();
      arrive();
      arrive = done;
      if (reduced.matches || seconds <= 0) {
        look(to());
        done();
        return;
      }
      const a = pose.pos.clone(),
        b = pose.at.clone(),
        f = pose.fov,
        s = { t: 0 };
      release = stage.hold();
      trip = gsap.to(s, {
        t: 1,
        duration: seconds,
        ease: "power3.inOut",
        onUpdate: () => {
          const p = to();
          pose.pos.set(...p.pos).lerpVectors(a, pose.pos.clone(), s.t);
          pose.pos.y += Math.sin(Math.PI * s.t) * lift;
          pose.at.set(...p.at).lerpVectors(b, pose.at.clone(), Math.min(1, s.t * 1.12));
          pose.fov = f + (p.fov - f) * s.t;
        },
        onComplete: () => {
          trip = null;
          release();
          done();
        },
      });
    });

  const boards = new Map<string, Promise<CrestBoard>>();
  const v = new THREE.Vector3();
  let roll = 0;
  return {
    stage,
    pitch,
    stadium,
    ball,
    pose,
    look,
    travel,
    apply,
    hole,
    frameIn: (r) => {
      holed = !!r;
      if (r) Object.assign(hole, r);
      stage.invalidate();
    },
    warm: async () => {
      apply();
      try {
        const compiled = renderer.compileAsync(scene, camera);
        quiet(renderer);
        await compiled;
      } catch (e) {
        console.warn("compile:", e);
      }
      quiet(renderer);
      for (let i = 0; i < (reduced.matches ? 1 : 3); i++) {
        stage.invalidate();
        await new Promise((r) => requestAnimationFrame(r));
      }
    },
    lightsUp: () => {
      if (reduced.matches) return;
      const v = stadium.lit,
        on = [0, 0, 0, 0],
        set = () => {
          v.set(on[0]!, on[1]!, on[2]!, on[3]!);
          floods.forEach((f, i) => {
            f.intensity = 2.5 * on[i]!;
          });
          scene.environmentIntensity = 0.05 + (0.11 * (on[0]! + on[1]! + on[2]! + on[3]!)) / 4;
          stage.invalidate();
        };
      set();
      const rel = stage.hold(),
        tl = gsap.timeline({
          onUpdate: set,
          onComplete: () => {
            set();
            rel();
          },
        });
      [2, 0, 3, 1].forEach((i, k) => tl.to(on, { [i]: 1, duration: 0.7, ease: "power2.out" }, 0.1 + k * 0.26));
    },
    shadowRoll: () => {
      roll ^= 1;
      floods.forEach((f, i) => {
        if ((i & 1) === roll) f.shadow.needsUpdate = true;
      });
      stage.invalidate();
    },
    shadowOnce: () => {
      for (const f of floods) f.shadow.needsUpdate = true;
      stage.invalidate();
    },
    shadowLive: (on) => {
      for (const f of floods) {
        f.shadow.autoUpdate = on;
        if (!on) f.shadow.needsUpdate = true;
      }
    },
    board: (slug, px = 256) => {
      const k = `${slug}:${px}`;
      let b = boards.get(k);
      if (!b) {
        b = makeBoard(slug, px, aniso);
        boards.set(k, b);
      }
      return b;
    },
    project: (x, y, z) => {
      v.set(x, y, z).applyMatrix4(camera.matrixWorldInverse);
      const behind = v.z > -0.1;
      v.applyMatrix4(camera.projectionMatrix);
      return { x: (v.x * 0.5 + 0.5) * stage.size.w, y: (0.5 - v.y * 0.5) * stage.size.h, behind };
    },
    destroy: () => {
      trip?.kill();
      boards.forEach(
        (b) =>
          void b.then((x) => {
            x.texture.dispose();
            x.geometry.dispose();
          }),
      );
      pitch.dispose();
      sky.dispose();
      stage.destroy();
    },
  };
}

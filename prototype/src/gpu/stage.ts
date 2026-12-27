/**
 * One canvas, one renderer, one clock. WebGPU first, WebGL 2 when it is missing,
 * and nothing at all (the poster stays) when neither can start or the device dies.
 */
import { sharpness } from "./sharp.ts";
import gsap from "gsap";
import * as THREE from "three/webgpu";

export type Tier = "full" | "phone";
export type Stage = {
  renderer: THREE.WebGPURenderer;
  canvas: HTMLCanvasElement;
  tier: Tier;
  backend: "webgpu" | "webgl2";
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  size: { w: number; h: number; dpr: number };
  /** False while the flat view is on: the clock runs, the GPU rests. */ drawing: boolean;
  /** Draw one more frame. */ invalidate: () => void;
  /** Keep drawing while the returned function has not been called. */ hold: () => () => void;
  onFrame: (fn: (dt: number, t: number) => void) => () => void;
  onResize: (fn: () => void) => () => void;
  resetStats: () => void;
  stats: () => {
    frames: number;
    median: number;
    fps: number;
    ms: number;
    worst: number;
    calls: number;
    triangles: number;
    dpr: number;
    backend: string;
  };
  destroy: () => void;
};

/** GSAP counts frames on for two seconds after the last movement, and from the moment it is loaded; with nothing to move it can stop at once. It wakes when something is added to it, so it must never sleep while a stage still waits for a frame: that stage would wait for ever. */
let waiting = 0;
export const doze = () => {
  if (!waiting && !gsap.globalTimeline.getChildren(false).length) gsap.ticker.sleep();
};
/** Three starts a loop of its own on init, on compiling and with each render; the page has one clock, so it is stopped each time. */
export const quiet = (renderer: THREE.WebGPURenderer) =>
  (renderer as unknown as { _animation?: { stop?: () => void } })._animation?.stop?.();

export async function createStage(host: HTMLElement, onLost: (why: string) => void): Promise<Stage | null> {
  const q = new URLSearchParams(location.search);
  if (q.get("scene-tier") === "static") return null;
  const canvas = document.createElement("canvas");
  let renderer: THREE.WebGPURenderer;
  try {
    const wantGL = q.get("gl") === "webgl" || !("gpu" in navigator);
    if (wantGL && !document.createElement("canvas").getContext("webgl2")) return null;
    renderer = new THREE.WebGPURenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
      forceWebGL: wantGL,
    });
    await renderer.init();
    // three keeps its own endless frame loop; this page draws only when something changed, so its clock moves with ours
    renderer.frameAutoUpdate = false;
    quiet(renderer);
  } catch (e) {
    console.warn("3D is off:", e);
    return null;
  }

  const phone = Math.min(innerWidth, innerHeight) < 600;
  const cap = phone ? 1.75 : 2;
  const size = { w: 0, h: 0, dpr: Math.min(devicePixelRatio || 1, cap) };
  renderer.setClearColor(0x0a0b0d, 1);
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.3, 600);
  const frames = new Set<(dt: number, t: number) => void>(),
    resizers = new Set<() => void>();
  let beating = false,
    dirty = 2,
    held = 0,
    last = 0,
    alive = true;
  const log: number[] = [];

  const resize = () => {
    const w = host.clientWidth || innerWidth,
      hgt = host.clientHeight || innerHeight;
    if (w === size.w && hgt === size.h) return;
    size.w = w;
    size.h = hgt;
    renderer.setPixelRatio(size.dpr);
    renderer.setSize(w, hgt, false);
    camera.aspect = w / hgt;
    camera.updateProjectionMatrix();
    resizers.forEach((f) => f());
    invalidate();
  };
  const sharp = sharpness(size.dpr, (v) => {
    size.dpr = v;
    size.w = 0;
    resize();
  });
  // GSAP's ticker is the page's one frame loop: cameras move first, then the scene that shows them is drawn
  const start = () => {
      if (!beating && alive) {
        beating = true;
        waiting++;
        gsap.ticker.add(tick);
      }
    },
    rest = () => {
      if (beating) waiting--;
      beating = false;
      last = 0;
      gsap.ticker.remove(tick);
      doze();
    };
  const tick = () => {
    if (!alive || document.hidden) {
      rest();
      return;
    }
    const now = (document.timeline.currentTime as number | null) ?? performance.now();
    const gap = last ? now - last : 16.7,
      dt = Math.min(gap, 50) / 1000;
    last = now;
    frames.forEach((f) => f(dt, now / 1000));
    if (st.drawing) {
      renderer.updateFrame(dt);
      renderer.render(scene, camera);
      quiet(renderer);
    }
    if (held) {
      log.push(gap);
      if (log.length > 2400) log.splice(0, 600);
      sharp.frame(gap);
    }
    if (dirty > 0) dirty--;
    if (dirty <= 0 && held <= 0) rest();
  };
  const invalidate = () => {
    dirty = Math.max(dirty, 2);
    start();
  };
  const wake = () => {
    if (!document.hidden) {
      last = 0;
      invalidate();
    }
  };
  document.addEventListener("visibilitychange", wake);
  const ro = new ResizeObserver(resize);
  ro.observe(host);

  const lost = (why: string) => {
    if (!alive) return;
    destroy();
    onLost(why);
  };
  canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    lost("WebGL context lost");
  });
  renderer.onDeviceLost = (i: { message?: string }) => lost(i?.message ?? "WebGPU device lost");

  function destroy() {
    if (!alive) return;
    alive = false;
    rest();
    ro.disconnect();
    document.removeEventListener("visibilitychange", wake);
    frames.clear();
    resizers.clear();
    disposeTree(scene);
    renderer.dispose();
    canvas.remove();
  }
  host.append(canvas);
  const st: Stage = {
    renderer,
    canvas,
    scene,
    camera,
    size,
    drawing: true,
    tier: phone ? "phone" : "full",
    backend: (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? "webgpu" : "webgl2",
    invalidate,
    hold: () => {
      let on = true;
      held++;
      invalidate();
      return () => {
        if (on) {
          on = false;
          held--;
        }
      };
    },
    onFrame: (f) => {
      frames.add(f);
      return () => frames.delete(f);
    },
    onResize: (f) => {
      resizers.add(f);
      return () => resizers.delete(f);
    },
    resetStats: () => {
      log.length = 0;
    },
    stats: () => {
      const s = [...log].sort((a, b) => a - b),
        mean = s.reduce((a, b) => a + b, 0) / (s.length || 1),
        r = renderer.info.render as { drawCalls?: number; calls: number; triangles: number };
      return {
        frames: s.length,
        median: +(s[s.length >> 1] ?? 0).toFixed(2),
        fps: +(1000 / mean).toFixed(1),
        ms: +mean.toFixed(2),
        worst: +(s[Math.floor(s.length * 0.99)] ?? 0).toFixed(1),
        calls: r.drawCalls ?? r.calls,
        triangles: r.triangles,
        dpr: size.dpr,
        backend: st.backend,
      };
    },
    destroy,
  };
  resize();
  (globalThis as { __stage?: Stage }).__stage = st;
  return st;
}

export function disposeTree(root: THREE.Object3D) {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    for (const mat of Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) {
      for (const v of Object.values(mat)) if ((v as THREE.Texture)?.isTexture) (v as THREE.Texture).dispose();
      mat.dispose();
    }
    (o as THREE.DirectionalLight).shadow?.dispose?.();
  });
}

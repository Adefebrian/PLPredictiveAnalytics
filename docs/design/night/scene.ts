/** The ground at night: pitch, stands, boards, goals, light. One clock drives all of it. */
import * as THREE from "three/webgpu";
import {
  abs,
  attribute,
  cameraPosition,
  color,
  exp,
  float,
  fract,
  fwidth,
  length,
  max,
  min,
  mix,
  mx_noise_float,
  positionLocal,
  positionWorld,
  sin,
  smoothstep,
  step,
  texture,
  transformNormalToView,
  uniform,
  uv,
  vec2,
  vec3,
} from "three/tsl";
import { createStands } from "./stands.ts";
import { createBoards } from "./boards.ts";

type N = any; // TSL nodes chain at runtime; their static types add nothing here
const HALF_X = 52.5,
  HALF_Z = 34;
export const bin = (id: string) =>
  Uint8Array.from(atob(document.getElementById(id)!.textContent!), (c) => c.charCodeAt(0)).buffer;
/** A match ball worked out, not modelled: twelve five-sided and twenty six-sided panels meeting in seams. */
const panels = () => {
  const W = 1024,
    H = 512,
    g = (1 + Math.sqrt(5)) / 2,
    faces: [number, number, number, number][] = [],
    add = (x: number, y: number, z: number, far: number) => {
      const l = Math.hypot(x, y, z) * far;
      faces.push([x / l, y / l, z / l, far > 2.3 ? 1 : 0]);
    };
  for (const a of [1, -1])
    for (const b of [g, -g]) {
      add(0, a, b, 2.327438);
      add(a, b, 0, 2.327438);
      add(b, 0, a, 2.327438);
    }
  for (const a of [1, -1])
    for (const b of [1, -1]) {
      for (const c of [1, -1]) add(a, b, c, 2.267284);
      add(a / g, 0, b * g, 2.267284);
      add(b * g, a / g, 0, 2.267284);
      add(0, b * g, a / g, 2.267284);
    }
  const out = new Uint8Array(W * H * 4);
  for (let r = 0; r < H; r++) {
    const lat = ((r + 0.5) / H) * Math.PI,
      y = -Math.cos(lat),
      s = Math.sin(lat);
    for (let c = 0; c < W; c++) {
      const lon = ((c + 0.5) / W) * Math.PI * 2,
        x = -Math.cos(lon) * s,
        z = Math.sin(lon) * s;
      let best = -9,
        next = -9,
        five = 0;
      for (const f of faces) {
        const d = f[0] * x + f[1] * y + f[2] * z;
        if (d > best) {
          next = best;
          best = d;
          five = f[3];
        } else if (d > next) next = d;
      }
      const seam = Math.min(1, Math.max(0, ((best - next) * 2.3 - 0.012) / 0.02)),
        v = five ? 26 : 244,
        k = (r * W + c) * 4,
        e = 90 + (v - 90) * seam;
      out[k] = e;
      out[k + 1] = e + (five ? 2 : -1);
      out[k + 2] = e + (five ? 4 : -4);
      out[k + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(out, W, H, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
};

export async function createGround(host: HTMLElement) {
  const renderer = new THREE.WebGPURenderer({
    antialias: true,
    powerPreference: "high-performance",
    forceWebGL: new URLSearchParams(location.search).get("gl") === "webgl",
  });
  await renderer.init();
  (renderer as unknown as { _animation?: { stop?: () => void } })._animation?.stop?.();
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  host.append(renderer.domElement);
  const scene = new THREE.Scene(),
    camera = new THREE.PerspectiveCamera(28, 1, 1, 420);
  scene.background = new THREE.Color(0x07080a);
  scene.fog = new THREE.Fog(0x07080a, 95, 240);

  /* ---------- light: four banks, two of them cast shadows ---------- */
  scene.add(new THREE.HemisphereLight(0xb9c6d2, 0x24361a, 0.35));
  // What shiny things and skin see around them: four banks of lamps, a dark sky, seats, lit grass. Drawn once, small.
  {
    const room = new THREE.Scene(),
      put = (w: number, h: number, x: number, y: number, z: number, c: THREE.Color) => {
        const m = new THREE.Mesh(
          new THREE.PlaneGeometry(w, h),
          new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide }),
        );
        m.position.set(x, y, z);
        m.lookAt(0, 0, 0);
        room.add(m);
      };
    room.background = new THREE.Color(0x11151a);
    const lamp = new THREE.Color(1, 0.98, 0.94).multiplyScalar(26);
    for (const [x, z] of [
      [-9, 8],
      [9, 8],
      [-9, -8],
      [9, -8],
    ] as const)
      put(4.4, 2, x, 9, z, lamp);
    for (const [x, z, w] of [
      [0, -14, 28],
      [0, 14, 28],
      [-14, 0, 28],
      [14, 0, 28],
    ] as const) {
      put(w, 5, x, 2.6, z, new THREE.Color(0x3a4046));
      put(w, 0.5, x, 6, z, new THREE.Color(1, 1, 1).multiplyScalar(2.4));
    }
    const grass = new THREE.Mesh(
      new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x46602f }),
    );
    grass.position.y = -1.2;
    room.add(grass);
    const maker = new THREE.PMREMGenerator(renderer);
    scene.environment = maker.fromScene(room, 0.03).texture;
    scene.environmentIntensity = 0.55;
    maker.dispose();
  }
  const banks: [number, number, number, number, boolean][] = [
    [-52, 58, 46, 2.35, true],
    [56, 60, 40, 1.45, true],
    [-50, 52, -52, 0.6, false],
    [50, 52, -52, 0.6, false],
  ];
  for (const [x, y, z, power, casts] of banks) {
    const l = new THREE.DirectionalLight(0xfffaf0, power);
    l.position.set(x, y, z);
    if (casts) {
      l.castShadow = true;
      l.shadow.mapSize.set(power > 2 ? 4096 : 2048, power > 2 ? 3072 : 1536);
      const c = l.shadow.camera;
      c.left = -66;
      c.right = 66;
      c.top = 44;
      c.bottom = -44;
      c.near = 20;
      c.far = 170;
      l.shadow.bias = -0.0004;
      l.shadow.normalBias = 0.02;
      l.shadow.radius = 1;
      l.shadow.intensity = power > 2 ? 0.95 : 0.8;
    }
    scene.add(l, l.target);
  }

  /* ---------- pitch: lines, bands, heat and board light live in one shader ---------- */
  const heat = new THREE.DataTexture(new Uint8Array(210 * 136 * 2), 210, 136, THREE.RGFormat);
  heat.minFilter = heat.magFilter = THREE.LinearFilter;
  const heatOn = uniform(0);
  const P: N = positionWorld.xz,
    ax: N = abs(P.x),
    az: N = abs(P.y);
  const fw: N = max(length(fwidth(P)).mul(0.6), 0.004);
  /** A painted line of real width. When it gets thinner than a pixel it fades instead of crawling. */
  const line = (d: N, w = 0.12): N => {
    const half: N = max(float(w / 2), fw.mul(0.5));
    return smoothstep(half.add(fw), half.sub(fw), abs(d)).mul(min(float(1), float(w).div(fw).mul(0.9)));
  };
  const within = (v: N, a: number): N => smoothstep(fw.add(a), fw.negate().add(a), v);
  const box = (hx: number, hz: number): N => {
    const inner: N = float(HALF_X).sub(ax);
    return max(
      line(inner.sub(hx)).mul(within(az, hz + 0.06)),
      line(az.sub(hz))
        .mul(within(inner, hx + 0.06))
        .mul(within(ax, HALF_X)),
    );
  };
  const r: N = length(P),
    spot: N = vec2(ax.sub(41.5), P.y),
    toSpot: N = length(spot);
  let paint: N = max(
    line(ax.sub(HALF_X)).mul(within(az, HALF_Z + 0.06)),
    line(az.sub(HALF_Z)).mul(within(ax, HALF_X + 0.06)),
  );
  paint = max(paint, line(P.x).mul(within(az, HALF_Z)));
  paint = max(paint, line(r.sub(9.15)));
  paint = max(paint, max(box(16.5, 20.16), box(5.5, 9.16)));
  paint = max(paint, line(toSpot.sub(9.15)).mul(step(ax, 36)));
  paint = max(paint, max(within(toSpot, 0.11), within(r, 0.14)));
  const inside: N = within(ax, HALF_X + 2).mul(within(az, HALF_Z + 2));
  const wave: N = sin(P.x.mul(Math.PI / 5.25)),
    band: N = smoothstep(max(fw.mul(0.6), 0.06).negate(), max(fw.mul(0.6), 0.06), wave);
  // Blades at true size (grass.py). Two turned copies hide the repeat; far away both average out to plain green.
  const tile = async (id: string) => {
    const t = new THREE.Texture(
      await createImageBitmap(new Blob([bin(id)], { type: "image/webp" }), {
        premultiplyAlpha: "none",
        colorSpaceConversion: "none",
      }),
    );
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.NoColorSpace;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.anisotropy = 16;
    t.needsUpdate = true;
    return t;
  };
  const [blades, lie] = await Promise.all([tile("turf"), tile("turf-normal")]),
    g1: N = P.div(1.5),
    g2: N = vec2(P.x.mul(0.31).add(P.y.mul(0.43)), P.y.mul(0.31).sub(P.x.mul(0.43)));
  const b1: N = texture(blades, g1),
    b2: N = texture(blades, g2),
    mixer: N = smoothstep(-0.25, 0.25, mx_noise_float(P.mul(0.7))),
    blade: N = mix(b1, b2, mixer),
    worn: N = mx_noise_float(P.mul(0.07))
      .mul(0.07)
      .add(mx_noise_float(P.mul(0.45)).mul(0.05));
  // Mown bands are one grass lying two ways, so how strong they look depends on where you stand.
  const eye: N = (cameraPosition as N).xz.sub(P).normalize(),
    lay: N = band.mul(2).sub(1).mul(abs(eye.y).mul(0.1).add(0.04)),
    mouth: N = smoothstep(11, 2, length(vec2(ax.sub(50), P.y.mul(0.8)))).mul(0.16);
  const green: N = mix(color(0x4d7031), color(0x757a41), blade.g.mul(0.8).add(mouth).clamp(0, 1)),
    turf: N = green
      .mul(blade.r.mul(2).pow(1.35))
      .mul(lay.add(worn).add(1))
      .mul(smoothstep(85, 25, r).mul(0.2).add(0.8));
  const heatUv: N = vec2(P.x.div(105).add(0.5), P.y.div(68).add(0.5));
  /** How strongly the home and the away colour lie on the grass. */
  const warm: N = (texture(heat, heatUv) as N).rg.mul(within(ax, HALF_X)).mul(within(az, HALF_Z)).mul(heatOn);
  const ground = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0 }),
    bent: N = mix(texture(lie, g1), texture(lie, g2), mixer).xy.mul(2).sub(1).mul(inside);
  ground.envMapIntensity = 0.5;
  ground.normalNode = transformNormalToView(vec3(bent.x.mul(0.55), 1, bent.y.mul(0.55)).normalize());
  ground.colorNode = mix(
    mix(mix(mix(color(0x10151a), turf, inside), color(0x7a3208), warm.x.mul(0.82)), color(0x0c3f94), warm.y.mul(0.82)),
    color(0xe9ede6),
    paint.mul(0.9).mul(blade.r.mul(0.7).add(0.62).min(1)),
  );
  ground.emissiveNode = (color(0xe0752b) as N)
    .mul(warm.x.pow(1.5))
    .add((color(0x4a90f0) as N).mul(warm.y.pow(1.5)))
    .mul(0.34)
    .mul(paint.oneMinus());
  const lawn = new THREE.Mesh(new THREE.PlaneGeometry(260, 200).rotateX(-Math.PI / 2), ground);
  lawn.receiveShadow = true;
  scene.add(lawn);

  /* ---------- stands, roofs and the people in them: stands.ts ---------- */
  const stands = await createStands(scene, bin),
    { near } = stands,
    roof = new THREE.MeshStandardMaterial({ color: 0x0d0f12, roughness: 0.8 });

  /* ---------- boards: boards.ts ---------- */
  const { boards, slide } = createBoards(scene, near);

  /* ---------- goals: the net gives when the ball arrives ---------- */
  /** Where each net is touched and how far it is pushed, in the goal's own space: x across, y up, z away from the pitch. */
  const nets = [0, 1].map(() => ({ hit: uniform(new THREE.Vector3(0, 1, 2)), push: uniform(new THREE.Vector3()) }));
  const post = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.35,
    emissive: 0xffffff,
    emissiveIntensity: 0.12,
  });
  [-1, 1].forEach((dir, k) => {
    const g = new THREE.Group();
    g.position.x = dir * HALF_X;
    g.rotation.y = dir > 0 ? Math.PI / 2 : -Math.PI / 2;
    const bar = (len: number, x: number, y: number, z: number, axis: "x" | "y" | "z", rad = 0.06) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad, len, 14), post);
      if (axis === "x") m.rotation.z = Math.PI / 2;
      if (axis === "z") m.rotation.x = Math.PI / 2;
      m.position.set(x, y, z);
      m.castShadow = rad > 0.05;
      g.add(m);
    };
    bar(2.5, -3.72, 1.22, 0, "y");
    bar(2.5, 3.72, 1.22, 0, "y");
    bar(7.56, 0, 2.5, 0, "x");
    bar(7.44, 0, 0.03, 2, "x", 0.03);
    const net = (w: number, h: number, put: THREE.Matrix4, nx: number, ny: number, sag = 0) => {
        const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide }),
          q: N = uv().mul(vec2(w / 0.13, h / 0.13)),
          f: N = fwidth(q),
          e: N = abs(fract(q.sub(0.5)).sub(0.5)).div(f);
        const thread: N = max(smoothstep(1.1, 0.1, e.x), smoothstep(1.1, 0.1, e.y)),
          far: N = smoothstep(0.25, 0.75, max(f.x, f.y));
        m.colorNode = color(0xdfe6ea);
        m.opacityNode = mix(thread.mul(0.5), float(0.17), far);
        // One cloth: every panel answers the same push, so corners stay together. It is tied to the frame and along the ground.
        const p: N = positionLocal,
          d: N = length(p.sub(nets[k]!.hit as N)),
          tied: N = smoothstep(0, 0.45, p.z).mul(smoothstep(0, 0.3, p.y));
        m.positionNode = p.add((nets[k]!.push as N).mul(exp(d.mul(d).mul(-0.75))).mul(tied));
        const shape = new THREE.PlaneGeometry(w, h, nx, ny),
          at = shape.attributes.position!;
        if (sag)
          for (let i = 0; i < at.count; i++)
            at.setZ(i, sag * Math.cos((at.getX(i) / w) * Math.PI) * Math.cos((at.getY(i) / h) * Math.PI));
        const mesh = new THREE.Mesh(shape.applyMatrix4(put), m);
        mesh.frustumCulled = false;
        return mesh;
      },
      turned = (x: number, y: number, z: number, rx: number, ry: number) =>
        new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, 0)).setPosition(x, y, z);
    g.add(
      net(7.44, 2.44, turned(0, 1.22, 2, 0, 0), 48, 18, 0.04),
      net(7.44, 2, turned(0, 2.44, 1, -Math.PI / 2, 0), 48, 14, -0.09),
    );
    for (const s of [-1, 1]) g.add(net(2, 2.44, turned(s * 3.72, 1.22, 1, 0, Math.PI / 2), 14, 18, s * 0.03));
    scene.add(g);
  });

  /* ---------- ball, its trail, the ring under whoever has it, shots so far ---------- */
  const ballMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.42 });
  ballMat.map = panels();
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.11, 40, 28), ballMat);
  ball.castShadow = true;
  scene.add(ball);
  // Where a boot, a hand or a whole body meets the grass, light no longer reaches it.
  const SPOTS = (27 + 12) * 6 + 1,
    spotGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    dark = new THREE.InstancedBufferAttribute(new Float32Array(SPOTS), 1);
  dark.setUsage(THREE.DynamicDrawUsage);
  spotGeo.setAttribute("dark", dark);
  const spotMat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  spotMat.colorNode = color(0x050804);
  {
    const d: N = length(uv().sub(0.5)).mul(2).clamp(0, 1),
      k: N = float(1).sub(d.mul(d));
    spotMat.opacityNode = k.mul(k.mul(0.5).add(0.5)).mul(attribute("dark", "float") as N);
  }
  const spotMesh = new THREE.InstancedMesh(spotGeo, spotMat, SPOTS),
    place = new THREE.Matrix4();
  spotMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  spotMesh.frustumCulled = false;
  spotMesh.renderOrder = 0;
  scene.add(spotMesh);
  const spots = {
    mesh: spotMesh,
    set: (i: number, x: number, z: number, wide: number, deep: number) => {
      place.makeScale(wide * 2, 1, wide * 2).setPosition(x, 0.012, z);
      spotMesh.setMatrixAt(i, place);
      dark.setX(i, deep);
    },
    done: () => {
      spotMesh.instanceMatrix.needsUpdate = true;
      dark.needsUpdate = true;
    },
  };
  const SEG = 30,
    tg = new THREE.BufferGeometry(),
    tp = new THREE.BufferAttribute(new Float32Array(SEG * 2 * 3), 3),
    ta = new THREE.BufferAttribute(new Float32Array(SEG * 2), 1);
  tp.setUsage(THREE.DynamicDrawUsage);
  tg.setAttribute("position", tp);
  tg.setAttribute("fade", ta);
  tg.setIndex(
    Array.from({ length: SEG - 1 }, (_, i) => [i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2]).flat(),
  );
  for (let i = 0; i < SEG; i++) {
    const a = (1 - i / (SEG - 1)) ** 1.6;
    ta.setX(i * 2, a);
    ta.setX(i * 2 + 1, a);
  }
  const trailMat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  trailMat.colorNode = color(0x27e0f5);
  trailMat.opacityNode = (attribute("fade", "float") as N).mul(0.85);
  const trail = new THREE.Mesh(tg, trailMat);
  trail.frustumCulled = false;
  trail.renderOrder = 3;
  scene.add(trail);
  /* The formation on the grass: a ribbon from man to man along each line of a side. */
  const LINKS = 22,
    sg = new THREE.BufferGeometry(),
    sp = new THREE.BufferAttribute(new Float32Array(LINKS * 12), 3),
    sc = new THREE.BufferAttribute(new Float32Array(LINKS * 12), 3);
  sp.setUsage(THREE.DynamicDrawUsage);
  sc.setUsage(THREE.DynamicDrawUsage);
  sg.setAttribute("position", sp);
  sg.setAttribute("tone", sc);
  sg.setIndex(Array.from({ length: LINKS }, (_, i) => [0, 1, 2, 1, 3, 2].map((k) => i * 4 + k)).flat());
  const shapeMat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  shapeMat.colorNode = attribute("tone", "vec3") as N;
  shapeMat.opacityNode = float(0.78);
  const links = new THREE.Mesh(sg, shapeMat);
  links.frustumCulled = false;
  links.renderOrder = 1;
  links.visible = false;
  scene.add(links);
  const shape = {
    mesh: links,
    /** Rows of men, where they are, who is off, both colours, and half the width of the ribbon in metres. */ draw: (
      rows: number[][],
      men: { x: number; z: number }[],
      gone: ArrayLike<unknown>,
      two: THREE.Color[],
      half: number,
    ) => {
      const P = sp.array as Float32Array,
        C = sc.array as Float32Array;
      let n = 0;
      for (const r of rows) {
        const line = r.filter((i) => !gone[i]).sort((a, b) => men[a]!.z - men[b]!.z);
        for (let i = 1; i < line.length && n < LINKS; i++) {
          const a = men[line[i - 1]!]!,
            b = men[line[i]!]!,
            dx = b.x - a.x,
            dz = b.z - a.z,
            l = Math.hypot(dx, dz) || 1,
            gap = Math.min(0.75, l / 3),
            ux = dx / l,
            uz = dz / l,
            nx = -uz * half,
            nz = ux * half,
            c = two[r[0]! < 11 ? 0 : 1]!;
          P.set(
            [
              a.x + ux * gap + nx,
              0.035,
              a.z + uz * gap + nz,
              a.x + ux * gap - nx,
              0.035,
              a.z + uz * gap - nz,
              b.x - ux * gap + nx,
              0.035,
              b.z - uz * gap + nz,
              b.x - ux * gap - nx,
              0.035,
              b.z - uz * gap - nz,
            ],
            n * 12,
          );
          for (let k = 0; k < 4; k++) C.set([c.r, c.g, c.b], n * 12 + k * 3);
          n++;
        }
      }
      sg.setDrawRange(0, n * 6);
      sp.needsUpdate = sc.needsUpdate = true;
    },
  };
  const disc = (inner: N, outer: N, c: number, alpha = 1) => {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, toneMapped: false }),
      d: N = length(uv().sub(0.5)).mul(2),
      f: N = fwidth(d);
    m.colorNode = color(c);
    m.opacityNode = smoothstep(outer, outer.sub(f.mul(1.5)), d)
      .mul(smoothstep(inner.sub(f.mul(1.5)), inner, d))
      .mul(alpha);
    m.polygonOffset = true;
    m.polygonOffsetFactor = -4;
    m.polygonOffsetUnits = -4;
    return m;
  };
  const flat = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const ring = new THREE.Mesh(flat, disc(float(0.8), float(1), 0xfcee0a));
  ring.scale.setScalar(1.6);
  ring.position.y = 0.03;
  ring.renderOrder = 2;
  scene.add(ring);
  const shotMeshes = [disc(float(0.78), float(1), 0xf3f5f6, 0.9), disc(float(0), float(1), 0xfcee0a, 1)].map((m) => {
    const q = new THREE.InstancedMesh(flat, m, 48);
    q.count = 0;
    q.renderOrder = 1;
    q.frustumCulled = false;
    scene.add(q);
    return q;
  });

  // Tactical view: a disc in the shirt colour under each player, so shape reads from high up.
  const markOn = uniform(0),
    markMat = disc(float(0), float(1), 0xffffff, 1);
  markMat.colorNode = attribute("tone", "vec3");
  markMat.opacityNode = (markMat.opacityNode as N).mul(markOn as N);
  const flat2 = flat.clone(),
    tones = new THREE.InstancedBufferAttribute(new Float32Array(66), 3);
  flat2.setAttribute("tone", tones);
  const marks = new THREE.InstancedMesh(flat2, markMat, 22);
  marks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  marks.frustumCulled = false;
  marks.renderOrder = 2;
  scene.add(marks);
  const setHeat = (rg: Uint8Array) => {
    (heat.image.data as Uint8Array).set(rg);
    heat.needsUpdate = true;
  };
  return {
    renderer,
    scene,
    camera,
    /** The stand behind the television camera. */ near,
    marks,
    markOn,
    tones,
    ball,
    spots,
    trail: { mesh: trail, pos: tp, n: SEG },
    shape,
    ring,
    shotMeshes,
    heatOn,
    setHeat,
    boards,
    slide,
    stands,
    nets,
  };
}
export type Ground = Awaited<ReturnType<typeof createGround>>;

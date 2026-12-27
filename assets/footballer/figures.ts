/**
 * Draws every footballer. One mesh per body part for the whole pitch: the
 * graphics card bends all of them at once from a small table of bone turns, so
 * twenty-two people cost about as much as one.
 *
 * Bodies and heads are Microsoft Rocketbox avatars (MIT). They are ordinary
 * figures, not likenesses: no head is meant to look like the player it stands in for.
 */
import * as THREE from "three/webgpu";
import {
  Fn,
  abs,
  attribute,
  cameraPosition,
  clamp,
  color,
  cos,
  dot,
  faceDirection,
  float,
  fract,
  fwidth,
  int,
  ivec2,
  length,
  max,
  min,
  mix,
  normalLocal,
  normalMap,
  normalWorld,
  positionGeometry,
  positionWorld,
  pow,
  select,
  sign,
  sin,
  smoothstep,
  sqrt,
  step,
  tangentLocal,
  textureLoad,
  texture,
  uv,
  varying,
  varyingProperty,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import { createRig, type Footballer, type Input, type Part } from "./rig.ts";
import { createCloth, POINTS } from "./cloth.ts";
import { createFace } from "./face.ts";
import { lookOf, type Look, type Measured, type Skins } from "./looks.ts";

type N = any; // TSL nodes chain at runtime; their static types add nothing here
export type Kit = {
  shirt: string;
  second: string;
  shorts: string;
  socks: string;
  /** The sleeves, when they differ from the body. */ sleeve?: string;
  pattern?: keyof typeof PATTERN;
  /** How many stripes or hoops, of both colours together, cross the front. */ count?: number;
};
export type Person = {
  kit: Kit;
  name: string;
  number: number | null;
  /** Metres. */ height?: number | undefined;
  left?: boolean;
  keeper?: boolean;
  team: 0 | 1;
  /** What his own photo says about skin and hair, when there is one. */ measured?: Measured | undefined;
  /** A particular head, and sleeves to the wrist: only for the crowd. */ look?: string;
  coat?: boolean;
  /** Referee or assistant: no crest, name or number. */ official?: boolean;
};
/** A name and number that can be printed on a shirt. */
export type Print = { name: string; number: number | null; measured?: Measured | undefined };
/** Where each picture lives, by file name without extension. */
export type Pictures = (name: string) => Promise<ImageBitmap>;
const PATTERN = { plain: 0, stripes: 1, hoops: 2, halves: 3, band: 4, sash: 5 };
/** Numbers kept for each man in the wardrobe: texels, four values each. */
const ROW = 11;
const BOOTS = ["#f4f5f5", "#1a1c1e", "#e8463a", "#f4f5f5", "#d9e021", "#1a1c1e", "#38b6d8"];

export async function createFigures(
  f: Footballer,
  people: Person[],
  pictures: Pictures,
  skins: Skins,
  crests: (HTMLImageElement | null)[],
  font: string,
  bench: Print[] = [],
) {
  const group = new THREE.Group(),
    rig = createRig(f),
    B = rig.bones,
    CLOTH = B * 2 + 2,
    FACE = CLOTH + POINTS,
    W = FACE + 2,
    drape = createCloth(f.bones),
    skull = f.bones.findIndex((b) => b.name === "Head"),
    table = new Float32Array(W * people.length * 4),
    bones = new THREE.DataTexture(table, W, people.length, THREE.RGBAFormat, THREE.FloatType);
  const men = people.map((p, i) => ({
    ...p,
    look: p.look
      ? ({ head: p.look, skin: skins.tone[p.look] ?? [0.4, 0.25, 0.18], hair: null, measured: false } as Look)
      : lookOf(p.name, p.measured, skins),
    scale: Math.min(1.1, Math.max(0.9, (p.height ?? 1.82) / 1.82)),
    mover: rig.create(i + 1, Math.min(1.1, Math.max(0.9, (p.height ?? 1.82) / 1.82)), p.left),
    hang: drape(),
    face: createFace(i + 1, skull),
  }));

  const picture = async (name: string, srgb: boolean) => {
    const t = new THREE.Texture(await pictures(name));
    t.flipY = false;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 8;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.needsUpdate = true;
    return t;
  };
  /** These pictures were drawn with the origin at the bottom left. */
  const st: N = vec2(uv().x, float(1).sub(uv().y));

  /* ---------- names and numbers for the backs of the shirts ---------- */
  const prints: Print[] = [...people, ...bench],
    COLS = 8,
    ROWS = Math.ceil(prints.length / COLS),
    paper = document.createElement("canvas");
  paper.width = COLS * 256;
  paper.height = ROWS * 256;
  const c = paper.getContext("2d")!;
  c.textAlign = "center";
  c.textBaseline = "alphabetic";
  c.fillStyle = "#fff";
  prints.forEach((m, i) => {
    if ((m as Person).official) return;
    const x = (i % COLS) * 256 + 128,
      y = Math.floor(i / COLS) * 256,
      last = m.name.split(" ").slice(-1)[0]!.toUpperCase();
    let size = 46;
    c.font = `700 ${size}px ${font}`;
    while (c.measureText(last).width > 226 && size > 20) c.font = `700 ${--size}px ${font}`;
    c.fillText(last, x, y + 54);
    if (m.number !== null) {
      c.font = `700 178px ${font}`;
      c.fillText(String(m.number), x, y + 214);
    }
  });
  const badges = new THREE.CanvasTexture(
    (() => {
      const b = document.createElement("canvas");
      b.width = 256;
      b.height = 128;
      const d = b.getContext("2d")!;
      crests.forEach((im, i) => {
        if (im) {
          const iw = im.naturalWidth || 100,
            ih = im.naturalHeight || 100,
            k = 116 / Math.max(iw, ih);
          d.drawImage(im, i * 128 + 64 - (iw * k) / 2, 64 - (ih * k) / 2, iw * k, ih * k);
        }
      });
      return b;
    })(),
  );
  badges.colorSpace = THREE.SRGBColorSpace;
  badges.flipY = false;
  badges.anisotropy = 8;
  const print = new THREE.CanvasTexture(paper);
  print.flipY = false;
  print.anisotropy = 8;

  /* ---------- bending ---------- */
  const man: N = attribute("man", "float"),
    cell = (x: N): N => textureLoad(bones, ivec2(int(x), int(man)));
  const spin = (q: N, v: N): N => v.add(q.xyz.cross(q.xyz.cross(v).add(v.mul(q.w))).mul(2));
  const swing = (y: N, z: N, a: N): { y: N; z: N } => ({
    y: y.mul(cos(a)).sub(z.mul(sin(a))),
    z: y.mul(sin(a)).add(z.mul(cos(a))),
  });
  /** How far the cloth has slid over him here, for the folds. */
  const slid: N = varyingProperty("vec3", "slid");
  const bend = (what: "kit" | "face" | "hair"): N =>
    Fn(() => {
      const j: N = attribute("joints", "vec4"),
        w: N = attribute("weights", "vec4"),
        e: N = attribute("extra", "vec4"),
        body: N = cell(float(B * 2)).toVar(),
        nrm: N = attribute("normal", "vec3"),
        tan: N = attribute("tangent", "vec4");
      let rest: N = positionGeometry;
      if (what === "face") {
        // jaw, then lids and eyeballs, each about its own hinge; brows and the corners of the mouth slide
        const a: N = cell(float(FACE)).toVar(),
          b: N = cell(float(FACE + 1)).toVar(),
          side: N = sign(rest.x),
          corner: N = max(e.w.negate(), 0),
          J = [1.618, 0.025] as const,
          E = [1.686, 0.094] as const;
        const jaw = swing(rest.y.sub(J[0]), rest.z.sub(J[1]), e.y.mul(a.w).mul(0.17)),
          y1: N = jaw.y.add(J[0]).add(max(e.w, 0).mul(b.x).mul(0.006)).add(corner.mul(b.y).mul(0.0045)),
          z1: N = jaw.z.add(J[1]).sub(corner.mul(b.y).mul(0.002));
        const lid: N = max(e.x, 0)
            .mul(a.x.mul(0.6).add(a.z.mul(0.45)))
            .add(min(e.x, 0).mul(a.x.mul(0.12).sub(a.z.mul(0.2))))
            .add(e.z.mul(a.z)),
          o = swing(y1.sub(E[0]), z1.sub(E[1]), lid),
          turnY: N = e.z.mul(a.y),
          ex: N = rest.x.sub(side.mul(0.032));
        const x2: N = mix(
            rest.x.add(side.mul(corner).mul(b.y).mul(0.004)),
            side
              .mul(0.032)
              .add(ex.mul(cos(turnY)))
              .add(o.z.mul(sin(turnY))),
            step(0.5, e.z),
          ),
          z2: N = mix(o.z, o.z.mul(cos(turnY)).sub(ex.mul(sin(turnY))), step(0.5, e.z));
        rest = vec3(x2, o.y.add(E[0]), z2.add(E[1])).toVar();
      }
      // One expression each: the shader compiler drops running totals that only feed the normal.
      const pull = (["x", "y", "z", "w"] as const).map((k) => {
          const b: N = j[k].mul(2);
          return { q: cell(b).toVar() as N, s: cell(b.add(1)) as N, w: w[k] as N };
        }),
        sum = (of: (b: (typeof pull)[number]) => N): N =>
          pull.map((b) => of(b).mul(b.w)).reduce((a: N, b: N) => a.add(b));
      const p: N = sum((b) => spin(b.q, rest)).add(sum((b) => b.s.xyz)),
        n0: N = sum((b) => spin(b.q, nrm)).normalize();
      let move: N = vec3(0),
        tip: N = vec3(0);
      if (what === "kit") {
        const life: N = cell(float(B * 2 + 1)).toVar(),
          hung: N = e.z.add(e.w),
          pullOn: N = cell(e.x.add(CLOTH))
            .xyz.mul(e.z)
            .add(cell(e.y.add(CLOTH)).xyz.mul(e.w))
            .toVar();
        // Small waves run down loose cloth while it moves.
        const run: N = life.x.mul(hung).mul(0.0042),
          beat: N = sin(life.y.mul(1.7).add(rest.y.mul(26)).add(rest.x.mul(17))).add(
            sin(life.y.mul(2.9).add(rest.x.mul(31)).add(rest.z.mul(23))).mul(0.6),
          );
        move = pullOn.add(n0.mul(beat.mul(run)));
        // Where the cloth swings away it also tips, so it must catch the light differently.
        const sleeve: N = step(3.5, e.x).mul(step(e.x, 5.5)),
          along: N = mix(vec3(0, -1, 0), vec3(sign(rest.x), 0, 0), sleeve),
          down: N = spin(pull[0]!.q, along);
        tip = down.mul(dot(pullOn, n0)).mul(sqrt(max(hung, 0)).mul(mix(float(4.2), float(8), sleeve)));
        slid.assign(
          vec3(
            dot(pullOn, spin(pull[0]!.q, vec3(1, 0, 0))),
            dot(pullOn, spin(pull[0]!.q, vec3(0, 1, 0))),
            length(pullOn).add(run.mul(3)),
          ),
        );
      }
      (normalLocal as N).assign(n0.sub(tip).normalize());
      (tangentLocal as N).assign(sum((b) => spin(b.q, tan.xyz)).normalize());
      return p.mul(body.w).add(move).add(body.xyz);
    })();

  /** Skin and cloth catch a little light at grazing angles, as real ones do. */
  const edge = (): N =>
    pow(clamp(float(1).sub(dot(normalWorld as N, (cameraPosition as N).sub(positionWorld).normalize())), 0, 1), 3);
  /** Light that enters skin comes out again a little further on, and redder: a soft warm edge where a floodlight stops. */
  const LAMPS = [
    [-52, 58, 46],
    [56, 60, 40],
  ].map((l) => new THREE.Vector3(...(l as [number, number, number])).normalize());
  const under = (skin: N): N =>
    LAMPS.map((l): N => {
      const d: N = dot(normalWorld as N, vec3(l.x, l.y, l.z));
      return smoothstep(-0.35, 0.02, d).mul(smoothstep(0.42, 0.04, d));
    })
      .reduce((a: N, b: N) => a.add(b))
      .mul(skin.mul(vec3(0.05, 0.017, 0.011)));
  const shape = (p: Part, who: number[], m: THREE.MeshStandardNodeMaterial) => {
    const g = new THREE.InstancedBufferGeometry();
    g.instanceCount = who.length;
    g.setIndex(new THREE.BufferAttribute(p.index, 1));
    g.setAttribute("position", new THREE.BufferAttribute(p.position, 3));
    g.setAttribute("uv", new THREE.BufferAttribute(p.uv, 2));
    g.setAttribute("tangent", new THREE.BufferAttribute(p.tangent, 4, true));
    const n4 = p.normal,
      n3 = new Float32Array((n4.length / 4) * 3);
    for (let i = 0; i < n4.length / 4; i++) for (let k = 0; k < 3; k++) n3[i * 3 + k] = n4[i * 4 + k]! / 127;
    g.setAttribute("normal", new THREE.BufferAttribute(n3, 3));
    g.setAttribute("extra", new THREE.BufferAttribute(p.extra, 4));
    g.setAttribute("joints", new THREE.BufferAttribute(Float32Array.from(p.joints), 4));
    g.setAttribute(
      "weights",
      new THREE.BufferAttribute(
        Float32Array.from(p.weights, (x) => x / 255),
        4,
      ),
    );
    g.setAttribute("man", new THREE.InstancedBufferAttribute(Float32Array.from(who), 1));
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  const rgb = (h: string) => {
    const x = new THREE.Color(h);
    return [x.r, x.g, x.b];
  };

  /* A figure can change into any substitute, so every head either of them needs is drawn for him;
     the one he is not using shrinks to nothing. */
  const looks = [...men.map((m) => m.look), ...bench.map((b) => lookOf(b.name, b.measured, skins))],
    ids = [...new Set(looks.map((l) => l.head))].sort();

  /* ---------- body: skin, boots, and cloth dyed in the club's colours ---------- */
  const [skinMap, maskMap, wrinkle] = await Promise.all([
    picture("body", true),
    picture("mask", false),
    picture("body-normal", false),
  ]);
  // What each man wears, one row a man; graphics cards allow too few separate buffers for this.
  const wear = new Float32Array(ROW * people.length * 4),
    wardrobe = new THREE.DataTexture(wear, ROW, people.length, THREE.RGBAFormat, THREE.FloatType);
  // The inside of a collar is cloth too, so both sides are drawn.
  const cloth = new THREE.MeshStandardNodeMaterial({ metalness: 0, side: THREE.DoubleSide });
  cloth.positionNode = bend("kit");
  {
    const at: N = varying(positionGeometry as N),
      x: N = at.x,
      y: N = at.y,
      z: N = at.z,
      whose: N = varying(man),
      worn = (k: number): N => textureLoad(wardrobe, ivec2(k, int(whose.add(0.5)))).toVar();
    const w0: N = worn(0),
      w1: N = worn(1),
      w2: N = worn(2),
      w3: N = worn(3),
      w4: N = worn(4),
      shirtC: N = w0.xyz,
      second: N = w1.xyz,
      shortsC: N = w2.xyz,
      socksC: N = w3.xyz,
      w5: N = worn(5),
      tone: N = w5.xyz,
      w6: N = worn(6),
      boot: N = w6.xyz,
      arms: N = worn(10).xyz,
      ink: N = w4.xyz,
      kind: N = vec4(w0.w, w3.w, w4.w, w1.w);
    // The inside of the neck opening was never painted, so it counts as shirt by its place.
    const inner: N = step(1.42, y).mul(step(abs(x), 0.17)),
      dyes: N = texture(maskMap, st),
      mask: N = vec3(
        max(dyes.r.mul(step(0.7, y)), inner),
        dyes.g.mul(inner.oneMinus()).mul(step(0.4, y)),
        dyes.b.mul(step(y, 0.62)),
      ),
      base: N = texture(skinMap, st),
      shade: N = mix(base.r.div(0.6), float(0.8), inner.mul(dyes.r.oneMinus())),
      is = (n: number): N => step(abs(kind.x.sub(n)), 0.5),
      sleeve: N = smoothstep(0.188, 0.2, abs(x)).mul(step(1.1, y)),
      soft = (v: N, w2: N): N => {
        const e: N = abs(fract(v.div(w2)).sub(0.5)),
          k: N = max(fwidth(v).div(w2), 0.012);
        return smoothstep(float(0.25).sub(k), float(0.25).add(k), e);
      };
    const around: N = select(sleeve.greaterThan(0.5), z.mul(1.15).add(0.03), x.add(w6.w.mul(0.5)));
    const second01: N = max(
      max(is(1).mul(soft(around, w6.w)), is(2).mul(soft(y, w6.w))),
      max(
        max(is(3).mul(step(0, x)), is(4).mul(step(1.22, y)).mul(step(y, 1.31)).mul(sleeve.oneMinus())),
        is(5)
          .mul(step(abs(y.sub(1.2).sub(x.mul(1.05))), 0.062))
          .mul(sleeve.oneMinus()),
      ),
    );
    // A ribbed band two centimetres wide along the edge of the neck opening.
    const fz: N = z.add(0.03),
      rr: N = length(vec2(x, fz)),
      cs: N = fz.div(max(rr, 0.001)),
      lip: N = float(1.537).sub(fz.mul(mix(float(0.2), float(0.5), step(0, fz)))),
      wide: N = mix(cs.mul(0.032).add(0.07), cs.mul(0.024).add(0.075), step(0, cs)),
      collar: N = smoothstep(0.022, 0.0195, length(vec2(max(rr.sub(wide), 0), max(lip.sub(y), 0)))).mul(step(1.42, y));
    let shirt: N = mix(mix(shirtC, second, second01), arms, sleeve.mul(is(2).oneMinus()));
    shirt = mix(shirt, select(is(1).greaterThan(0.5), shirtC, second), collar);
    // name and number, printed on the back; the crest sits over the heart
    const bx: N = float(0.5).sub(x.div(0.3)),
      by: N = float(1.4).sub(y).div(0.32),
      back: N = step(z, -0.02).mul(step(0, bx)).mul(step(bx, 1)).mul(step(0, by)).mul(step(by, 1)),
      letters: N = texture(print, vec2(kind.y.add(bx.mul(1 / COLS)), kind.z.add(by.mul(1 / ROWS)))).a.mul(back);
    const field: N = is(1)
      .mul(back)
      .mul(smoothstep(0.02, 0.03, by))
      .mul(smoothstep(0.9, 0.88, by))
      .mul(smoothstep(0.04, 0.06, bx))
      .mul(smoothstep(0.96, 0.94, bx));
    shirt = mix(shirt, shirtC, field);
    shirt = mix(shirt, ink, letters.mul(0.96));
    const cx: N = x.sub(0.055).div(0.07),
      cy: N = float(1.345).sub(y).div(0.07),
      front: N = step(0.02, z).mul(step(0, cx)).mul(step(cx, 1)).mul(step(0, cy)).mul(step(cy, 1)),
      badge: N = texture(badges, vec2(kind.w.mul(0.5).add(float(1).sub(cx).mul(0.5)), cy));
    shirt = mix(shirt, badge.rgb, badge.a.mul(front));
    const sock: N = mix(socksC, second, smoothstep(0.445, 0.452, y).mul(0.9));
    const fabric: N = mask.r.add(mask.g).add(mask.b).clamp(0, 1),
      dyed: N = mix(mix(sock, shortsC, step(0.5, mask.g)), shirt, step(0.5, mask.r)).mul(shade),
      isBoot: N = step(y, 0.13).mul(fabric.oneMinus()),
      hand: N = step(0.52, abs(x)).mul(w2.w);
    const skin: N = mix(mix(base.rgb.div(skins.unit).mul(tone), base.rgb.mul(boot), isBoot), color(0xe9edf0), hand);
    const arm: N = w5.w
      .mul(step(0.19, abs(x)))
      .mul(step(abs(x), 0.53))
      .mul(step(0.9, y));
    /* a tracksuit goes down to the boots */ const leg: N = w5.w.mul(step(0.13, y)).mul(step(y, 0.95)),
      under2: N = fabric.oneMinus();
    cloth.colorNode = vec4(
      mix(
        mix(mix(skin, dyed, step(0.5, fabric)), shirtC.mul(0.92), arm.mul(under2)),
        shortsC.mul(0.92),
        leg.mul(under2),
      ) as N,
      1,
    );
    cloth.aoNode = mix(float(0.12), float(1), step(0, faceDirection as N)); // little light gets inside a shirt
    cloth.roughnessNode = mix(mix(float(0.56), float(0.34), isBoot), float(0.78), fabric);
    // Two copies of the same folds, one sliding with the cloth: creases shift instead of being printed on him.
    const drift: N = vec2(slid.x, slid.y).mul(0.32).clamp(-0.012, 0.012).mul(fabric),
      crease: N = mix(texture(wrinkle, st), texture(wrinkle, st.add(drift)), fabric.mul(0.7)),
      knit: N = sin(st.x.mul(2600))
        .mul(sin(st.y.mul(2600)))
        .mul(smoothstep(0.0012, 0.0002, fwidth(st.y)))
        .mul(fabric);
    cloth.normalNode = normalMap(
      crease,
      vec2(1, 1).mul(mix(float(0.9), float(0.95).add(slid.z.mul(9)).min(1.5), fabric)),
    );
    cloth.colorNode = vec4((cloth.colorNode as N).rgb.mul(knit.mul(0.07).add(1)), 1);
    cloth.emissiveNode = (cloth.colorNode as N).rgb
      .mul(edge())
      .mul(mix(float(0.05), float(0.12), fabric))
      .add(
        under((cloth.colorNode as N).rgb)
          .mul(fabric.oneMinus())
          .mul(isBoot.oneMinus()),
      );
  }
  const lum = (h: string) => {
    const [r, g, b] = rgb(h) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ink = (k: Kit) => {
    const l = lum(k.shirt),
      want = (h: string) => Math.abs(l - lum(h));
    return want(k.second) > 0.22 && k.pattern !== "stripes" ? k.second : l > 0.35 ? "#111314" : "#f6f7f7";
  };
  /** Metres from one stripe to the next of the same colour. */
  const across = (k: Kit) => ((k.pattern === "hoops" ? 0.6 : 0.36) * 2) / Math.min(16, Math.max(3, k.count ?? 7));
  const all = men.map((_, i) => i);
  men.forEach((m, i) => {
    const row = [
      [...rgb(m.kit.shirt), PATTERN[m.kit.pattern ?? "plain"]],
      [...rgb(m.kit.second), m.official ? 2 : m.team],
      [...rgb(m.kit.shorts), m.keeper ? 1 : 0],
      [...rgb(m.kit.socks), 0],
      [...rgb(ink(m.kit)), 0],
      [...m.look.skin, m.coat ? 1 : 0],
      [...(m.keeper || m.official ? [0.1, 0.1, 0.11] : rgb(BOOTS[i % BOOTS.length]!)), across(m.kit)],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [...rgb(m.kit.sleeve ?? m.kit.shirt), 0],
    ];
    wear.set(row.flat(), i * ROW * 4);
  });
  /** Puts one of the printed names on a man's back, for a substitute who takes his place. */
  const dress = (i: number, print: number) => {
    const u = (print % COLS) / COLS,
      v = Math.floor(print / COLS) / ROWS,
      o = i * ROW * 4;
    if (wear[o + 28] === print + 1) return;
    wear[o + 15] = u;
    wear[o + 19] = v;
    // One skin colour from head to boots; the pictures only add its freckles, veins and lips.
    const l = looks[print]!,
      drawn = skins.hair[l.head] ?? [0.02, 0.015, 0.012];
    wear[o + 28] = print + 1;
    wear[o + 29] = ids.indexOf(l.head);
    for (let k = 0; k < 3; k++) {
      wear[o + 20 + k] = l.skin[k]!;
      wear[o + 32 + k] = l.skin[k]! / skins.unit;
      wear[o + 36 + k] = l.hair ? Math.min(5, Math.max(0.12, l.hair[k]! / Math.max(0.0015, drawn[k]!))) : 1;
    }
    wardrobe.needsUpdate = true;
  };
  all.forEach((i) => dress(i, i));
  wardrobe.needsUpdate = true;
  shape(
    f.parts.find((p) => p.name === "body")!,
    all,
    cloth,
  );

  /* ---------- heads and hair ---------- */
  await Promise.all(
    ids.map(async (look, id) => {
      const who = all.filter(
        (i) =>
          men[i]!.look.head === look ||
          (!men[i]!.coat && !men[i]!.official && looks.slice(people.length).some((l) => l.head === look)),
      );
      if (!who.length) return;
      // Zero size for anyone wearing another head: no pixels, no shadow.
      const worn = (k: number): N => textureLoad(wardrobe, ivec2(k, int(man))),
        on: N = step(abs(worn(7).y.sub(id)), 0.5),
        body: N = cell(float(B * 2)),
        placed = (what: "face" | "hair"): N => mix(vec3(body.x, 1, body.z), bend(what), on);
      const [face, bumps, area] = await Promise.all([
          picture(look, true),
          picture(`${look}-normal`, false),
          picture(`${look}-mask`, false),
        ]),
        m = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
      m.positionNode = placed("face");
      const t: N = texture(face, st),
        a: N = texture(area, st),
        skin: N = varying(worn(8).xyz),
        dye: N = varying(worn(9).xyz),
        hairy: N = a.r,
        c: N = mix(mix(t.rgb.mul(skin), t.rgb.mul(dye).min(0.5), hairy), t.rgb, a.g).toVar();
      m.colorNode = vec4(c, 1);
      m.normalNode = normalMap(texture(bumps, st), vec2(0.9, 0.9));
      const flesh: N = a.r.oneMinus().mul(a.g.oneMinus()),
        sweat: N = varying(cell(float(FACE + 1)).z),
        wet: N = smoothstep(0.35, 0.95, sweat);
      // Forehead, nose and cheekbones shine first; eyes are wet, so they always catch a floodlight.
      const middle: N = smoothstep(0.2, 0.02, abs(st.x.sub(0.5)))
          .mul(smoothstep(0.12, 0.2, st.y))
          .mul(smoothstep(0.42, 0.34, st.y)),
        white: N = smoothstep(0.08, 0.3, min(t.r, min(t.g, t.b)));
      m.emissiveNode = c.mul(edge()).mul(0.05).add(under(c).mul(flesh));
      m.roughnessNode = mix(
        mix(mix(float(0.62), float(0.4), middle.mul(wet.mul(0.7).add(0.3))), float(0.82), hairy),
        mix(float(0.4), float(0.09), white),
        a.g,
      );
      shape(
        f.parts.find((p) => p.name === look)!,
        who,
        m,
      );
      const hair = f.parts.find((p) => p.name === `${look}-hair`);
      if (!hair) return;
      const strands: N = texture(await picture(`${look}-hair`, true), st),
        h = new THREE.MeshStandardNodeMaterial({
          metalness: 0,
          roughness: 0.72,
          side: THREE.DoubleSide,
          alphaTest: 0.45,
        });
      h.positionNode = placed("hair");
      h.colorNode = vec4(strands.rgb.mul(dye).min(0.5), strands.a);
      h.alphaToCoverage = true;
      shape(hair, who, h);
    }),
  );

  /** Moves one player. Call `flush` once after all of them. */
  const move = (i: number, input: Input & { /** Off the pitch and not drawn. */ gone?: boolean | undefined }) => {
    const m = men[i]!,
      s = m.mover.state;
    m.mover.update(input);
    const o = i * W * 4;
    table.set(s.out, o);
    m.hang(s.out, s.x, s.z, m.scale, input.dt, input.snap, table, o + CLOTH * 4);
    m.face(input, s, table, o + FACE * 4);
    const e = o + B * 8;
    table[e] = s.x;
    table[e + 1] = 0;
    table[e + 2] = s.z;
    table[e + 3] = input.gone ? 0 : m.scale;
    table[e + 4] = Math.min(1.6, 0.25 + s.speed * 0.2);
    table[e + 5]! += input.dt * (3 + s.speed * 2.2);
  };
  /** Not there at all: no pixels, no shadow, no work. */
  const hide = (i: number) => {
    table[i * W * 4 + B * 8 + 3] = 0;
  };
  return {
    group,
    men,
    prints,
    dress,
    move,
    hide,
    flush: () => {
      bones.needsUpdate = true;
    },
  };
}

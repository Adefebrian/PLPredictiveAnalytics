/** The same match on a drawn board: numbered players from above, who has it, where it goes, how each side stands. */
import type { Moment, stageMatch } from "./match.ts";
import type { Kit } from "../../../prototype/src/lib/colours.ts";
import { initials } from "./text.ts";
type Match = ReturnType<typeof stageMatch>;
export type Box = { x: number; y: number; w: number; h: number };
export type Layers = { shots: boolean; trail: boolean; shape: boolean };
type Disc = { name: string; number: string };
const INK = "#0a0b0d",
  LINE = "rgba(243,245,246,.42)",
  MARGIN = 3.2;
const light = (hex: string) => {
  const n = parseInt(hex.slice(1), 16),
    f = (v: number) => {
      v /= 255;
      return v <= 0.04 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
  return 0.2126 * f(n >> 16) + 0.7152 * f((n >> 8) & 255) + 0.0722 * f(n & 255);
};
const surname = (s: string) => {
  const w = s.split(" ");
  return w.length > 1 && /^(van|de|da|dos|el|al|di|le|ter)$/i.test(w.at(-2)!) ? w.slice(-2).join(" ") : w.at(-1)!;
};

export function createFlat(
  canvas: HTMLCanvasElement,
  M: Match,
  kits: [Kit, Kit],
  keepers: [string, string],
  tones: [string, string],
  number: (name: string) => string,
) {
  const c = canvas.getContext("2d")!,
    base = document.createElement("canvas");
  let dpr = 1,
    W = 0,
    H = 0,
    k = 1,
    ox = 0,
    oy = 0,
    r = 12,
    small = false;
  let heat: { image: HTMLCanvasElement; on: number } | null = null,
    old: HTMLCanvasElement | null = null;
  const X = (x: number) => ox + x * k,
    Y = (z: number) => oy + z * k,
    seen = new Float32Array(22),
    face = new Float32Array(22),
    /** How far each disc is nudged so it does not sit on another. */ off = new Float32Array(44),
    aim = new Float32Array(44);
  const layout = (w: number, h: number, box: Box, ratio: number) => {
    dpr = ratio;
    W = w;
    H = h;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    k = Math.min(box.w / (105 + MARGIN * 2), box.h / (68 + MARGIN * 2));
    ox = box.x + box.w / 2;
    oy = box.y + box.h / 2;
    small = k < 4.6;
    r = Math.max(10, Math.min(15, k * 2));
    base.width = canvas.width;
    base.height = canvas.height;
    const g = base.getContext("2d")!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = INK;
    g.fillRect(0, 0, w, h);
    g.fillStyle = "#0e1f19";
    g.fillRect(X(-52.5 - MARGIN), Y(-34 - MARGIN), (105 + MARGIN * 2) * k, (68 + MARGIN * 2) * k);
    g.fillStyle = "#112620";
    for (let i = 0; i < 20; i += 2) g.fillRect(X(-52.5 + i * 5.25), Y(-34), 5.25 * k, 68 * k);
    g.strokeStyle = LINE;
    g.lineWidth = Math.max(1, k * 0.16);
    const rect = (x0: number, z0: number, x1: number, z1: number) =>
        g.strokeRect(X(x0), Y(z0), (x1 - x0) * k, (z1 - z0) * k),
      arc = (x: number, z: number, m: number, a = 0, b = Math.PI * 2) => {
        g.beginPath();
        g.arc(X(x), Y(z), m * k, a, b);
        g.stroke();
      };
    rect(-52.5, -34, 52.5, 34);
    g.beginPath();
    g.moveTo(X(0), Y(-34));
    g.lineTo(X(0), Y(34));
    g.stroke();
    arc(0, 0, 9.15);
    for (const s of [-1, 1]) {
      const at = (a: number, b: number) => (s < 0 ? rect(-52.5, -b, -52.5 + a, b) : rect(52.5 - a, -b, 52.5, b));
      at(16.5, 20.16);
      at(5.5, 9.16);
      const half = Math.acos(5.5 / 9.15);
      arc(s * 41.5, 0, 9.15, s < 0 ? -half : Math.PI - half, s < 0 ? half : Math.PI + half);
      g.fillStyle = LINE;
      g.beginPath();
      g.arc(X(s * 41.5), Y(0), Math.max(1.4, k * 0.22), 0, 7);
      g.fill();
      g.fillStyle = "rgba(243,245,246,.16)";
      g.fillRect(s < 0 ? X(-54.7) : X(52.5), Y(-3.66), 2.2 * k, 7.32 * k);
      rect(s < 0 ? -54.7 : 52.5, -3.66, s < 0 ? -52.5 : 54.7, 3.66);
    }
  };
  const setHeat = (image: HTMLCanvasElement | null) => {
    if (heat && image !== heat.image) old = heat.on > 0.01 ? heat.image : null;
    heat = image ? { image, on: 0 } : null;
  };
  const draw = (m: Moment, now: number, dt: number, show: Layers, subject: string) => {
    const s = m.scene,
      next = M.scenes[m.index + 1];
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.drawImage(base, 0, 0);
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.lineJoin = c.lineCap = "round";
    c.imageSmoothingEnabled = true;
    c.imageSmoothingQuality = "high";
    if (heat) {
      heat.on = dt ? Math.min(1, heat.on + dt * 4) : 1;
      if (heat.on === 1) old = null;
    }
    if (old) {
      c.globalAlpha = 1 - (heat?.on ?? 1);
      c.drawImage(old, X(-52.5), Y(-34), 105 * k, 68 * k);
    }
    if (heat) {
      c.globalAlpha = heat.on;
      c.drawImage(heat.image, X(-52.5), Y(-34), 105 * k, 68 * k);
    }
    c.globalAlpha = 1;
    if (show.shape) {
      c.globalAlpha = 0.62;
      c.lineWidth = 2;
      for (const line of M.rows(now)) {
        c.strokeStyle = tones[line[0]! < 11 ? 0 : 1]!;
        const p = line
          .filter((i) => !m.gone[i])
          .map((i) => m.men[i]!)
          .sort((a, b) => a.z - b.z);
        c.beginPath();
        p.forEach((q, i) => (i ? c.lineTo(X(q.x), Y(q.z)) : c.moveTo(X(q.x), Y(q.z))));
        c.stroke();
      }
      c.globalAlpha = 1;
    }
    if (show.shots)
      for (const q of M.scenes) {
        if (q.shot > now) break;
        if (q.foul || q.offside || q.ev.type === "var") continue;
        const a = Math.max(3.5, Math.sqrt(q.ev.xg ?? 0.02) * k * 2.6);
        c.beginPath();
        c.arc(X(q.spot.x), Y(q.spot.z), a, 0, 7);
        if (q.stands) {
          c.fillStyle = "#fcee0a";
          c.fill();
        } else {
          c.strokeStyle = tones[q.side];
          c.lineWidth = 2;
          c.stroke();
        }
      }
    if (show.trail && m.ballSeen) {
      let a = m.ball;
      for (let i = 1; i < 26; i++) {
        const b = M.ballOnly(now - i * 0.034);
        if (Math.hypot(a.x - b.x, a.z - b.z) > 3) break;
        c.strokeStyle = "#27e0f5";
        c.globalAlpha = (1 - i / 26) ** 1.4 * 0.9;
        c.lineWidth = Math.max(1.5, 3.2 * (1 - i / 30));
        c.beginPath();
        c.moveTo(X(a.x), Y(a.z));
        c.lineTo(X(b.x), Y(b.z));
        c.stroke();
        a = b;
      }
      c.globalAlpha = 1;
    }
    if (s.stands && now > s.arrives && now < s.arrives + 1.6)
      for (const d of [0, 0.22]) {
        const u = (now - s.arrives - d) / 1.2;
        if (u > 0 && u < 1) {
          c.strokeStyle = "#fcee0a";
          c.globalAlpha = (1 - u) ** 1.5;
          c.lineWidth = 3 * (1 - u) + 1;
          c.beginPath();
          c.arc(X(s.mouth.x), Y(s.mouth.z), (1.5 + 11 * (1 - (1 - u) ** 3)) * k, 0, 7);
          c.stroke();
          c.globalAlpha = 1;
        }
      }

    /* players, farther ones first so labels sit on top in a steady order */
    const who = (i: number): Disc => {
      const name = s.cast.find((q) => q.i === i)?.name ?? M.nameAt(i, now);
      return { name, number: number(name) };
    };
    const size = small ? 11 : 13,
      boxes: Box[] = [];
    // Two men in the same spot are nudged apart just enough to read both numbers; nobody moves more than a disc.
    for (let i = 0; i < 22; i++) {
      aim[i * 2] = 0;
      aim[i * 2 + 1] = 0;
    }
    for (let n = 0; n < 8; n++)
      for (let i = 0; i < 22; i++)
        for (let j = i + 1; j < 22; j++) {
          if (m.gone[i] || m.gone[j]) continue;
          const a = m.men[i]!,
            b = m.men[j]!,
            dx = X(a.x) + aim[i * 2]! - X(b.x) - aim[j * 2]! + (i - j) * 0.01,
            dy = Y(a.z) + aim[i * 2 + 1]! - Y(b.z) - aim[j * 2 + 1]!,
            d = Math.hypot(dx, dy) || 1,
            need = r * 2 + 3 - d;
          if (need <= 0) continue;
          aim[i * 2]! += (dx / d) * need * 0.5;
          aim[i * 2 + 1]! += (dy / d) * need * 0.5;
          aim[j * 2]! -= (dx / d) * need * 0.5;
          aim[j * 2 + 1]! -= (dy / d) * need * 0.5;
        }
    const ease = dt ? 1 - Math.exp(-10 * dt) : 1;
    for (let i = 0; i < 22; i++) {
      const l = Math.hypot(aim[i * 2]!, aim[i * 2 + 1]!),
        f = l > r * 2 ? (r * 2) / l : 1;
      for (let c = 0; c < 2; c++) off[i * 2 + c]! += (aim[i * 2 + c]! * f - off[i * 2 + c]!) * ease;
    }
    const px = (i: number) => X(m.men[i]!.x) + off[i * 2]!,
      py = (i: number) => Y(m.men[i]!.z) + off[i * 2 + 1]!;
    for (let i = 0; i < 22; i++) {
      boxes.push(
        m.gone[i] ? { x: -99, y: -99, w: 0, h: 0 } : { x: px(i) - r - 1, y: py(i) - r - 1, w: r * 2 + 2, h: r * 2 + 2 },
      );
    }
    for (let i = 0; i < 22; i++) {
      if (m.gone[i]) continue;
      const p = m.men[i]!,
        x = px(i),
        y = py(i),
        t = i < 11 ? 0 : 1,
        fill = i % 11 ? kits[t]!.shirt : keepers[t]!,
        dark = light(fill) > 0.3,
        d = who(i),
        v = Math.hypot(p.vx, p.vz),
        has = i === m.holder,
        picked = d.name === subject;
      if (v > 0.4) {
        const want = Math.atan2(p.vz, p.vx),
          turn = Math.atan2(Math.sin(want - face[i]!), Math.cos(want - face[i]!));
        face[i]! += dt ? turn * (1 - Math.exp(-9 * dt)) : turn;
      }
      const reach = Math.min(1, v / 6) * r * 0.75;
      if (reach > 1) {
        c.strokeStyle = fill;
        c.globalAlpha = 0.75;
        c.lineWidth = 3;
        c.beginPath();
        c.moveTo(x + Math.cos(face[i]!) * (r + 1), y + Math.sin(face[i]!) * (r + 1));
        c.lineTo(x + Math.cos(face[i]!) * (r + 1 + reach), y + Math.sin(face[i]!) * (r + 1 + reach));
        c.stroke();
        c.globalAlpha = 1;
      }
      if (has || picked) {
        c.strokeStyle = has ? "#fcee0a" : "#27e0f5";
        c.lineWidth = 2.5;
        c.beginPath();
        c.arc(x, y, r + 4, 0, 7);
        c.stroke();
      }
      c.fillStyle = fill;
      c.beginPath();
      c.arc(x, y, r, 0, 7);
      c.fill();
      c.strokeStyle = INK;
      c.lineWidth = 1.5;
      c.stroke();
      if (light(fill) < 0.05) {
        c.strokeStyle = "#a3acb4";
        c.lineWidth = 1.2;
        c.beginPath();
        c.arc(x, y, r - 0.6, 0, 7);
        c.stroke();
      }
      c.fillStyle = dark ? INK : "#ffffff";
      c.font = `700 ${size}px "Chakra Petch"`;
      c.textAlign = "center";
      c.textBaseline = "middle";
      if (d.number) c.fillText(d.number, x, y + 1);
      else if (d.name) {
        c.font = `700 ${size * 0.78}px "Chakra Petch"`;
        c.fillText(initials(d.name), x, y + 1);
      } // no known shirt number: his initials, not an empty disc
    }
    for (let n = 0; n < 23; n++) {
      // the man on the ball is labelled first, then whoever has room
      const i = n ? n - 1 : m.holder;
      if (i < 0 || m.gone[i] || (n && i === m.holder)) continue;
      const d = who(i),
        star = n === 0 || d.name === subject;
      if (small && !star) continue;
      const text = surname(d.name);
      c.font = `600 ${star ? 14 : 13}px "Chakra Petch"`;
      const w = c.measureText(text).width,
        b = { x: px(i) - w / 2 - 4, y: py(i) + r + (star ? 6 : 3), w: w + 8, h: star ? 20 : 16 };
      const hits = (b: Box) =>
        boxes.some((q, j) => j !== i && b.x < q.x + q.w && b.x + b.w > q.x && b.y < q.y + q.h && b.y + b.h > q.y);
      let clear = !hits(b);
      if (star && !clear) {
        const up = { ...b, y: py(i) - r - 7 - b.h };
        if (!hits(up)) {
          b.y = up.y;
          clear = true;
        }
      }
      const free = star || clear;
      if (free) boxes.push(b);
      const a = (seen[i] = dt ? Math.min(1, Math.max(0, seen[i]! + (free ? 1 : -1) * dt * 5)) : free ? 1 : 0);
      if (a < 0.02) continue;
      c.globalAlpha = a;
      c.textAlign = "center";
      c.textBaseline = "middle";
      if (n === 0) {
        c.fillStyle = "#f3f5f6";
        c.beginPath();
        c.moveTo(b.x, b.y);
        c.lineTo(b.x + b.w, b.y);
        c.lineTo(b.x + b.w, b.y + b.h - 6);
        c.lineTo(b.x + b.w - 6, b.y + b.h);
        c.lineTo(b.x, b.y + b.h);
        c.fill();
        c.fillStyle = INK;
      } else {
        c.strokeStyle = "rgba(10,11,13,.85)";
        c.lineWidth = 3;
        c.strokeText(text, px(i), b.y + b.h / 2 + 1);
        c.fillStyle = star ? "#27e0f5" : "#d3d9dd";
      }
      c.fillText(text, px(i), b.y + b.h / 2 + 1);
      c.globalAlpha = 1;
    }
    const flagged = s.offside && now > s.offside.flag - 0.1 && now < s.offside.flag + 3.2;
    if (flagged) {
      const x = X(s.offside!.line);
      c.setLineDash([8, 6]);
      c.strokeStyle = "#fcee0a";
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(x, Y(-34));
      c.lineTo(x, Y(34));
      c.stroke();
      c.setLineDash([]);
    }
    for (const [i, o] of M.crew.at(now).entries()) {
      if (i > 2) break;
      const x = X(o.x),
        y = Y(o.z),
        q = Math.max(5, r * 0.55);
      c.fillStyle = "#e9edee";
      c.strokeStyle = INK;
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(x, y - q);
      c.lineTo(x + q, y);
      c.lineTo(x, y + q);
      c.lineTo(x - q, y);
      c.closePath();
      c.fill();
      c.stroke();
      if (o.sign?.kind === "flag" && o.up > 0.3) {
        const d = o.z < 0 ? 1 : -1;
        c.strokeStyle = "#e9edee";
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(x, y + d * 22);
        c.stroke();
        c.fillStyle = "#fcee0a";
        c.fillRect(x, y + d * 22 - (d > 0 ? 12 : 0), 14, 12);
      }
    }
    if (s.foul?.card && now > s.shot + 0.9 && now <= s.end) {
      const x = px(s.foul.offender) + r + 5,
        y = py(s.foul.offender) - r - 9;
      c.fillStyle = INK;
      c.fillRect(x - 2, y - 2, 14, 18);
      c.fillStyle = s.foul.card === "red" ? "#ff3b4e" : "#fcee0a";
      c.fillRect(x, y, 10, 14);
    }
    if (m.ballSeen) {
      let x = X(m.ball.x),
        y = Y(m.ball.z);
      if (m.holder >= 0 && m.ball.y < 0.6) {
        const hx = px(m.holder),
          hy = py(m.holder),
          d = Math.hypot(x - hx, y - hy),
          near = r + 7;
        if (d < near) {
          const f = face[m.holder]!,
            k = 1 - d / near,
            ex = hx + Math.cos(f) * near,
            ey = hy + Math.sin(f) * near,
            w = Math.min(1, k * 2.5);
          x += (ex - x) * w;
          y += (ey - y) * w;
        }
      }
      const up = Math.max(0, m.ball.y - 0.11);
      if (up > 0.3) {
        c.fillStyle = "rgba(0,0,0,.4)";
        c.beginPath();
        c.ellipse(x, y, 5, 3.4, 0, 0, 7);
        c.fill();
      }
      c.fillStyle = "#fff";
      c.strokeStyle = INK;
      c.lineWidth = 2;
      c.beginPath();
      c.arc(x, y - up * k * 0.45, 5 + Math.min(3, up * 0.35), 0, 7);
      c.stroke();
      c.fill();
    }
    void next;
  };
  /** The nearest player to a point on the screen, if one is close. */
  const pick = (x: number, y: number, m: Moment) => {
    let best = -1,
      d = 26;
    m.men.forEach((p, i) => {
      if (m.gone[i]) return;
      const e = Math.hypot(X(p.x) - x, Y(p.z) - y);
      if (e < d) {
        d = e;
        best = i;
      }
    });
    return best;
  };
  return { layout, draw, setHeat, pick, size: () => [W, H] as const };
}

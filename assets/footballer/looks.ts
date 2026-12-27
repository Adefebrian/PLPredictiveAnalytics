/**
 * Turns what was measured in a player's own photo into a figure: the nearest of
 * the open-source heads, then his skin and hair colour laid over it. Heads stay
 * ordinary figures. They are matched on tone and haircut, never on likeness.
 */
export type Measured = {
  skin: string;
  light: number;
  hair: string | null;
  style?: "bald" | "braids" | "curls" | "long" | "swept";
  beard?: boolean;
};
/** Colours are linear light, 0 to 1. */
export type Look = {
  head: string;
  skin: [number, number, number];
  hair: [number, number, number] | null;
  measured: boolean;
};
/** `unit` is the grey every skin picture was evened out to; `tone` and `hair` are the colours the heads came with. */
export type Skins = {
  unit: number;
  tone: Record<string, [number, number, number]>;
  hair: Record<string, [number, number, number]>;
};

type Cut = "short" | "bald" | "braids" | "curls" | "long" | "swept";
const HEAD: Record<string, { cut: Cut; beard: 0 | 1 | 2 }> = {
  s02: { cut: "short", beard: 0 },
  a08: { cut: "short", beard: 0 },
  a20: { cut: "short", beard: 0 },
  a11: { cut: "short", beard: 0 },
  a07: { cut: "short", beard: 0 },
  a10: { cut: "short", beard: 0 },
  a01: { cut: "swept", beard: 0 },
  a16: { cut: "short", beard: 0 },
  a12: { cut: "short", beard: 0 },
  b05: { cut: "short", beard: 1 },
  s01: { cut: "short", beard: 1 },
  p07: { cut: "short", beard: 2 },
  m01: { cut: "swept", beard: 1 },
  a04: { cut: "curls", beard: 2 },
  s03: { cut: "braids", beard: 1 },
  a06: { cut: "long", beard: 0 },
  b04: { cut: "bald", beard: 0 },
};
/** Haircuts that can stand in for one another, and how far apart they are. */
const APART: Record<string, number> = {
  "short/swept": 0.5,
  "long/swept": 0.6,
  "curls/long": 0.8,
  "braids/long": 0.7,
  "braids/curls": 0.9,
  "curls/short": 1.2,
  "braids/swept": 1.2,
  "bald/short": 1.4,
};
const lot = (s: string) => {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return (h ^ (h >>> 15)) >>> 0;
};
const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4),
  rgb = (h: string) => [1, 3, 5].map((i) => lin(parseInt(h.slice(i, i + 2), 16) / 255)) as [number, number, number],
  lum = (c: number[]) => 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
/** How much light skin of this lightness (CIE L*) gives back. A lit photo runs brighter than the skin itself, which spans roughly 27 to 71. */
const back = (l: number) => ((27 + (Math.min(82, Math.max(30, l)) - 30) * 0.85 + 16) / 116) ** 3;

/** Skin colour for a lightness. Photos are warmer or cooler than life, so only the lightness is used; the hue follows measured human skin, warmer as it darkens. */
const tint = (light: number): [number, number, number] => {
  const u = Math.min(1, Math.max(0, (light - 32) / 46)),
    c = [1.86 - 0.4 * u, 1, 0.56 + 0.19 * u],
    k = back(light) / lum(c);
  return [c[0]! * k, c[1]! * k, c[2]! * k];
};

export function lookOf(name: string, m: Measured | undefined, S: Skins): Look {
  // Nobody is guessed at: without a photo he gets one middle tone, the same for everyone.
  const light = m?.light ?? 60,
    want = tint(light),
    cut: Cut = m?.style ?? "short",
    hair = m?.hair && cut !== "bald" ? rgb(m.hair) : null,
    y = Math.log(lum(want));
  let head = "s02",
    best = Infinity;
  for (const [id, h] of Object.entries(HEAD)) {
    if ((h.cut === "bald") !== (cut === "bald")) continue;
    if (!m && h.beard) continue;
    const own = lum(S.tone[id]!),
      tone = Math.abs(Math.log(own) - y),
      apart = h.cut === cut ? 0 : (APART[[h.cut, cut].sort().join("/")] ?? 1.6),
      shade =
        hair && S.hair[id]
          ? Math.abs(Math.log(Math.max(0.004, lum(S.hair[id]!))) - Math.log(Math.max(0.004, lum(hair)))) * 0.28
          : 0;
    const cost =
      tone * 1.15 +
      apart * 1.5 +
      shade +
      (m?.beard ? (2 - h.beard) * 0.45 : h.beard * (m ? 0.22 : 1)) +
      ((lot(name + id) % 1000) / 1000) * 0.45;
    if (cost < best) {
      best = cost;
      head = id;
    }
  }
  // Sampled hair includes sunlight on it, so it is taken a little darker.
  return {
    head,
    skin: want,
    hair: hair ? (hair.map((v) => Math.min(0.42, v * 0.62)) as [number, number, number]) : null,
    measured: !!m,
  };
}

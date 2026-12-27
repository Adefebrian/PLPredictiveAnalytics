/**
 * Club colours, set by hand from each club's traditional home kit. Not part of
 * the dataset; the credits page says so. `field` is the full-bleed colour, `ink`
 * the type that sits on it.
 */
export type Kit = {
  shirt: string;
  second: string;
  shorts: string;
  socks: string;
  pattern?: "stripes" | "hoops" | "halves" | "band" | "sleeves";
};
export type ClubColour = { field: string; ink: string; kit: Kit; change: Kit };

const W = "#f4f5f5",
  K = "#16181a",
  NAVY = "#16264d";
const white: Kit = { shirt: W, second: K, shorts: W, socks: W };
const dark: Kit = { shirt: "#1b2126", second: "#dfe4e6", shorts: "#1b2126", socks: "#1b2126" };
const mk = (field: string, ink: string, kit: Kit, change: Kit = white): ClubColour => ({ field, ink, kit, change });
const k = (shirt: string, second: string, shorts: string, socks: string, pattern?: Kit["pattern"]): Kit => ({
  shirt,
  second,
  shorts,
  socks,
  ...(pattern ? { pattern } : {}),
});
const all = (shirt: string, second: string): Kit => k(shirt, second, shirt, shirt);

export const COLOURS: Record<string, ClubColour> = {
  arsenal: mk("#d8040f", W, k("#d8040f", W, W, "#d8040f", "sleeves"), { ...dark, second: "#e9c94b" }),
  "aston-villa": mk("#6a1036", "#a9cdeb", k("#6a1036", "#9cc4e6", W, "#9cc4e6", "sleeves")),
  bournemouth: mk("#c8201c", W, k("#c8201c", K, K, K, "stripes")),
  brentford: mk("#d20a17", W, k("#d20a17", W, K, K, "stripes"), dark),
  "brighton-and-hove-albion": mk("#0057b8", W, k("#0057b8", W, "#0057b8", W, "stripes"), {
    ...dark,
    second: "#f0d24a",
  }),
  chelsea: mk("#0a4595", W, k("#0a4595", W, "#0a4595", W)),
  "coventry-city": mk("#5fc3e8", "#10263a", k("#5fc3e8", W, "#5fc3e8", "#5fc3e8"), dark),
  "crystal-palace": mk("#1b458f", W, k("#1b458f", "#c4122e", "#1b458f", "#1b458f", "stripes")),
  everton: mk("#11389c", W, k("#11389c", W, W, "#11389c")),
  fulham: mk(W, K, k(W, K, K, W), all("#b01224", W)),
  "hull-city": mk("#f3a01e", K, k("#f3a01e", K, K, "#f3a01e", "stripes")),
  "ipswich-town": mk("#1d4fa8", W, k("#1d4fa8", W, W, "#1d4fa8")),
  "leeds-united": mk(W, "#1d428a", k(W, "#1d428a", W, W), all("#1d428a", "#f3cf2c")),
  liverpool: mk("#c0101f", W, k("#c0101f", W, "#c0101f", "#c0101f")),
  "manchester-city": mk("#6cb1e1", "#10263a", k("#6cb1e1", W, W, "#6cb1e1"), dark),
  "manchester-united": mk("#d3201c", W, k("#d3201c", K, W, K)),
  "newcastle-united": mk(K, W, k(W, K, K, K, "stripes"), all("#1f7f5c", W)),
  "nottingham-forest": mk("#d50b17", W, k("#d50b17", W, W, "#d50b17")),
  sunderland: mk("#dc1a29", W, k("#dc1a29", W, K, K, "stripes"), dark),
  "tottenham-hotspur": mk(W, NAVY, k(W, NAVY, NAVY, W), all(NAVY, W)),
  "birmingham-city": mk("#0a3aa6", W, k("#0a3aa6", W, W, "#0a3aa6")),
  "blackburn-rovers": mk("#1c56a7", W, k("#1c56a7", W, W, "#1c56a7", "halves"), dark),
  "bolton-wanderers": mk(W, NAVY, k(W, NAVY, NAVY, W), all(NAVY, W)),
  "bristol-city": mk("#d61f26", W, k("#d61f26", W, W, "#d61f26")),
  burnley: mk("#6b1a40", "#a4d6ea", k("#6b1a40", "#94cfe6", W, "#6b1a40", "sleeves")),
  "cardiff-city": mk("#0b62b0", W, k("#0b62b0", W, W, "#0b62b0")),
  "charlton-athletic": mk("#cb0e20", W, k("#cb0e20", W, W, "#cb0e20")),
  "derby-county": mk(W, K, k(W, K, K, W), dark),
  "lincoln-city": mk("#cc0a1f", W, k("#cc0a1f", W, K, "#cc0a1f", "stripes"), dark),
  middlesbrough: mk("#d81722", W, k("#d81722", W, "#d81722", "#d81722", "band")),
  millwall: mk("#12295f", W, k("#12295f", W, W, "#12295f")),
  "norwich-city": mk("#f7e214", "#0b5b34", k("#f7e214", "#0f8a49", "#0f8a49", "#f7e214")),
  portsmouth: mk("#0b2a8c", W, k("#0b2a8c", W, W, "#c4152a")),
  "preston-north-end": mk(W, NAVY, k(W, NAVY, NAVY, NAVY), k("#f3cf2c", NAVY, NAVY, "#f3cf2c")),
  "queens-park-rangers": mk("#1d5ba4", W, k("#1d5ba4", W, W, W, "hoops"), k("#a5122a", K, K, "#a5122a")),
  "sheffield-united": mk("#dd1f30", W, k("#dd1f30", W, K, K, "stripes"), dark),
  southampton: mk(
    "#cf1824",
    W,
    k("#cf1824", W, K, "#cf1824", "stripes"),
    k("#f3cf2c", "#1d428a", "#1d428a", "#f3cf2c"),
  ),
  "stoke-city": mk("#d32a35", W, k("#d32a35", W, W, W, "stripes"), dark),
  "swansea-city": mk(W, K, k(W, K, W, W), dark),
  watford: mk("#f8e71c", K, k("#f8e71c", K, K, K, "halves")),
  "west-bromwich-albion": mk(
    "#14306a",
    W,
    k("#14306a", W, W, "#14306a", "stripes"),
    k("#f3cf2c", "#1f7f5c", "#1f7f5c", "#f3cf2c"),
  ),
  "west-ham-united": mk("#71203a", "#9ad4ee", k("#71203a", "#5fbde2", W, "#71203a", "sleeves")),
  "wolverhampton-wanderers": mk("#f6b21b", K, k("#f6b21b", K, K, "#f6b21b")),
  wrexham: mk("#cf0f22", W, k("#cf0f22", W, W, "#cf0f22")),
};
const FALLBACK: ClubColour = mk("#3b4348", W, dark);
export const colour = (slug: string) => COLOURS[slug] ?? FALLBACK;

const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
export const rgb = (h: string) =>
  [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number];
export const luminance = (h: string) => {
  const [r, g, b] = rgb(h).map(lin) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** Rough perceptual distance, enough to see that two shirts clash. */
export const distance = (a: string, b: string) => {
  const x = rgb(a),
    y = rgb(b);
  return Math.hypot((x[0] - y[0]) * 0.6, (x[1] - y[1]) * 0.9, (x[2] - y[2]) * 0.5);
};
const tones = (q: Kit) =>
  q.pattern === "stripes" || q.pattern === "hoops" || q.pattern === "halves" ? [q.shirt, q.second] : [q.shirt];
export const clash = (a: Kit, b: Kit) =>
  Math.min(...tones(a).flatMap((x) => tones(b).map((y) => distance(x, y)))) < 0.26;
/** The away side changes when the shirts are too close; if that clashes too, it takes white or dark. */
export function kitsFor(home: string, away: string): [Kit, Kit] {
  const h = colour(home).kit,
    a = colour(away);
  return [h, [a.kit, a.change, white, dark].find((q) => !clash(h, q)) ?? dark];
}
/** The club colour as a mark or as text on white. */
export const onWhite = (slug: string) => {
  const c = colour(slug);
  return luminance(c.field) < 0.3 ? c.field : luminance(c.ink) < 0.3 ? c.ink : K;
};

/** Distance between two hex colours, 0 to 441. */
export const rgbGap = (a: string, b: string) => {
  const n = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)),
    x = n(a),
    y = n(b);
  return Math.hypot(x[0]! - y[0]!, x[1]! - y[1]!, x[2]! - y[2]!);
};
/** Keeper shirts, away from both clubs and never one of the interface's three accents. */
const KEEPERS = ["#e2662b", "#d5dadc", "#2b7f78"];
export const keeperKits = (home: string, away: string) => {
  const [h, a] = kitsFor(home, away),
    far = (c: string) => Math.min(rgbGap(c, h.shirt), rgbGap(c, a.shirt));
  return [...KEEPERS].sort((x, y) => far(y) - far(x)).slice(0, 2) as [string, string];
};

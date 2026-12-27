/** Which shirts the two sides wear. Colours come from data/kits.json; where a club is not measured there, the page says so. */
import type { Kit } from "../../../assets/footballer/figures.ts";
import { kitsFor } from "../lib/colours.ts";

type Entry = Kit & { count?: number; /** False when the colours are last season's. */ season: boolean };
export type KitBook = Record<string, { home: Entry; away?: Entry; third?: Entry; source: string }>;
const channels = (x: string) => [1, 3, 5].map((i) => parseInt(x.slice(i, i + 2), 16)),
  gap = (x: string, y: string) => {
    const b = channels(y);
    return Math.hypot(...channels(x).map((v, i) => v - b[i]!));
  };

/** The home side wears its first shirt; the visitors change when the two would look alike, as the referee would ask. */
export function pickKits(book: KitBook, home: string, away: string, name: (slug: string) => string) {
  const plain = kitsFor(home, away).map((k) =>
    k.pattern === "sleeves" ? { ...k, pattern: "plain", sleeve: k.second } : k,
  ) as unknown as [Entry, Entry];
  const H = book[home]?.home ?? plain[0],
    own = book[away],
    notes: string[] = [];
  const far = (k: Entry) =>
    gap(H.shirt, k.shirt) +
    (k.pattern === "stripes" || H.pattern === "stripes" ? Math.min(0, gap(H.second, k.shirt) - 160) * 0.5 : 0);
  const options = own ? [own.home, own.away, own.third].filter((k): k is Entry => !!k) : [plain[1]],
    A = options.find((k) => far(k) > 150) ?? options.toSorted((x, y) => far(y) - far(x))[0]!;
  for (const [slug, k] of [
    [home, H],
    [away, A],
  ] as const) {
    if (!book[slug]) notes.push(`Kit colours not measured for ${name(slug)}: these are the colours of this site.`);
    else if (k.season === false) notes.push(`${name(slug)} are shown in last season's kit colours.`);
  }
  return { kits: [H, A] as [Entry, Entry], kitNotes: notes };
}

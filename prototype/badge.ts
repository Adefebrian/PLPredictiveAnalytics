/**
 * CRESTS=0: a plain badge of our own in place of every club crest, for the day a club objects. It shows the colours and the
 * pattern of the home shirt, and the club's three letters. It is drawn when it is asked for, so nothing has to be built.
 */
export type Colours = { shirt: string; second?: string; pattern?: string };
/** True while the site shows badges instead of crests. */
export const PLAIN = process.env.CRESTS === "0";
/** Another name than the crest's, so no cache shows the one for the other. */
export const badgeFile = (slug: string) => `plain-${slug}.svg`;
const hex = (v: string | undefined, or: string) => (/^#[0-9a-f]{6}$/i.test(v ?? "") ? v! : or);
export function badge(code: string, kit: Colours | undefined): string {
  const a = hex(kit?.shirt, "#8a949c"),
    b = hex(kit?.second, a),
    p = kit?.pattern ?? "plain",
    W = 240,
    top = 132;
  const over =
    p === "halves" || p === "half"
      ? `<path fill="${b}" d="M128 8h120v${top}H128z"/>`
      : /hoop|band/.test(p)
        ? [1, 3].map((i) => `<path fill="${b}" d="M8 ${8 + (i * top) / 5}h${W}v${top / 5}H8z"/>`).join("")
        : /stripe/.test(p)
          ? [1, 3, 5]
              .map(
                (i) =>
                  `<path fill="${b}" d="M${(8 + (i * W) / 7).toFixed(1)} 8h${(W / 7).toFixed(1)}v${top}h-${(W / 7).toFixed(1)}z"/>`,
              )
              .join("")
          : p === "sash"
            ? `<path fill="${b}" d="M8 8h56l184 ${top}h-56z"/>`
            : b === a
              ? ""
              : `<path fill="${b}" d="M8 ${top - 10}h${W}v18H8z"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256"><clipPath id="c"><path d="M8 8h240v192l-48 48H8z"/></clipPath><g clip-path="url(#c)"><path fill="${a}" d="M8 8h240v240H8z"/>${over}<path fill="#f4f6f7" d="M8 140h240v108H8z"/></g><path fill="none" stroke="#f4f6f7" stroke-width="8" d="M8 8h240v192l-48 48H8z"/><text x="112" y="222" text-anchor="middle" textLength="164" lengthAdjust="spacingAndGlyphs" font-family="'Chakra Petch','Helvetica Neue',Arial,sans-serif" font-weight="700" font-size="78" fill="#0a0b0d">${code
    .replace(/[^A-Z0-9]/gi, "")
    .slice(0, 3)
    .toUpperCase()}</text></svg>`;
}

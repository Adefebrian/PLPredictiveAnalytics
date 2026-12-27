/** Joining the same person across sources that spell names differently. */
export const plain = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ø/gi, "o")
    .replace(/ß/g, "ss")
    .replace(/[đð]/gi, "d")
    .replace(/ł/gi, "l")
    .replace(/ı/g, "i")
    .replace(/æ/gi, "ae")
    .replace(/þ/gi, "th")
    .toLowerCase()
    .replace(/[^a-z ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * The one entry in a club's list that is this player, or undefined.
 * Looser rules are tried only when the stricter ones find nobody, and any rule
 * that fits two people is treated as no answer. A shared surname alone is never
 * enough: brothers play for the same club.
 */
export function same<T>(name: string, list: T[], nameOf: (x: T) => string): T | undefined {
  const want = plain(name);
  const words = want.split(" ");
  const rules: ((other: string[]) => boolean)[] = [
    (o) => o.join(" ") === want,
    (o) => o.toSorted().join(" ") === words.toSorted().join(" "),
    (o) =>
      Math.min(o.length, words.length) > 1 && (words.every((w) => o.includes(w)) || o.every((w) => words.includes(w))),
    (o) => o.at(-1) === words.at(-1) && o[0]![0] === words[0]![0],
    (o) => (o.length === 1 && words.includes(o[0]!)) || (words.length === 1 && o.includes(words[0]!)),
  ];
  for (const rule of rules) {
    const hits = list.filter((x) => rule(plain(nameOf(x)).split(" ")));
    if (hits.length) return hits.length === 1 ? hits[0] : undefined;
  }
  return undefined;
}

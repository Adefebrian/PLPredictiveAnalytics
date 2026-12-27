// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
/** The small file a person fills in when the elevens are out: reading it, and finding the men it names. */

export type Man = { player: string; position?: string; starts?: number };
export type Side = { eleven: string[]; bench: string[] | null; formation: string | null };
export type TeamSheet = { fixture_id: string; home: Side; away: Side };

const words = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/ø/g, "o")
    .replace(/ł/g, "l")
    .replace(/đ/g, "d")
    .replace(/ß/g, "ss")
    .replace(/æ/g, "ae")
    .replace(/ı/g, "i")
    .replace(/['’.]/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);

/** The one man of a list a typed name means. Shirt numbers and "(c)" are ignored; "J. Pickford" and "Pickford" will do. */
export function find(typed: string, men: Man[]): string {
  const t = words(typed.replace(/\([^)]*\)/g, " ").replace(/\b\d{1,2}\b/g, " "));
  if (!t.length) throw new Error(`"${typed}" holds no name`);
  const fits = (n: string[], loose: boolean) =>
    t.every((w) => n.some((x) => x === w || (loose && w.length === 1 && x.startsWith(w))));
  for (const rule of [
    (n: string[]) => n.join(" ") === t.join(" "),
    (n: string[]) => fits(n, false),
    (n: string[]) => fits(n, true),
    (n: string[]) => n.length > 1 && n.every((x) => t.includes(x)),
  ]) {
    const got = men.filter((m) => rule(words(m.player)));
    if (got.length === 1) return got[0]!.player;
    if (got.length > 1)
      throw new Error(`"${typed}" can be ${got.map((m) => m.player).join(" or ")}; write more of the name`);
  }
  const near = men
    .filter((m) => words(m.player).some((x) => t.some((w) => w.length > 3 && x.slice(0, 4) === w.slice(0, 4))))
    .map((m) => m.player);
  throw new Error(
    `"${typed}" is not on this club's list${near.length ? `; near it: ${near.join(", ")}` : ""}. A man who is new to the club comes with the next run of scripts/live/run.ts`,
  );
}

/** Reads the file: "match 2645358", then "home:", "home bench:", "home formation:" and the same for "away". Names stand between commas or on lines of their own. */
export function parse(
  text: string,
  menOf: (id: string) => { home: Man[]; away: Man[] },
  formations: string[],
): TeamSheet {
  const parts = new Map<string, string[]>();
  let id = "",
    at = "";
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    if (!line) continue;
    const m = /^match\s*:?\s*(\d+)$/i.exec(line),
      h = /^(home|away)(?:\s+(bench|formation))?\s*:\s*(.*)$/i.exec(line);
    if (m) {
      id = m[1]!;
      continue;
    }
    if (h) {
      at = `${h[1]!.toLowerCase()} ${(h[2] ?? "eleven").toLowerCase()}`;
      if (parts.has(at)) throw new Error(`"${at}" stands twice in the file`);
      parts.set(at, []);
    } else if (!at) throw new Error(`"${line}" stands before any "home:" or "away:"`);
    parts.get(at)!.push(
      ...(h ? h[3]! : line)
        .split(/[,;]/)
        .map((x) => x.trim())
        .filter(Boolean),
    );
  }
  if (!id) throw new Error('the file needs a line such as "match 2645358"');
  const men = menOf(id);
  const side = (s: "home" | "away"): Side => {
    const list = men[s],
      eleven = (parts.get(`${s} eleven`) ?? []).map((n) => find(n, list));
    if (eleven.length !== 11) throw new Error(`${s}: ${eleven.length} men are named, not eleven`);
    const bench = (parts.get(`${s} bench`) ?? []).map((n) => find(n, list)),
      all = [...eleven, ...bench];
    const twice = all.filter((n, i) => all.indexOf(n) !== i);
    if (twice.length) throw new Error(`${s}: ${twice.join(", ")} stands twice`);
    const keepers = eleven.filter((n) => list.find((m) => m.player === n)!.position === "Goalkeeper");
    if (keepers.length !== 1) throw new Error(`${s}: ${keepers.length} goalkeepers among the eleven`);
    const formation = parts.get(`${s} formation`)?.[0]?.replace(/\s/g, "") || null;
    if (formation && !formations.includes(formation))
      throw new Error(`${s}: no formation ${formation}; known are ${formations.join(", ")}`);
    return { eleven, bench: bench.length ? bench : null, formation };
  };
  return { fixture_id: id, home: side("home"), away: side("away") };
}

/** An empty file for one match, with every man either club can name. */
export function template(
  f: { id: string; home: string; away: string; kickoff_utc: string },
  men: { home: Man[]; away: Man[] },
): string {
  const list = (v: Man[]) =>
    ["Goalkeeper", "Defender", "Midfielder", "Forward"]
      .map(
        (p) =>
          `#   ${p}: ${v
            .filter((m) => (m.position ?? "Midfielder") === p)
            .sort((a, b) => (b.starts ?? 0) - (a.starts ?? 0))
            .map((m) => m.player)
            .join(", ")}`,
      )
      .join("\n");
  const side = (s: "home" | "away") =>
    `# ${f[s]} can name:\n${list(men[s])}\n${s}:\n# the bench and the formation may stay empty\n${s} bench:\n${s} formation:\n`;
  return `# ${f.home} v ${f.away}, kick-off ${f.kickoff_utc}\n# Eleven names after "home:" and after "away:", between commas or on lines of their own. A last name is enough when only one man has it.\nmatch ${f.id}\n\n${side("home")}\n${side("away")}`;
}

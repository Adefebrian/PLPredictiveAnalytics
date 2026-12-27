/** SkillCorner open data (MIT): the labelled events of six A-League matches, and the frames of the tracking that are asked for. */
import { Glob } from "bun";
import { join } from "node:path";
export const DIR = join(import.meta.dir, "../../../data/raw/tracking/skillcorner");
export type Player = { id: number; x: number; y: number };
export type Match = {
  id: string;
  rows: Record<string, string>[];
  team: Map<number, number>;
  keeper: Set<number>;
  frames(want: ReadonlySet<number>): Promise<Map<number, Player[]>>;
};
const table = (text: string): Record<string, string>[] => {
  const out: string[][] = [];
  let cell = "",
    row: string[] = [],
    quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += c;
          i++;
        } else quoted = false;
      } else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n") {
      row.push(cell.replace(/\r$/, ""));
      out.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell || row.length) {
    row.push(cell);
    out.push(row);
  }
  const [head, ...rest] = out;
  return rest.filter((r) => r.length === head!.length).map((r) => Object.fromEntries(head!.map((h, i) => [h, r[i]!])));
};
export async function matches(): Promise<Match[]> {
  return Promise.all(
    [...new Glob("*_dynamic_events.csv").scanSync(DIR)].sort().map(async (f) => {
      const id = f.split("_")[0]!,
        info = (await Bun.file(join(DIR, `${id}_match.json`)).json()) as any;
      return {
        id,
        rows: table(await Bun.file(join(DIR, f)).text()),
        team: new Map(info.players.map((p: any) => [p.id, p.team_id])),
        keeper: new Set(
          info.players
            .filter((p: any) => p.player_role?.acronym === "GK" || p.player_role?.name === "Goalkeeper")
            .map((p: any) => p.id),
        ),
        async frames(want) {
          const text = await Bun.file(join(DIR, `${id}_tracking_extrapolated.jsonl`)).text(),
            out = new Map<number, Player[]>();
          let at = 0;
          while (at < text.length) {
            let end = text.indexOf("\n", at);
            if (end < 0) end = text.length;
            const n = Number(text.slice(at + 10, text.indexOf(",", at)));
            if (want.has(n))
              out.set(
                n,
                JSON.parse(text.slice(at, end)).player_data.map((p: any) => ({ id: p.player_id, x: p.x, y: p.y })),
              );
            at = end + 1;
          }
          return out;
        },
      } as Match;
    }),
  );
}
/** Newton's method for a logistic fit with a light ridge. */
export function logit(X: Float64Array[], y: Uint8Array, ridge = 1, rounds = 12): number[] {
  const K = X[0]!.length;
  let w = new Float64Array(K);
  for (let it = 0; it < rounds; it++) {
    const g = new Float64Array(K),
      H = Array.from({ length: K }, () => new Float64Array(K));
    for (let i = 0; i < K; i++) {
      g[i] = -ridge * w[i]! * (i ? 1 : 0.01);
      H[i]![i] = ridge * (i ? 1 : 0.01);
    }
    for (let n = 0; n < X.length; n++) {
      const x = X[n]!;
      let u = 0;
      for (let i = 0; i < K; i++) u += w[i]! * x[i]!;
      const p = 1 / (1 + Math.exp(-u)),
        e = y[n]! - p,
        v = p * (1 - p);
      for (let i = 0; i < K; i++) {
        const a = x[i]!;
        if (!a) continue;
        g[i]! += e * a;
        const h = H[i]!,
          q = v * a;
        for (let j = 0; j <= i; j++) h[j]! += q * x[j]!;
      }
    }
    for (let i = 0; i < K; i++) for (let j = i + 1; j < K; j++) H[i]![j] = H[j]![i]!;
    const d = solve(H, g);
    let big = 0;
    for (let i = 0; i < K; i++) {
      w[i]! += d[i]!;
      big = Math.max(big, Math.abs(d[i]!));
    }
    if (big < 1e-6) break;
  }
  return [...w];
}
function solve(A: Float64Array[], b: Float64Array): Float64Array {
  const n = b.length,
    M = A.map((r) => Float64Array.from(r)),
    v = Float64Array.from(b);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r]![c]!) > Math.abs(M[p]![c]!)) p = r;
    [M[c], M[p]] = [M[p]!, M[c]!];
    [v[c], v[p]] = [v[p]!, v[c]!];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r]![c]! / M[c]![c]!;
      if (f) {
        for (let j = c; j < n; j++) M[r]![j]! -= f * M[c]![j]!;
        v[r]! -= f * v[c]!;
      }
    }
  }
  return v.map((x, i) => x / M[i]![i]!);
}

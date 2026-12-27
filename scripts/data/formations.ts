/**
 * How formations change during a match, learned from every line-up and tactical
 * shift of the Premier League season 2015/16 (StatsBomb open events, 380 matches).
 *
 *   bun scripts/data/formations.ts      writes data/formations.json
 *
 * Two questions, each answered for a side that leads, is level or trails, with
 * eleven men or fewer: how likely is a change of shape in the next five minutes,
 * and what does it change to? Small samples lean on the larger group they belong
 * to, so no change is ever ruled out. The same script tests it: learned on one
 * half of the matches, scored on the other, against "the shape never changes" and
 * against one rate for every situation.
 */
import { join, resolve } from "node:path";
import { gunzipSync } from "node:zlib";
const ROOT = resolve(import.meta.dir, "../.."),
  RAW = join(ROOT, "data/raw/statsbomb"),
  BANDS = 19;
const name = (n: number) => String(n).split("").join("-"),
  STATES = ["trails", "level", "leads"] as const,
  clean = (n: number) =>
    name(n)
      .replace(/^4-1-2-1-2$/, "4-4-2")
      .replace(/^4-2-2-2$/, "4-4-2");
type Step = { half: number; minute: number; state: number; short: boolean; from: string; to: string | null };
const steps: Step[] = [],
  starts: Record<string, number> = {},
  matches = (await Bun.file(join(RAW, "matches-27.json")).json()) as any[];
let shifts = 0;
for (const [no, m] of matches.entries()) {
  const ev = JSON.parse(
      gunzipSync(await Bun.file(join(RAW, `events/${m.match_id}.json.gz`)).bytes()).toString(),
    ) as any[],
    teams = [...new Set(ev.filter((e) => e.type.name === "Starting XI").map((e) => e.team.name))];
  for (const t of teams) {
    let shape = clean(ev.find((e) => e.type.name === "Starting XI" && e.team.name === t).tactics.formation);
    starts[shape] = (starts[shape] ?? 0) + 1;
    let gd = 0,
      men = 0;
    const list = ev.filter(
      (e) =>
        e.type.name === "Shot" ||
        e.type.name === "Own Goal Against" ||
        e.type.name === "Tactical Shift" ||
        e.type.name === "Foul Committed" ||
        e.type.name === "Bad Behaviour",
    );
    let i = 0;
    for (let b = 0; b < BANDS; b++) {
      const until = b === BANDS - 1 ? 1e9 : (b + 1) * 5,
        from = shape,
        state = gd < 0 ? 0 : gd > 0 ? 2 : 1,
        short = men > 0;
      let to: string | null = null;
      for (; i < list.length && list[i].minute < until; i++) {
        const e = list[i],
          mine = e.team.name === t,
          card = e.foul_committed?.card?.name ?? e.bad_behaviour?.card?.name;
        if (e.type.name === "Shot" && e.shot.outcome.name === "Goal") gd += mine ? 1 : -1;
        if (e.type.name === "Own Goal Against") gd += mine ? -1 : 1;
        if (mine && (card === "Red Card" || card === "Second Yellow")) men++;
        if (mine && e.type.name === "Tactical Shift") {
          const next = clean(e.tactics.formation);
          if (next !== shape) {
            to = next;
            shifts++;
          }
          shape = next;
        }
      }
      if (b < 18) steps.push({ half: no % 2, minute: b * 5, state, short, from, to: to === from ? null : to });
    }
  }
}
const learn = (S: Step[]) => {
  const rate = (f: (s: Step) => boolean, prior: number, weight: number) => {
    let n = 0,
      k = 0;
    for (const s of S)
      if (f(s)) {
        n++;
        if (s.to) k++;
      }
    return { p: (k + prior * weight) / (n + weight), n };
  };
  const all = rate(() => true, 0.05, 1).p,
    near = (b: number) => (s: Step) => Math.abs(s.minute - b * 5) <= 5;
  const hazard = STATES.map((_, st) =>
    [false, true].map((short) =>
      Array.from({ length: 18 }, (_, b) => {
        const time = rate(near(b), all, 40).p,
          own = rate((s) => near(b)(s) && s.state === st && !s.short, time, 60).p;
        return +(
          short ? rate((s) => s.short && s.state === st, Math.max(own, rate((s) => s.short, own, 20).p), 30).p : own
        ).toFixed(5);
      }),
    ),
  );
  const shapes = [...new Set(S.flatMap((s) => [s.from, ...(s.to ? [s.to] : [])]))].sort(),
    moves = S.filter((s) => s.to),
    mix = (f: (s: Step) => boolean, prior: Record<string, number>, weight: number) => {
      const n: Record<string, number> = {};
      let t = 0;
      for (const s of moves)
        if (f(s)) {
          n[s.to!] = (n[s.to!] ?? 0) + 1;
          t++;
        }
      return Object.fromEntries(shapes.map((x) => [x, ((n[x] ?? 0) + prior[x]! * weight) / (t + weight)]));
    };
  const flat = Object.fromEntries(shapes.map((x) => [x, 1 / shapes.length])),
    any = [false, true].map((short) =>
      STATES.map((_, st) =>
        mix(
          (s) => s.short === short && s.state === st,
          mix(
            (s) => s.short === short,
            mix(() => true, flat, 5),
            10,
          ),
          12,
        ),
      ),
    );
  const next = Object.fromEntries(
    shapes.map((from) => [
      from,
      [false, true].map((short) =>
        STATES.map((_, st) => {
          const m = mix(
              (s) => s.from === from && s.short === short && s.state === st,
              mix((s) => s.from === from && s.short === short, any[+short]![st]!, 10),
              8,
            ),
            t = 1 - (m[from] ?? 0);
          return Object.fromEntries(
            Object.entries(m)
              .filter(([k]) => k !== from)
              .map(([k, v]) => [k, +(v / t).toFixed(5)])
              .sort((a, b) => (b[1] as number) - (a[1] as number)),
          );
        }),
      ),
    ]),
  );
  return { hazard, next, all };
};
const loss = (S: Step[], M: ReturnType<typeof learn>, how: "model" | "one rate" | "never") =>
  S.map((s) => {
    const b = s.minute / 5,
      h = how === "model" ? M.hazard[s.state]![+s.short]![b]! : how === "one rate" ? M.all : 0.002;
    return -Math.log(s.to ? h : 1 - h);
  });
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length,
  test = { model: [] as number[], "one rate": [] as number[], never: [] as number[] };
for (const h of [0, 1]) {
  const M = learn(steps.filter((s) => s.half !== h)),
    T = steps.filter((s) => s.half === h);
  for (const k of ["model", "one rate", "never"] as const) test[k].push(...loss(T, M, k));
}
const gap = test.model.map((v, i) => v - test["one rate"][i]!),
  m = mean(gap),
  se = Math.sqrt(mean(gap.map((v) => (v - m) ** 2)) / gap.length),
  M = learn(steps);
await Bun.write(
  join(ROOT, "data/formations.json"),
  JSON.stringify({
    basis: `Every line-up and change of shape in the 380 Premier League matches of 2015/16 (StatsBomb open data): ${shifts} changes.`,
    step_minutes: 5,
    states: STATES,
    hazard: M.hazard,
    next: M.next,
    test: {
      model: +mean(test.model).toFixed(5),
      one_rate: +mean(test["one rate"]).toFixed(5),
      never: +mean(test.never).toFixed(5),
      gain: +m.toFixed(5),
      low: +(m - 1.96 * se).toFixed(5),
      high: +(m + 1.96 * se).toFixed(5),
    },
  }),
);
console.log(
  "team-matches",
  Object.values(starts).reduce((a, b) => a + b, 0),
  "changes",
  shifts,
  "| starts",
  Object.entries(starts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map((x) => x.join(" "))
    .join(", "),
);
console.log(
  "loss: model",
  mean(test.model).toFixed(5),
  "one rate",
  mean(test["one rate"]).toFixed(5),
  "never",
  mean(test.never).toFixed(5),
  "| gain",
  m.toFixed(5),
  `[${(m - 1.96 * se).toFixed(5)}, ${(m + 1.96 * se).toFixed(5)}]`,
);
const sum = (st: number, sh: number) => (1 - M.hazard[st]![sh]!.slice(9).reduce((a, h) => a * (1 - h), 1)).toFixed(2);
console.log(
  "changes shape in the second half: trails",
  sum(0, 0),
  "level",
  sum(1, 0),
  "leads",
  sum(2, 0),
  "| a man short",
  sum(0, 1),
  sum(1, 1),
  sum(2, 1),
);
for (const [f, st, sh] of [
  ["4-2-3-1", 0, 0],
  ["4-2-3-1", 2, 0],
  ["4-2-3-1", 1, 1],
  ["4-3-3", 2, 0],
  ["4-4-2", 0, 0],
] as const)
  console.log(
    f,
    STATES[st],
    sh ? "ten men" : "",
    Object.entries(M.next[f]![sh]![st]!)
      .slice(0, 5)
      .map(([k, v]) => `${k} ${((v as number) * 100).toFixed(0)}%`)
      .join(", "),
  );

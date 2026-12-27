// stages a real fixture of the export, as the page does
import { stageMatch } from "../../docs/design/night/match.ts";
import { ready, subsOf, takeonsOf, worksOf } from "../../docs/design/night/ready.ts";
import { aimed } from "../../docs/design/night/aim.ts";
import { fillKinds } from "../../docs/design/night/kinds.ts";
const PLACE_OF = new Map<string, any>();
const VERSION = (await import("node:fs"))
  .realpathSync(new URL("../../data/forecast/published", import.meta.url).pathname)
  .split("/")
  .pop(); // which forecast the kept matches come from
const R = Bun.fileURLToPath(new URL("../../", import.meta.url)),
  j = async (p: string) => (await Bun.file(R + p).json()) as any;
const [kinds, PLACED, phys, maps] = await Promise.all([
  j("data/chance-kinds.json"),
  j("data/placement.json"),
  j("data/physique.json"),
  j("data/player-maps.json"),
]);
for (const q of Array.isArray(maps.players)
  ? maps.players
  : Object.entries(maps.players).map(([player, v]: any) => ({ player, ...v })))
  PLACE_OF.set(q.player, q.place);
const traits = (await j("data/traits.json")).men,
  TAKES = await j("data/takeons.json"),
  GIFTS = (await j("data/styles.json")).men;
const need = async (id: string) => {
  const c = Bun.file(import.meta.dir + `/fx-${VERSION}-${id}.json`);
  if (await c.exists()) return c.json() as any;
  const [fx, rp, tls] = await Promise.all([
    j("data/forecast/published/fixtures.json"),
    j("data/forecast/published/reports.json"),
    j("data/forecast/published/timelines.json"),
  ]);
  const o = {
    f: fx.find((x: any) => x.id === id),
    r: rp.find((x: any) => x.fixture_id === id),
    tl: tls.find((x: any) => x.fixture_id === id),
  };
  await Bun.write(import.meta.dir + `/fx-${VERSION}-${id}.json`, JSON.stringify(o));
  return o;
};
/* Planning a match takes half a minute, walking a planned one a second: the plan is kept for as long as neither the engine nor the data it reads has changed. FRESH=1 plans anew. */
const { readdirSync, readFileSync, mkdirSync } = await import("node:fs"),
  KEEP = (process.env.TMPDIR ?? "/tmp") + "/staged";
const MARK = (() => {
  const h = new Bun.CryptoHasher("sha256");
  for (const f of readdirSync(R + "docs/design/night")
    .filter(
      (x: string) =>
        /\.ts$/.test(x) &&
        !/^(frame|build|analysis|scene|flat|heat|text|live|bodycam|orders|manner|players|crew)\.ts$/.test(x),
    )
    .sort())
    h.update(readFileSync(R + "docs/design/night/" + f));
  h.update(readFileSync(R + "assets/footballer/keeper.ts"));
  /* match.ts plans saves with it */ for (const f of [
    "runs",
    "choices",
    "traits",
    "takeons",
    "styles",
    "chance-kinds",
    "placement",
    "physique",
    "player-maps",
  ])
    h.update(readFileSync(R + `data/${f}.json`));
  return h.digest("hex").slice(0, 16);
})();
mkdirSync(KEEP, { recursive: true });
export const stage = async (id: string) => {
  const { tl, f, r } = await need(id),
    ev = aimed(fillKinds(tl.events, kinds, Number(id)).events, PLACED, Number(id)) as any[],
    P = [...r.home.players, ...r.away.players],
    body = new Map(phys.filter((p: any) => p.club === f.home || p.club === f.away).map((p: any) => [p.player, p])),
    about = (m: string) => {
      const p = P.find((x: any) => x.player === m),
        b = body.get(m) as any;
      return { height: b?.height_cm, foot: b?.foot, score: p?.score, assist: p?.assist, place: PLACE_OF.get(m) };
    };
  const { eleven, forms } = ready({
      events: ev,
      lineups: tl.lineups,
      formations: f.forecast.formations,
      about,
      seed: Number(id),
    } as any),
    subs = subsOf(tl.lineups, ev, tl.subs);
  const kept = Bun.file(`${KEEP}/${MARK}-${VERSION}-${id}.json`),
    known = !process.env.FRESH && (await kept.exists()) ? await kept.json() : undefined,
    M = stageMatch(
      ev,
      eleven as any,
      new Map(P.map((p: any) => [p.player, p.position])),
      known,
      forms,
      subs,
      worksOf(tl.lineups),
      traits,
      takeonsOf(TAKES, id),
      GIFTS,
    );
  if (!known) await Bun.write(kept, JSON.stringify(M.patience));
  return { M, f, r, tl, forms, eleven };
};

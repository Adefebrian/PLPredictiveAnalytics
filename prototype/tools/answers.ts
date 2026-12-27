/**
 * Every answer of one forecast, asked of app.ts in this process and handed on under the name its file has
 * (src/lib/where.ts). The published site (export.ts) and the live forecast that is sent up after a match (live-pack.ts)
 * both come from here, so the two cannot drift apart. STAGING_WORKER has to be set before this is loaded.
 */
import type { live } from "../forecast.ts";
import { app } from "../app.ts";
import type { base } from "../forecast.ts";
import { DRAWINGS, plain } from "../src/lib/where.ts";

export type Put = (name: string, body: Uint8Array) => Promise<unknown>;
export type Listed = { id: string; p: unknown; kickoff_utc: string };
export const ask = async (path: string, want = 200) => {
  const r = await app.fetch(new Request(`http://site${path}`));
  if (r.status !== want) throw new Error(`${path} answered ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
};
const text = (b: Uint8Array) => new TextDecoder().decode(b),
  read = async <T>(path: string) => JSON.parse(text(await ask(path))) as T;

/** The analysis of a match takes a third of a second to work out, a thousand times over: several at once. */
function crew(size: number) {
  const hands = Array.from(
    { length: size },
    () =>
      new Worker(new URL("export-hand.ts", import.meta.url).href, {
        env: { ...process.env } as Record<string, string>,
      }),
  );
  return async (paths: string[], use: (body: Uint8Array, i: number) => Promise<unknown>) => {
    let at = 0;
    await Promise.all(
      hands.map(async (w) => {
        while (at < paths.length) {
          const i = at++,
            got = await new Promise<{ status: number; body: ArrayBuffer }>((ok, no) => {
              w.onmessage = (e) => ok(e.data);
              w.onerror = (e) => no(new Error(`${paths[i]}: ${e.message}`));
              w.postMessage(paths[i]);
            });
          if (got.status !== 200) throw new Error(`${paths[i]} answered ${got.status}`);
          await use(new Uint8Array(got.body), i);
        }
      }),
    );
    hands.forEach((w) => w.terminate());
  };
}

/** Returns the matches still to play, and one sentence about how many of them have their movements stored. */
export async function answers(
  of: NonNullable<Awaited<ReturnType<typeof live>>> | Awaited<ReturnType<typeof base>>,
  isLive: boolean,
  put: Put,
  hands = 4,
): Promise<{ open: Listed[]; told: string }> {
  const start = Date.now(),
    q = isLive ? "forecast=live" : "",
    asked = (url: string) => (q && !url.startsWith("/api/live") ? `${url}${url.includes("?") ? "&" : "?"}${q}` : url);
  const answer = async (url: string, body?: Uint8Array) => {
    const b = body ?? (await ask(asked(url)));
    await put(plain(url, isLive), b);
    return b;
  };
  for (const u of ["season", "fixtures", "fixtures?all", "awards", "credits", "photos"]) await answer(`/api/${u}`);
  for (const c of await of.F.clubs()) await answer(`/api/club/${c.slug}`);
  const list = (await read<Listed[]>(asked("/api/fixtures"))).filter((f) => f.p),
    walks = (await of.season(0))?.of ?? 0,
    ready = await of.ready(),
    staged = new Map<string, number>();
  let watched = 0,
    alone = 0;
  const had = async (url: string, kind: string) => {
    const b = await ask(asked(`${url}${url.includes("?") ? "&" : "?"}alone&stored`));
    if (!/"patience":null/.test(text(b))) staged.set(kind, (staged.get(kind) ?? 0) + 1);
    await answer(url, b);
  };
  for (let n = 0; n < walks; n++) {
    const W = JSON.parse(text(await answer(`/api/walk/${n}`))) as { matches: unknown[] },
      best: unknown[] = [];
    for (let a = 0; a < W.matches.length; a += 60)
      best.push(...(await read<unknown[]>(asked(`/api/best/${n}/${a}/${a + 60}`))));
    await answer(`/api/best/${n}`, new TextEncoder().encode(JSON.stringify(best)));
  }
  await crew(hands)(
    list.map((f) => asked(`/api/night/${f.id}`)),
    (b, i) => {
      // the hands must know the same matches as this process, or the page would not offer them
      const id = list[i]!.id,
        want = `{"ready":${JSON.stringify((ready.get(id) ?? []).map((r) => r.sample))}`;
      if (!text(b.subarray(0, 60)).startsWith(want))
        throw new Error(`match ${id} does not say what can be watched: ${text(b.subarray(0, 60))}`);
      return answer(`/api/night/${id}`, b);
    },
  );
  console.log(`${isLive ? "live" : "base"}: ${list.length} analyses, ${Math.round((Date.now() - start) / 1000)} s`);
  for (const f of list) {
    const can = ready.get(f.id) ?? [];
    if (can.length) watched++;
    for (const k of can.length ? can.map((r) => r.sample) : [0]) await had(`/api/night/${f.id}/${k}`, `drawing ${k}`);
    // a match of an example season is one of these drawings; only one that is not gets a file of its own
    for (let n = 0; n < walks; n++)
      if ((await of.season(n))!.matches.find((m) => m.id === f.id)?.d == null) {
        alone++;
        await had(`/api/night/${f.id}/0?season=${n}`, "seasons");
      }
  }
  if (isLive) {
    await answer("/api/live");
    await answer("/api/live/record");
  }
  return {
    open: list,
    told: `${isLive ? "Live" : "Base"}: ${list.length} matches to play, ${watched} of them ready to watch (${Array.from({ length: DRAWINGS }, (_, k) => `${staged.get(`drawing ${k}`) ?? 0} in drawing ${k}`).join(", ")}). ${walks} example ${walks === 1 ? "season" : "seasons"}, ${alone ? `${alone} matches in them have to be worked out in the reader's browser, ${staged.get("seasons") ?? 0} do not` : "every match in them ready to watch"}.`,
  };
}

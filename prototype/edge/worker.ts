/**
 * The moving part of the published site. Pages, figures and the base forecast are plain files that Cloudflare hands out by
 * itself; only /live/* comes here. The live forecast lies in R2 as one pack (live.ts), and this reads single answers out of it.
 *
 *   GET /live/now.json             which pack is shown, looked at again every half minute
 *   GET /live/<stamp>/<answer>     never changes under its name, so a browser keeps it
 *
 * It only reads, holds no key, and can reach nothing but the store of the live forecast.
 */
import { Hono, type Context } from "hono";
import { HEADERS } from "../../rights/rights.ts";
import { STAMP, type Places } from "./live.ts";

type Stored = { body: ReadableStream; size: number; json<T>(): Promise<T>; text(): Promise<string> };
type Store = { get(key: string, o?: { range?: { offset: number; length: number } }): Promise<Stored | null> };
type Env = { Bindings: { LIVE: Store } };

const JSON_TYPE = "application/json; charset=utf-8",
  SAFE = {
    ...HEADERS,
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "cross-origin-resource-policy": "same-origin",
    "content-security-policy": "default-src 'none'",
    "strict-transport-security": "max-age=31536000",
  };
const none = (c: Context<Env>, why: string, status: 404 | 405 | 503 = 404) =>
  c.json({ error: why }, status, { ...SAFE, "cache-control": "no-store" });

/** The lists of the last packs asked for. They never change under their name. */
const lists = new Map<string, Promise<Places | null>>();
function placesOf(store: Store, stamp: string) {
  let l = lists.get(stamp);
  if (!l) {
    l = store.get(`live/${stamp}.json`).then((o) => (o ? o.json<Places>() : null));
    lists.set(stamp, l);
    l.then(
      (v) => {
        if (!v) lists.delete(stamp);
      },
      () => lists.delete(stamp),
    );
    while (lists.size > 3) lists.delete(lists.keys().next().value!);
  }
  return l;
}

const app = new Hono<Env>();
app.use("*", async (c, next) =>
  c.req.method === "GET" || c.req.method === "HEAD" ? next() : none(c, "only reading is possible here", 405),
);
app.get("/live/now.json", async (c) => {
  const o = await c.env.LIVE.get("live/now.json");
  if (!o) return none(c, "there is no live forecast now");
  return c.body(await o.text(), 200, { ...SAFE, "content-type": JSON_TYPE, "cache-control": "public, max-age=30" });
});
app.get("/live/:stamp/*", async (c) => {
  const stamp = c.req.param("stamp"),
    name = new URL(c.req.url).pathname.slice(`/live/${stamp}/`.length);
  if (!STAMP.test(stamp)) return none(c, "no such forecast");
  const places = await placesOf(c.env.LIVE, stamp),
    at = places && Object.hasOwn(places, name) ? places[name] : null;
  if (!at) return none(c, places ? "no such answer" : "no such forecast");
  const o = await c.env.LIVE.get(`live/${stamp}.pack`, { range: { offset: at[0], length: at[1] } });
  if (!o) return none(c, "no such forecast");
  // the piece is a whole gzip file, handed on as it lies there
  return new Response(o.body, {
    headers: {
      ...SAFE,
      "content-type": JSON_TYPE,
      "content-encoding": "gzip",
      "cache-control": "public, max-age=31536000, immutable",
    },
    encodeBody: "manual",
  } as ResponseInit);
});
app.notFound((c) => none(c, "no such answer"));
app.onError((e, c) => {
  console.error(e);
  return none(c, "the live forecast cannot be read just now", 503);
});
export default app;

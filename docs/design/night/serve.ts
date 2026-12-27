/** Shows the latest build of the match page on this computer: bun docs/design/night/serve.ts, then http://localhost:3418 */
import { join } from "node:path";
import { HEADERS, isReader, refuse, rightsFile } from "../../../rights/rights.ts";
const page = join(import.meta.dir, "index.html"),
  port = Number(process.env.PORT ?? 3418);
Bun.serve({
  port,
  hostname: "127.0.0.1",
  async fetch(req) {
    const path = new URL(req.url).pathname,
      rights = rightsFile(path);
    if (rights) return rights;
    if (isReader(req.headers.get("user-agent"))) return refuse();
    if (path !== "/") return new Response("Not found", { status: 404, headers: HEADERS });
    return new Response(Bun.file(page), {
      headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache", ...HEADERS },
    });
  },
});
console.log(`match page on http://localhost:${port}`);

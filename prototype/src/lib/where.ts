/**
 * Where an answer is. With a server it is the question itself, /api/night/2645349/0?season=3. The published site has no
 * server: there every answer lies in a file, and this is the one place that says which. tools/export.ts writes the files
 * under these very names, so a page and the file it asks for cannot drift apart.
 *
 * A published page says where its files are: <meta name="files" content="/d/<mark>"> for the forecast and
 * <meta name="assets" content="/a/<mark>"> for figures, grass and ball. Each mark is made from everything in the folder, so
 * a file never changes under its name and can be kept for ever, and one page never mixes two publications.
 */
const said = (name: string) =>
  typeof document === "undefined"
    ? ""
    : (document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)?.content ?? "");
/** The folder of this page's answers; empty with a server. */
export const FILES = said("files");
const ASSETS = said("assets");
/** How many drawings of every match are staged and published. */
export const DRAWINGS = 3;
/** The name of the file that holds the answer to a question. */
export function plain(url: string, live = false): string {
  const [path, query] = url.replace(/^\/api\//, "").split("?") as [string, string?],
    q = new URLSearchParams(query),
    [kind, id, n] = path.split("/") as [string, string?, string?];
  const name =
    kind === "night" && n != null
      ? `night/${id}/${q.has("season") ? `s${q.get("season")}` : n}`
      : kind === "best"
        ? `best/${id}`
        : kind === "fixtures" && q.has("all")
          ? "fixtures-all"
          : path;
  return `${live && kind !== "live" ? "live/" : ""}${name}.json`;
}
/** The files that hardly shrink by themselves on the way are published packed; these are the ones worth it. */
export const PACKED = ["/figures/footballer.bin"];
/** Figures, grass, ball and sky, wherever they are. */
export const asset = (url: string) => ASSETS + url;
export async function take(url: string): Promise<Response> {
  const packed = ASSETS && PACKED.includes(url),
    r = await fetch(asset(url) + (packed ? ".z" : ""));
  if (!r.ok) {
    if (ASSETS && r.status === 404 && again()) return new Promise<Response>(() => {});
    throw new Error(`${url}: ${r.status}`);
  }
  return packed ? new Response(r.body!.pipeThrough(new DecompressionStream("gzip"))) : r;
}
const KEY = "started again for";
/** The site was published again while this page was open, so its files are gone. It starts again, once; false when that did not help. */
export function again(): boolean {
  if (!FILES) return false;
  try {
    if (sessionStorage.getItem(KEY) === FILES) return false;
    sessionStorage.setItem(KEY, FILES);
  } catch {
    return false;
  }
  location.reload();
  return true;
}
/** A part of the page that could not be fetched, which is what a new publication looks like from an old page. */
export const missing = (e: unknown) =>
  /dynamically imported module|importing a module script|error loading dynamically|module script failed/i.test(
    String((e as Error)?.message ?? e),
  );

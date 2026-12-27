/** A 40-line stand-in for a UI framework: the page has few live parts, all updated by hand. */
type Child = Node | string | number | null | undefined | false | Child[];
type Props = Record<string, unknown> & { class?: string; style?: string | Record<string, string> };

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props?: Props | null,
  ...kids: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  apply(el, props);
  add(el, kids);
  return el;
}
export function svg(tag: string, props?: Props | null, ...kids: Child[]): SVGElement {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  apply(el, props);
  add(el, kids);
  return el;
}
function apply(el: Element, props?: Props | null) {
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v as EventListener);
    else if (k === "style" && typeof v === "object")
      for (const [p, q] of Object.entries(v as Record<string, string>)) (el as HTMLElement).style.setProperty(p, q);
    else el.setAttribute(k, v === true ? "" : String(v));
  }
}
function add(el: Element, kids: Child[]) {
  for (const k of kids)
    Array.isArray(k) ? add(el, k) : k != null && k !== false && el.append(k instanceof Node ? k : String(k));
}
export const text = (el: Element, v: string) => {
  if (el.textContent !== v) el.textContent = v;
};
export const reduced = matchMedia("(prefers-reduced-motion: reduce)");
/** Calls back when the reader asks for less movement, or for it again, while the page is open. A query of its own: Chrome loses the event of one whose `matches` is read in every frame. */
export const whenReduced = (f: () => void, signal: AbortSignal) =>
  matchMedia(reduced.media).addEventListener("change", f, { signal });
/** After the page itself has loaded: heavy work that starts sooner holds it up. */
export const loaded = () =>
  new Promise<void>((r) => {
    if (document.readyState === "complete") r();
    else addEventListener("load", () => r(), { once: true });
  });
export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
export { clamp, ease, mix } from "./math.ts";

/** Links inside the app keep one canvas alive: no page load, the camera travels. */
export function go(path: string, replace = false) {
  history[replace ? "replaceState" : "pushState"](null, "", path);
  dispatchEvent(new PopStateEvent("popstate"));
}
document.addEventListener("click", (e) => {
  const a = (e.target as Element).closest?.("a[href^='/']") as HTMLAnchorElement | null;
  if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || a.target || a.hasAttribute("download"))
    return;
  e.preventDefault();
  if (a.pathname + a.search !== location.pathname + location.search) go(a.pathname + a.search);
});

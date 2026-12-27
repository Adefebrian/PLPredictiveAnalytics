import { again, missing } from "./where.ts";
/** When a page cannot be shown: start again once if the site was published anew meanwhile, else say so. Never a blank page. */
export function broken(why: unknown): void {
  if (missing(why) && again()) return;
  console.error(why);
  for (const [id, on] of [
    ["css-app", true],
    ["css-match", false],
  ] as const)
    document.getElementById(id)?.setAttribute("media", on ? "all" : "not all");
  const app = document.getElementById("app")!,
    into = app.querySelector("main") ?? app;
  document.body.dataset.view = "page";
  delete document.body.dataset.mode;
  into.innerHTML = `<section class="page"><div class="wrap"><h1>This page could not be loaded</h1><p class="lede">The connection may have dropped, or a new forecast is being published right now.</p><p><button type="button" class="btn">Try again</button></p></div></section>`;
  into.querySelector("button")!.addEventListener("click", () => location.reload());
  document.body.classList.add("ready");
}

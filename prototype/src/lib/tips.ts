/** The shared tooltip (tooltips() in docs/design/night/analysis.ts) follows a mouse. Here it answers a tap and the keyboard too, so no figure needs a pointer. */
export function tips() {
  const t = document.getElementById("tip");
  if (!t) return;
  const of = (e: Event) => (e.target as Element | null)?.closest?.<HTMLElement>("[data-tip]") ?? null,
    hide = () => {
      t.hidden = true;
    };
  const show = (el: HTMLElement, x: number, y: number) => {
    t.textContent = el.dataset.tip!;
    t.hidden = false;
    const w = t.offsetWidth,
      tall = t.offsetHeight;
    t.style.transform = `translate(${Math.min(innerWidth - w - 8, Math.max(8, x - w / 2))}px,${y - tall - 14 < 8 ? y + 24 : y - tall - 14}px)`;
  };
  window.addEventListener(
    "pointerup",
    (e) => {
      if (e.pointerType === "mouse") return;
      const el = of(e);
      if (el) show(el, e.clientX, e.clientY);
      else hide();
    },
    { passive: true },
  );
  window.addEventListener("focusin", (e) => {
    const at = e.target as Element,
      el = of(e);
    if (!el || !at.matches(":focus-visible")) return;
    requestAnimationFrame(() => {
      const r = at.getBoundingClientRect();
      show(el, r.left + r.width / 2, r.top);
    });
  });
  window.addEventListener("focusout", hide);
  window.addEventListener("popstate", hide);
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") hide();
  });
}

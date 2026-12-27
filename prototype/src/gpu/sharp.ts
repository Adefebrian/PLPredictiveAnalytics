/**
 * How sharp a moving picture is drawn. A graphics card that cannot keep up gets fewer pixels, step by step, and more again
 * once it is calm.
 *
 * Slow frames are not always its fault: with a low battery, browsers draw 30 pictures a second whatever they show. Fewer
 * pixels change nothing then and only blur the picture. So before anything is taken away for good, the least sharp picture is
 * tried for less than a second. Did it not come any faster, the full one returns and that pace counts as normal.
 */
const NORMAL = 1000 / 60,
  STEP = 0.25,
  PROBE = 26;
const middle = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1] ?? 0;

export function sharpness(full: number, draw: (dpr: number) => void) {
  let dpr = full,
    beat = NORMAL,
    slow = 0,
    calm = 0,
    quick = 0,
    wary = 480,
    probe: { from: number; gap: number; seen: number[] } | null = null;
  const last: number[] = [];
  const to = (v: number) => {
    dpr = Math.min(full, Math.max(1, v));
    slow = calm = 0;
    last.length = 0;
    draw(dpr);
  };
  return {
    get dpr() {
      return dpr;
    },
    /** The pace the browser is held to, in milliseconds per picture. */ get beat() {
      return beat;
    },
    /** Told how long every picture took to come after the one before it, while the picture moves. */
    frame(gap: number) {
      if (gap > 200) {
        slow = calm = 0;
        return;
      } // another tab, or a machine that was asleep
      if (probe) {
        probe.seen.push(gap);
        if (probe.seen.length < PROBE) return;
        const { from, gap: was, seen } = probe,
          now = middle(seen.slice(6));
        probe = null;
        if (now > was * 0.88) {
          beat = Math.max(NORMAL, now);
          to(from);
        } else to(from - STEP);
        return;
      }
      last.push(gap);
      if (last.length > 40) last.shift();
      quick = beat > NORMAL && gap < beat * 0.75 ? quick + 1 : 0;
      if (quick > 60) {
        beat = NORMAL;
        quick = 0;
      }
      slow = gap > beat * 1.26 ? slow + 1 : Math.max(0, slow - 0.5);
      calm = gap < beat * 1.14 ? calm + 1 : 0;
      if (slow > 45 && dpr > 1) {
        const usual = middle(last);
        wary = Math.min(7200, wary * 1.6);
        if (dpr === full) {
          probe = { from: dpr, gap: usual, seen: [] };
          to(1);
        } else to(dpr - STEP);
      } else if (calm > wary && dpr < full) to(dpr + STEP);
    },
  };
}

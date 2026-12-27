/** Six awards, six places in the ground: the camera goes to where each one is won. Beside it stands one ranked list. */
import type { Award } from "../../../contracts/forecast.ts";
import { club, loadAwards, loadClub, loadPhotos } from "../lib/data.ts";
import { go, h } from "../lib/dom.ts";
import { chance, exact, list as names, ordinal, plain } from "../lib/format.ts";
import { change, gap, means, ofAward } from "../lib/live.ts";
import { crest, face, openPlayer, photoOf, SCALE, slip, wipe } from "../ui/parts.ts";
import { AWARD, entitle, RULE } from "../lib/sections.ts";
import type { Shared, View } from "./index.ts";
import type { Pose } from "./world.ts";

type Id = Award["id"];
const ORDER = Object.keys(AWARD) as Id[];
/** Where it is won: the spot, the corner, the goal line, the centre, the touchline, the bench. `ball` is where the ball waits. */
const PLACE: Record<Id, { pose: Pose; ball: [number, number] | null }> = {
  "golden-boot": { pose: { pos: [37.4, 1.05, 2.1], at: [52.5, 1.9, -0.6], fov: 40 }, ball: [42.6, 2] },
  playmaker: { pose: { pos: [47.2, 1.25, -31.6], at: [53.6, 1.05, -36.4], fov: 44 }, ball: [51.75, -33.3] },
  "golden-glove": { pose: { pos: [56.6, 1.9, 1.4], at: [38, 0.8, -1.5], fov: 48 }, ball: [44, -0.6] },
  "player-of-the-season": { pose: { pos: [-7, 1.1, 4.6], at: [14, 4.2, -9], fov: 42 }, ball: [0, 0] },
  "young-player-of-the-season": { pose: { pos: [-1, 1.7, 33.2], at: [2, 8.4, -34], fov: 44 }, ball: [0.8, 26] },
  "manager-of-the-season": { pose: { pos: [-16, 1.7, 27], at: [-9, 1.6, 40], fov: 46 }, ball: null },
};

/** One club's names in every award: its three likeliest, and where each stands among all candidates. */
export const clubAwards = (
  list: Award[],
  slug: string,
  photos: Parameters<typeof photoOf>[0],
  open: (name: string) => void,
) =>
  h(
    "div",
    { class: "ours" },
    ORDER.flatMap((id) => {
      const a = list.find((x) => x.id === id),
        v = a?.candidates
          .map((c, i) => ({ c, i }))
          .filter((x) => x.c.club === slug)
          .slice(0, 3);
      if (!a || !v?.length) return [];
      const manager = id === "manager-of-the-season";
      return h(
        "section",
        null,
        h(
          "h3",
          null,
          h("a", { href: `/awards/${id}` }, AWARD[id]),
          h("small", null, a.kind === "voted" ? "A vote" : "Counted"),
        ),
        h(
          "ol",
          null,
          v.map(({ c, i }) =>
            h(
              "li",
              null,
              h(
                manager ? "div" : "button",
                { class: "awr", ...(manager ? {} : { type: "button", onclick: () => open(c.name) }) },
                face(c.name, c.club, photoOf(photos, c.name, c.club), "face xs"),
                h(
                  "span",
                  { class: "nm" },
                  h("b", null, c.name),
                  h("small", null, `${ordinal(i + 1)} of ${a.candidates.length}`),
                ),
                h(
                  "strong",
                  { "data-tip": `${c.name}: ${exact(c.p)}.${change(ofAward(id, c.club, c.name))}` },
                  chance(c.p),
                  gap(ofAward(id, c.club, c.name)),
                ),
              ),
            ),
          ),
        ),
      );
    }),
  );

export function awardsView(s: Shared): View {
  let off = () => {},
    page: { show: (id: Id) => void } | null = null;
  return {
    enter: async (path) => {
      document.body.dataset.view = "match";
      const want = path[0] as Id | undefined;
      if (page) {
        page.show(want ?? "golden-boot");
        return;
      }
      const [{ awards, complete, ratings = {} }, photos] = await Promise.all([loadAwards(), loadPhotos()]),
        have = ORDER.filter((id) => awards.some((a) => a.id === id)),
        of = (id: Id) => awards.find((a) => a.id === id)!,
        w = s.world;
      const rate = (c: Award["candidates"][number]) => ratings[`${c.club}|${c.name}`];
      let now: Id = have[0]!,
        all = false;
      const tabs = have.map((id) => h("a", { href: `/awards/${id}` }, AWARD[id])),
        index = h("nav", { class: "awi", "aria-label": "Awards" }, tabs),
        head = h("h1", null, "Who wins the awards"),
        best = h("div", { class: "best1" }),
        box = h("section", { class: "panel cut awl", "aria-live": "polite" }),
        cell = h("div", { class: "cell", "data-motion-moment": "" }, best);
      const person = (name: string, slug: string) =>
        void loadClub(slug).then((d) =>
          openPlayer({
            name,
            slug,
            photo: photoOf(photos, name, slug),
            season: d.players.find((p) => p.player === name),
            next: d.next,
          }),
        );
      const last = (a: Award, c: Award["candidates"][number]) => {
        const f = c.final,
          d = [c.now ?? 0, f?.p25 ?? 0, f?.p75 ?? 0].every(Number.isInteger) ? 0 : 1;
        return [
          c.now == null ? null : `${c.now.toFixed(d)} now`,
          f
            ? f.p25.toFixed(d) === f.p75.toFixed(d)
              ? `about ${f.p25.toFixed(d)}`
              : `${f.p25.toFixed(d)} to ${f.p75.toFixed(d)}`
            : null,
        ]
          .filter(Boolean)
          .join(", ");
      };
      const big = (t: string) => t[0]!.toUpperCase() + t.slice(1);
      const draw = () => {
        const a = of(now),
          v = a.candidates,
          one = v[0]!,
          voted = a.kind === "voted",
          manager = now === "manager-of-the-season",
          ends = v.slice(0, 12).flatMap((c) => (c.final ? [c.final.p95, c.now ?? 0] : [c.now ?? 0])),
          lows = v.slice(0, 12).flatMap((c) => (c.final ? [c.final.p05, c.now ?? c.final.p05] : [c.now ?? 0])),
          hi = Math.max(...ends),
          lo = a.kind === "counted" ? 0 : Math.min(...lows),
          x = (n: number) => `${(((n - lo) / (hi - lo || 1)) * 100).toFixed(1)}%`;
        tabs.forEach((t, i) =>
          have[i] === now ? t.setAttribute("aria-current", "page") : t.removeAttribute("aria-current"),
        );
        const nm = h("h2", null, h("span", null, one.name));
        best.replaceChildren(
          face(one.name, one.club, photoOf(photos, one.name, one.club), "face big", one.name),
          h(
            "div",
            null,
            nm,
            h("p", null, crest(one.club, 20), club(one.club).name),
            h(
              "strong",
              { class: "huge", "data-tip": `${one.name}: ${exact(one.p)}.${change(ofAward(now, one.club, one.name))}` },
              chance(one.p),
              gap(ofAward(now, one.club, one.name)),
            ),
            h(
              "p",
              null,
              `${AWARD[now]}: ${plain(one.p)}. ${last(a, one).replace(" now", ` ${one.measure} now`)} at the end${one.final ? ", in half of all simulated seasons" : ""}.`,
            ),
            one.because?.length
              ? h(
                  "dl",
                  { class: "why" },
                  manager || !rate(one)
                    ? null
                    : h(
                        "div",
                        null,
                        h("dt", null, "Predicted rating"),
                        h(
                          "dd",
                          null,
                          `${rate(one)![0].toFixed(1)}, from ${rate(one)![1].toFixed(1)} to ${rate(one)![2].toFixed(1)}`,
                        ),
                      ),
                  manager || !rate(one)
                    ? null
                    : h("div", null, h("dt", null, "Matches rated 7 or better"), h("dd", null, chance(rate(one)![4]))),
                  one.because
                    .slice(0, 3)
                    .map((b) =>
                      h(
                        "div",
                        null,
                        h(
                          "dt",
                          null,
                          big(
                            b.label
                              .replace("Expected share of the season played", "Expected playing time")
                              .replace("club's coming", "club's expected"),
                          ),
                        ),
                        h("dd", null, b.value.replace(" of all league minutes", "")),
                      ),
                    ),
                )
              : null,
          ),
        );
        slip(nm.firstElementChild as HTMLElement);
        const row = (c: Award["candidates"][number]) =>
          h(
            "li",
            null,
            h(
              manager ? "div" : "button",
              { class: "awr", ...(manager ? {} : { type: "button", onclick: () => person(c.name, c.club) }) },
              face(c.name, c.club, photoOf(photos, c.name, c.club), "face xs"),
              h(
                "span",
                { class: "nm" },
                h("b", null, c.name),
                h("small", null, `${club(c.club).short_name}${last(a, c) ? `, ${last(a, c)}` : ""}`),
              ),
              h(
                "span",
                { class: "reach", "data-jal-layer": "", "aria-hidden": "true" },
                c.final
                  ? [
                      h("i", {
                        class: "edge",
                        "data-jal-layer": "",
                        style: `left:${x(c.final.p05)};right:calc(100% - ${x(c.final.p95)})`,
                      }),
                      h("i", {
                        class: "half",
                        "data-jal-layer": "",
                        style: `left:${x(c.final.p25)};right:calc(100% - ${x(c.final.p75)})`,
                      }),
                    ]
                  : null,
                c.now == null ? null : h("i", { class: "at", "data-jal-layer": "", style: `left:${x(c.now)}` }),
              ),
              manager
                ? null
                : h(
                    "span",
                    { class: "rt" },
                    rate(c)?.[0].toFixed(1) ?? "n/a",
                    rate(c) ? h("small", null, `${rate(c)![1].toFixed(1)} to ${rate(c)![2].toFixed(1)}`) : null,
                  ),
              h(
                "strong",
                { "data-tip": `${c.name}: ${exact(c.p)}.${change(ofAward(now, c.club, c.name))}` },
                chance(c.p),
                gap(ofAward(now, c.club, c.name)),
              ),
            ),
          );
        box.dataset.rated = String(!manager);
        box.replaceChildren(
          h("h2", null, AWARD[now], h("small", null, voted ? "Decided by a vote" : "Counted, not voted")),
          h(
            "p",
            { class: "fine" },
            RULE[now] ?? a.rule,
            voted
              ? h(
                  "strong",
                  null,
                  ` These chances come from ${a.past_seasons} past votes, so they are less certain than a count.`,
                )
              : ` Under each name: ${v[0]!.measure} now, then the range at the end in half of all simulated seasons.`,
          ),
          voted || now === "golden-glove"
            ? h(
                "details",
                { class: "how" },
                h("summary", null, "How the chance was worked out"),
                h("p", { class: "fine" }, a.basis),
              )
            : "",
          manager
            ? ""
            : h(
                "p",
                { class: "fine" },
                `Rating: his expected average over the matches left, and under it the range of nine in ten of his matches. ${SCALE.replace("Ratings are t", "T")}`,
              ),
          h(
            "div",
            { class: "scale", "aria-hidden": "true" },
            h("span", null, `${big(v[0]!.measure)} now and at the end`),
            h("span", { class: "ends" }, h("i", null, lo.toFixed(0)), h("i", null, hi.toFixed(0))),
            manager ? null : h("span", { class: "rt" }, "Rating"),
            h("span", { class: "ch", ...means() }, "Chance"),
          ),
          h("ol", null, v.slice(0, all ? undefined : 10).map(row)),
          v.length > 10
            ? h(
                "button",
                {
                  class: "btn",
                  type: "button",
                  onclick: () => {
                    all = !all;
                    draw();
                  },
                },
                all ? "Show the first ten" : `Show all ${v.length}`,
              )
            : "",
        );
        entitle(AWARD[now], `/awards/${now}`);
      };
      const measure = () => {
          document.body.style.setProperty("--stage-y", `${(cell.getBoundingClientRect().top + scrollY).toFixed(0)}px`);
          if (!w) return;
          const a = cell.getBoundingClientRect(),
            z = s.stage.getBoundingClientRect();
          if (innerWidth >= 1180 && scrollY > 4) return;
          /* the card lies over the scene: on a phone across it, on a tablet beside it; the scene is what is left */ const wide =
              best.offsetWidth > a.width * 0.7,
            over = wide ? best.offsetHeight : 0,
            side = !wide && innerWidth < 1180 ? best.offsetWidth : 0;
          w.frameIn({ x: a.left - z.left + side, y: a.top - z.top, w: a.width - side, h: a.height - over });
        },
        ro = new ResizeObserver(measure);
      const show = (id: Id) => {
        const next = have.includes(id) ? id : have[0]!,
          moved = next !== now;
        now = next;
        all = false;
        draw();
        box.scrollTop = 0;
        if (w) {
          const p = PLACE[now];
          w.ball.visible = !!p.ball;
          if (p.ball) w.ball.position.set(p.ball[0], 0.11, p.ball[1]);
          w.shadowOnce();
          void w.travel(() => p.pose, moved || document.body.classList.contains("ready") ? 1.9 : 0, moved ? 5 : 2);
        }
      };
      const later = complete
        ? null
        : h(
            "p",
            { class: "fine" },
            `${names(ORDER.filter((id) => !have.includes(id)).map((id, i) => (i ? AWARD[id].toLowerCase() : AWARD[id])))} arrive with the next model.`,
          );
      const left = h(
        "div",
        { class: "col left" },
        h(
          "section",
          { class: "panel cut" },
          head,
          h("p", { class: "fine" }, "Premier League, this season"),
          index,
          later,
        ),
      );
      s.app.append(h("section", { class: "mv award" }, left, cell, h("div", { class: "col right" }, box)));
      if (w) {
        const u = w.pitch.u;
        u.boxes.value = 1;
        u.lines.value = 1;
        u.stripeMix.value = 0;
        u.stripesA.value = 18;
        w.pitch.paint("wide", null);
        w.pitch.wipe.value = 1;
        w.stadium.dress("#39424a", "#39424a", "");
        w.stadium.crowd.set(0);
        ro.observe(cell);
        ro.observe(best);
        measure();
      }
      page = { show };
      show(want ?? now);
      if (w) await w.warm();
      document.body.classList.add("ready");
      wipe([left.firstElementChild!, box]);
      if (want && !have.includes(want)) go(`/awards/${now}`, true);
      off = () => {
        ro.disconnect();
        if (w) {
          w.frameIn(null);
          w.ball.visible = false;
          w.ball.position.set(0, 0.11, 0);
          w.stadium.crowd.set(0);
          w.shadowOnce();
        }
      };
    },
    leave: () => {
      off();
      off = () => {};
      page = null;
    },
  };
}

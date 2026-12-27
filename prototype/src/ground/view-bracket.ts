/**
 * The Championship play-offs, painted on the pitch. One complete simulated bracket is
 * played through round by round; beside it stand the chances over every simulated season.
 */
import type { BracketTie } from "../../../contracts/forecast.ts";
import { club, inLeague, loadWalk } from "../lib/data.ts";
import { h, reduced, text } from "../lib/dom.ts";
import { chance, DOES, list, prob, seasons, sentence, weight } from "../lib/format.ts";
import { change, gap, means, ofClub, ofTie } from "../lib/live.ts";
import { crest, seg, twin, wipe } from "../ui/parts.ts";
import type { Shared, View } from "./index.ts";
import {
  DARK,
  flatPitch,
  frame,
  INK,
  onGrass,
  overhead,
  readyCrests,
  SOFT,
  stamp,
  write,
  type Grass,
} from "./on-grass.ts";

type Id = BracketTie["id"];
type Box = { x: number; y: number; w: number };
const NAME: Record<Id, string> = {
  "eliminator-5v8": "5th against 8th",
  "eliminator-6v7": "6th against 7th",
  "semi-3": "Semi-final with 3rd",
  "semi-4": "Semi-final with 4th",
  final: "Final",
};
const STEPS: [string, string][] = [
  ["0", "First round"],
  ["1", "Semi-finals"],
  ["2", "Final"],
  ["3", "Promoted"],
];
const RH = 8.2,
  IDS: Id[] = ["eliminator-5v8", "eliminator-6v7", "semi-3", "semi-4", "final"];

export function bracketView(s: Shared): View {
  let grass: Grass | null = null,
    timer = 0;
  return {
    enter: async () => {
      document.body.dataset.view = "match";
      const { season, world } = s,
        inS = new URLSearchParams(location.search).get("season"),
        W = inS == null ? null : await loadWalk(Math.max(0, Number(inS) || 0)).catch(() => null),
        B = W
          ? {
              ...season.bracket,
              ties: season.bracket.ties.map((t) => ({ ...t, example: W.playoffs[IDS.indexOf(t.id)]! })),
            }
          : season.bracket,
        sims = season.season.simulations.toLocaleString("en-GB"),
        tie = (id: Id) => B.ties.find((t) => t.id === id)!;
      const elim: Id[] = ["eliminator-5v8", "eliminator-6v7"],
        semis: Id[] = ["semi-3", "semi-4"],
        through = elim.map((e) => tie(e).example.winner),
        fed = (semi: Id) =>
          elim.find((e) => {
            const w = tie(e).example.winner,
              x = tie(semi).example;
            return x.home === w || x.away === w;
          })!;
      const order: Id[] = [...semis.map(fed), ...semis, "final"],
        all = [...new Set(order.flatMap((id) => [tie(id).example.home, tie(id).example.away]))],
        winner = tie("final").example.winner;
      let step = 0,
        picked: Id = "final";
      const box = {
          final: { x: 36, y: 35, w: 33 },
          [semis[0]!]: { x: 1.5, y: 10, w: 31 },
          [semis[1]!]: { x: 72.5, y: 10, w: 31 },
          [fed(semis[0]!)]: { x: 1.5, y: 43, w: 31 },
          [fed(semis[1]!)]: { x: 72.5, y: 43, w: 31 },
        } as Record<Id, Box>,
        roundOf = (id: Id) => (id === "final" ? 2 : semis.includes(id) ? 1 : 0);

      /* the picture on the grass */
      const draw = (g: CanvasRenderingContext2D) => {
        frame(g);
        const phone = !!world && world.hole.w < 560,
          big = phone ? 5.6 : 4.5;
        const wire = (lit: boolean, pts: number[][]) => {
          g.strokeStyle = lit ? INK : SOFT;
          g.lineWidth = lit ? 0.6 : 0.28;
          g.beginPath();
          pts.forEach((q, i) => (i ? g.lineTo(q[0]!, q[1]!) : g.moveTo(q[0]!, q[1]!)));
          g.stroke();
        };
        semis.forEach((q, i) => {
          const a = box[fed(q)],
            b = box[q],
            f = box.final,
            xs = a.x + a.w - 5;
          wire(step > 0, [
            [xs, a.y - 0.2],
            [xs, b.y + RH * 2],
          ]);
          const e = i ? b.x : b.x + b.w,
            fx = i ? f.x + f.w - 6 : f.x + 6;
          wire(step > 1, [
            [e, b.y + RH],
            [fx, b.y + RH],
            [fx, f.y],
          ]);
        });
        // one size for every name in the ties, a larger one for the final
        const label = (slug: string) => (phone ? club(slug).code : club(slug).short_name),
          roomFor = (id: Id) =>
            box[id].w -
            RH -
            (id === "final" ? 4.6 : 2.8) -
            (step > roundOf(id) ? tie(id).example.legs.length : 0) * big * 0.8,
          sizeIn = (ids: Id[]) =>
            Math.min(
              big,
              ...ids.flatMap((id) =>
                [tie(id).example.home, tie(id).example.away].map(
                  (x) => write(g, label(x), -500, 0, big, { max: roomFor(id) }).size,
                ),
              ),
            ),
          small = sizeIn(order.filter((id) => id !== "final")),
          large = sizeIn(["final"]);
        for (const id of order) {
          const b = box[id],
            r = roundOf(id),
            named = r === 2 ? large : small,
            x = tie(id).example,
            open = step >= r,
            done = step > r;
          g.fillStyle = "rgba(10,11,13,.88)";
          g.fillRect(b.x, b.y, b.w, RH * 2);
          g.strokeStyle = id === picked ? INK : "#53605a";
          g.lineWidth = id === picked ? 0.4 : 0.18;
          g.strokeRect(b.x, b.y, b.w, RH * 2);
          const round = r === 2 ? "Final" : r ? "Semi-final" : NAME[id],
            late =
              done && x.decided_by !== "90 minutes"
                ? x.decided_by === "penalties"
                  ? ", on penalties"
                  : ", after extra time"
                : "";
          write(g, round + late, b.x + (r === 2 ? 8 : 0), b.y - 1.4, phone ? 3.6 : 2.9, {
            fill: INK,
            weight: 600,
            max: r === 2 ? b.w - 16 : r ? b.w : b.w - 8,
          });
          [x.home, x.away].forEach((slug, i) => {
            const y = b.y + i * RH,
              mid = y + RH / 2 + big * 0.35,
              known = open || (r === 1 && !through.includes(slug)),
              won = done && x.winner === slug;
            if (!known) {
              write(g, r === 2 ? "Semi-final winner" : "First-round winner", b.x + 2, mid, big * 0.7, {
                fill: SOFT,
                max: b.w - 4,
                weight: 600,
              });
              return;
            }
            stamp(g, slug, b.x + 1, y + 0.8, RH - 1.6);
            const n = label(slug),
              tx = b.x + RH + 1,
              legs = done ? x.legs.map((l) => String(l.home === slug ? l.score.home : l.score.away)) : [];
            const m = write(g, n, -500, 0, named);
            if (won && r === 2) {
              g.fillStyle = INK;
              g.fillRect(tx - 0.7, y + RH * 0.15, m.w + 1.4, RH * 0.7);
            }
            write(g, n, tx, y + RH / 2 + named * 0.35, named, {
              fill: won && r === 2 ? DARK : done && !won ? SOFT : INK,
            });
            legs.forEach((v, k) =>
              write(g, v, b.x + b.w - 1.6 - (legs.length - 1 - k) * big * 0.8, mid, big, {
                align: "right",
                fill: won ? INK : SOFT,
              }),
            );
          });
        }
      };
      const paint = (roll = true) => {
        grass?.paint(draw, roll);
        void grass?.stand(step === 3 ? winner : null, 0, -15.5, 17);
      };

      /* panels */
      const said = h("span", null),
        claim = h(
          "p",
          { class: "claim" },
          h(
            "strong",
            null,
            W
              ? `The play-offs of ${W.of > 1 ? `simulated season ${W.season + 1}` : "the simulated season"}, not the forecast.`
              : "One simulated example, not the forecast.",
          ),
          " ",
          said,
        );
      const head = h(
        "header",
        { class: "title cut" },
        h("h1", null, "Championship play-offs"),
        h("p", { class: "dim" }, "Six clubs, one place in the Premier League"),
        twin("/play-offs"),
      );
      const steps = seg("Round", STEPS, "0", (v) => {
        halt();
        set(+v);
      });
      const set = (n: number, roll = true) => {
        step = n;
        steps.querySelectorAll("button").forEach((b, i) => b.setAttribute("aria-checked", String(i === n)));
        const f = tie("final").example,
          l = f.legs[0]!;
        text(
          said,
          n < 3
            ? "The percentages are the forecast."
            : `${club(winner).name} go up: ${l.home === winner ? `${l.score.home}-${l.score.away}` : `${l.score.away}-${l.score.home}`}${f.decided_by === "90 minutes" ? "" : f.decided_by === "penalties" ? ", on penalties" : ", after extra time"}.`,
        );
        paint(roll);
      };
      const halt = () => {
          clearInterval(timer);
          timer = 0;
          text(go, "Play");
        },
        go = h(
          "button",
          {
            class: "btn solid",
            type: "button",
            onclick: () => {
              if (timer) {
                halt();
                return;
              }
              if (step === 3) set(0);
              text(go, "Pause");
              timer = window.setInterval(() => {
                set(step + 1);
                if (step >= 3) halt();
              }, 2400);
            },
          },
          "Play",
        );
      /* a club can come into a tie on either side, never on both in one season: its chance to be in it is the sum */
      const inTie = (t: ReturnType<typeof tie>) => {
        const m = new Map<string, { club: string; reach: number; win: number }>();
        for (const q of t.sides.flat()) {
          const x = m.get(q.club) ?? { club: q.club, reach: 0, win: 0 };
          x.reach += q.reach;
          x.win += q.win;
          m.set(q.club, x);
        }
        return [...m.values()].sort((a, b) => b.reach - a.reach);
      };
      const top = Math.max(
          ...inLeague(season, "Championship").map((c) => weight(c.events.playoff_winner)),
          ...B.ties.flatMap((t) => inTie(t).map((q) => q.reach)),
        ),
        scale = Math.ceil(top * 20) / 20;
      const rows = (v: { slug: string; p: number; label: string; sub?: string; gap?: Node | null; tip?: string }[]) =>
        v.map((q) =>
          h(
            "li",
            null,
            h(
              "a",
              { href: `/club/${q.slug}` },
              crest(q.slug, 24),
              h("span", null, club(q.slug).short_name, q.sub ? h("small", null, q.sub) : null),
              h("b", { "data-tip": q.tip }, q.label, q.gap ?? null),
              h("i", { class: "thin", style: `--v:${(Math.min(1, q.p / scale) * 100).toFixed(2)}%` }),
            ),
          ),
        );
      const rank = inLeague(season, "Championship")
        .sort((a, b) => weight(b.events.playoff_winner) - weight(a.events.playoff_winner))
        .map((c) => ({
          slug: c.slug,
          p: weight(c.events.playoff_winner),
          label: prob(c.events.playoff_winner),
          tip:
            sentence(club(c.slug).name, DOES.playoff_winner!, c.events.playoff_winner, season.season.simulations) +
            change(ofClub(c.slug, "playoff_winner")),
          get gap() {
            return gap(ofClub(c.slug, "playoff_winner"));
          },
        }));
      const ul = h("ul", { class: "rank" }, rows(rank.slice(0, 9))),
        more = h(
          "button",
          {
            class: "btn",
            type: "button",
            onclick: () => {
              const open = ul.childElementCount < 12;
              ul.replaceChildren(...rows(open ? rank : rank.slice(0, 9)));
              text(more, open ? "Show the first nine" : "Show all 24");
            },
          },
          "Show all 24",
        );
      const who = h(
        "section",
        { class: "panel cut" },
        h("h2", means(), "Promoted through the play-offs"),
        ul,
        more,
        h("p", { class: "fine" }, `Share of ${sims} simulated seasons. A full bar is ${Math.round(scale * 100)}%.`),
      );
      const pickSel = h(
          "select",
          { "aria-label": "Tie", onchange: () => choose(pickSel.value as Id) },
          [...order].reverse().map((id) => h("option", { value: id }, NAME[id])),
        ) as HTMLSelectElement,
        detail = h("div", { class: "body" });
      const choose = (id: Id, quiet = false) => {
        picked = id;
        pickSel.value = id;
        const t = tie(id);
        detail.replaceChildren(
          h("h2", means(), "Who plays in it"),
          h("p", { class: "dim" }, "Point at or tap a chance to see how often they win it."),
          h(
            "ul",
            { class: "rank" },
            rows(
              inTie(t)
                .slice(0, 8)
                .map((q) => ({
                  slug: q.club,
                  p: q.reach,
                  label: chance(q.reach),
                  tip: `${club(q.club).name} are in this tie ${seasons(q.reach)}, and win it ${seasons(q.win)}.${change(ofTie(id, q.club)?.reach)}`,
                  gap: gap(ofTie(id, q.club)?.reach),
                })),
            ),
          ),
        );
        if (!quiet) grass?.paint(draw, false);
      };
      const trio = [...B.promoted_trios].sort((a, b) => b.p - a.p)[0]!,
        cell = h("div", {
          class: "cell",
          "data-motion-moment": "",
          role: "img",
          "aria-label": `One simulated bracket. ${order
            .map((id) => {
              const x = tie(id).example;
              return `${NAME[id]}: ${club(x.winner).short_name} beat ${club(x.winner === x.home ? x.away : x.home).short_name}, ${x.legs.map((l) => `${club(l.home).code} ${l.score.home}-${l.score.away} ${club(l.away).code}`).join(" and ")}`;
            })
            .join(". ")}.`,
        });
      const dock = h(
        "section",
        { class: "dock panel cut", "aria-label": "Bracket controls" },
        h(
          "div",
          { class: "tools flat" },
          h("div", { class: "grp" }, go, steps),
          h(
            "p",
            { class: "dim" },
            h("strong", null, "Likeliest three to go up together: "),
            `${list(trio.clubs.map((q) => club(q).short_name))}, in ${chance(trio.p)} of seasons.`,
          ),
        ),
      );
      const right = h("section", { class: "panel cut" }, h("div", { class: "picker" }, pickSel), detail);
      s.app.append(
        h(
          "section",
          { class: "mv knockout" },
          h("div", { class: "head-row" }, head, h("div", { class: "note" }, claim)),
          h("div", { class: "col left" }, who),
          cell,
          h("div", { class: "col right" }, right),
          dock,
        ),
      );
      choose("final", true);
      await readyCrests(all);
      cell.addEventListener("click", (e) => {
        if (!world) return;
        const z = s.stage.getBoundingClientRect(),
          X = e.clientX - z.left,
          Y = e.clientY - z.top;
        for (const id of order) {
          const b = box[id],
            a = world.project(b.x - 52.5, 0, b.y - 34),
            c = world.project(b.x + b.w - 52.5, 0, b.y + RH * 2 - 34);
          if (X > a.x - 8 && X < c.x + 8 && Y > a.y - 8 && Y < c.y + 8) {
            choose(id);
            return;
          }
        }
      });
      const still = reduced.matches || new URLSearchParams(location.search).has("still");
      if (world) {
        world.stadium.dress("#39424a", "#39424a", "");
        grass = onGrass(
          s,
          world,
          cell,
          () => overhead(world, 64),
          () => grass?.paint(draw, false),
        );
        set(still ? 3 : 0, false);
        await world.warm();
      } else {
        set(3);
        flatPitch(cell, draw);
      }
      document.body.classList.add("ready");
      wipe([head, who, right, dock]);
      if (world && !still) (go as HTMLButtonElement).click();
    },
    leave: () => {
      clearInterval(timer);
      timer = 0;
      grass?.end();
      grass = null;
    },
  };
}

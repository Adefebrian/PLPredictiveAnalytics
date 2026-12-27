/**
 * The match screen for any one match. The list of them all is view-fixtures.ts.
 * The screen itself is src/match/screen.ts, put together from docs/design/night. This file finds its data and
 * hands the GPU from the season's ground to the match's: only one canvas is ever kept.
 */
import { club, loadDrawing, loadFixtures, loadNight, loadProgress, loadWalk, type NightData } from "../lib/data.ts";
import { h, loaded, reduced, wait } from "../lib/dom.ts";
import { day } from "../lib/format.ts";
import { before, choose, chosen, loadRecord, resultOf, under } from "../lib/live.ts";
import { alone } from "../record.ts";
import type { LiveRecord } from "../../../contracts/live.ts";
import { entitle } from "../lib/sections.ts";
import { broken } from "../lib/broken.ts";
import { FILES } from "../lib/where.ts";
import { plan, planOf } from "../match/plan.ts";
import { playedOf } from "../match/played.ts";
import { waiting } from "../match/waiting.ts";
import type { Drawing } from "../../match-data.ts";
import type { Memory, Room } from "../match/screen.ts";
import { href, matchHref, type Choice } from "../season/run.ts";
import { crest, drawn, seg, tag } from "../ui/parts.ts";
import { cutout } from "../lib/cutout.ts";
import { split } from "../../../docs/design/night/ink.ts";
import { esc } from "../../../docs/design/night/text.ts";
import type { Shared, View } from "./index.ts";

export function matchView(s: Shared): View {
  const room: Room = { host: h("div", { class: "night" }), ground: null, gpu: true },
    was: Memory = { mode: "3d", view: "broadcast", play: true, pace: 1, bare: false, whole: false };
  let shut = () => {},
    turn = 0,
    L: typeof import("../match/screen.ts") | null = null;
  const end = () => {
      shut();
      shut = () => {};
    },
    page = (...n: Node[]) => {
      s.dress("app");
      document.body.dataset.view = "page";
      delete document.body.dataset.mode;
      s.app.replaceChildren(...n);
      document.body.classList.add("ready");
    };
  return {
    enter: async (path) => {
      const mine = ++turn,
        id = path[0],
        q = new URLSearchParams(location.search);
      end();
      if (!id) return;
      const f = (await loadFixtures()).find((x) => x.id === id),
        inS = q.get("season"),
        season = inS == null ? null : Math.max(0, Number(inS) || 0);
      if (mine !== turn) return;
      if (f) entitle(`${club(f.home).name} v ${club(f.away).name}`, `/match/${id}`);
      // the names stand while the match is being worked out, which takes a few seconds the first time
      delete document.body.dataset.view;
      s.dress("match");
      s.app.replaceChildren(
        h(
          "p",
          { class: "setting", role: "status" },
          f ? `Setting up ${club(f.home).short_name} against ${club(f.away).short_name}` : "Setting up the match",
          h("small", null),
        ),
      );
      await loaded();
      if (mine !== turn) return;
      const [d, lib, W] = await Promise.all([
        loadNight(id).catch((e) => {
          if (FILES) throw e;
          return null; /* a server answers "no such match" this way */
        }),
        import("../match/screen.ts"),
        season == null ? null : loadWalk(season).catch(() => null),
      ]);
      if (mine !== turn) return;
      L = lib;
      if (!d?.screen) {
        const g = d?.fixture;
        if (g) entitle(`${club(g.home).name} v ${club(g.away).name}`, `/match/${id}`);
        const r = resultOf(id) && (await loadRecord().catch(() => null));
        if (mine !== turn) return;
        page(played(g ?? null, r ? r.record.find((x) => x.fixture_id === id) : undefined));
        return;
      }
      const real = resultOf(id);
      // the same cut-out crests as in the season: some files bring a white sheet along
      const cuts = Promise.all(
        [d.screen.home, d.screen.away].map(async (c) => {
          c.crest = await cutout(c.slug).catch(() => c.crest);
        }),
      );
      room.gpu &&= s.gpu();
      was.play = !reduced.matches && !q.has("still");
      const view = q.get("view");
      was.whole = view === "report";
      if (view === "2d") was.mode = "2d";
      else if (view === "report") {
        was.mode = "analysis";
      } else if (season != null || was.mode === "analysis") was.mode = "3d";
      const can = d.ready ?? [0],
        way = (x: Drawing) =>
          x.season && W
            ? onward(W, id, q.get("club"))
            : FILES && can.length < 2
              ? ""
              : `<button type="button" id="another">Simulate again</button>`; // published, only what can be watched at once is offered
      const show = async (sample: number): Promise<void> => {
        const quiet = FILES ? () => {} : follow(id, sample, season, () => mine === turn),
          [x] = await Promise.all([loadDrawing(id, sample, season, q.get("club")).catch(() => null), cuts]);
        quiet();
        if (mine !== turn) return;
        if (!x) {
          page(played(d.fixture));
          return;
        }
        const by = x.season
          ? `This is how it goes in ${x.season.of > 1 ? `simulated season ${x.season.n + 1} of ${x.season.of}` : "the simulated season"}. The score belongs to that season; the rest is drawn from the forecast for this match.`
          : x.sample < x.given
            ? "Shots, goals, cards and minutes come from the model."
            : `The model stored ${x.given} matches for this fixture; this one is drawn here from the same chances.`;
        const note = [
          real
            ? `Real result: ${real.home}-${real.away}. The forecast was made before the match, and the match shown here is a simulation.`
            : "",
          by,
          `Movement${x.tl.events.some((e) => (e.type === "yellow" || e.type === "red") && !e.victim) ? ", and who was fouled," : ""} is illustrated.`,
          x.drawn
            ? "Whether a chance came from a corner or was headed is drawn from real shots taken at the same spot."
            : "",
          ...d.screen!.kitNotes,
        ]
          .filter(Boolean)
          .join(" ");
        const D = { ...d.screen!, ...x, real },
          key = `${chosen} ${id} ${sample} ${season ?? ""}`;
        if (!D.patience && !(D.patience = planOf(key))) {
          // nobody has staged this one: it is worked out here, beside the page, and the analysis is open meanwhile
          end();
          room.host.remove();
          const made = plan(key, playedOf(D, D.players.home!, D.players.away!));
          await new Promise<void>((on) => {
            const rest = waiting(
              s.app,
              D,
              x.season ? way(x) : "",
              note,
              view === "2d" ? "2d" : "analysis",
              made.done,
              (p, how) => {
                D.patience = p;
                if (how) was.mode = how;
                shut = () => {};
                rest();
                on();
              },
            );
            shut = () => {
              made.stop();
              rest();
            };
            if (s.world) s.drop();
          });
          if (mine !== turn) return;
          document.body.classList.remove("ready");
        }
        end();
        if (!s.stage.contains(room.host)) s.stage.append(room.host);
        if (!room.ground) document.body.classList.remove("ready");
        const open = lib.openMatch(
          s.app,
          D,
          room,
          was,
          { note, against: before(id), way: way(x), club: x.season ? q.get("club") : null },
          {
            ready: () => {
              document.body.classList.add("lit");
              if (s.world)
                void wait(350).then(() => {
                  if (mine === turn) s.drop();
                });
            },
          },
        );
        shut = open.close;
        const again = document.getElementById("another") as HTMLButtonElement | null;
        again?.addEventListener("click", () => {
          again.disabled = true;
          again.textContent = "Drawing";
          was.play = true;
          was.whole = false;
          show(FILES ? can[(can.indexOf(sample) + 1) % can.length]! : sample + 1).catch(broken);
        });
      };
      await show(
        FILES
          ? can.includes(Number(q.get("sample") ?? NaN))
            ? Number(q.get("sample"))
            : (can[0] ?? 0)
          : Math.max(0, Number(q.get("sample")) || 0),
      );
    },
    leave: () => {
      turn++;
      end();
      L?.closeGround(room);
      room.host.remove();
      delete document.body.dataset.mode;
      document.body.classList.remove("lit", "ready", "bare");
      s.dress("app");
    },
  };
}
/** A match nobody has opened yet is worked out while the reader waits. This says how long that has taken and how long it usually takes; nothing is shown when it is quick. */
function follow(id: string, sample: number, season: number | null, on: () => boolean) {
  let live = true;
  const line = () => document.querySelector<HTMLElement>(".setting small") ?? document.getElementById("another");
  void (async () => {
    await wait(900);
    while (live && on()) {
      const p = await loadProgress(id, sample, season).catch(() => null),
        at = line();
      if (!live || !on() || !p) return;
      if (at)
        at.textContent =
          p.state === "working"
            ? at.id
              ? `Drawing, ${Math.round(p.seconds)} s`
              : `Preparing the match: ${Math.round(p.seconds)} s${p.usual ? ` of about ${Math.max(1, Math.round(p.usual))} s` : ". The first time takes a while."}`
            : p.state === "waiting"
              ? at.id
                ? "Drawing"
                : p.ahead > 1
                  ? `Waiting for ${p.ahead - 1} other ${p.ahead === 2 ? "match" : "matches"}`
                  : "Next in line"
              : at.id
                ? "Drawing"
                : "Loading the pitch and the players";
      await wait(1000);
    }
  })();
  return () => {
    live = false;
  };
}
/** The way back to the season leads to the moment after this match; the way on, to the next one. */
function onward(W: Awaited<ReturnType<typeof loadWalk>>, id: string, slug: string | null) {
  const at = W.matches.findIndex((m) => m.id === id),
    c: Choice = { mode: "walk", season: W.season, club: slug, at: at + 1 },
    next = W.matches.slice(at + 1).find((m) => !slug || m.h === slug || m.a === slug);
  return `<a href="${esc(href(c))}">Back to the simulated season</a>${next ? `<a href="${esc(matchHref(next.id, { ...c, at: 0 }))}">Next: <span class="full">${esc(club(next.h).short_name)} v ${esc(club(next.a).short_name)}</span><span class="code">${esc(club(next.h).code)} v ${esc(club(next.a).code)}</span></a>` : ""}`;
}
/** A match without a forecast to show. One that has been played gives its real score, and what the forecasts said before it where they were written down. */
const played = (f: NightData["fixture"] | null, r?: LiveRecord) => {
  const real = f?.score && resultOf(f.id);
  return h(
    "section",
    { class: "page" },
    h(
      "div",
      { class: "wrap" },
      f?.score ? tag("real") : null,
      h(
        "h1",
        null,
        f
          ? `${club(f.home).name} ${f.score ? `${f.score.home}-${f.score.away}` : "against"} ${club(f.away).name}`
          : "No such match",
      ),
      h(
        "p",
        { class: "lede" },
        f
          ? f.score
            ? `Played on ${day(f.kickoff_utc)}. This is what really happened.`
            : "The model has no forecast for this match yet."
          : "The address does not name a match in this season.",
      ),
      r ? [h("h2", { class: "big" }, "What the forecasts said before it"), alone(r)] : null,
      h(
        "div",
        { class: "grp" },
        real
          ? h(
              "button",
              { type: "button", class: "btn", onclick: () => choose("base") },
              "Open the full forecast made before it",
            )
          : null,
        h("a", { class: "btn", href: "/fixtures" }, "All fixtures"),
      ),
    ),
  );
};

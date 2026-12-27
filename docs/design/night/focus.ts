/** The side panel: forecast and pitch map for both clubs together, one club, any player, or whoever the match is following. */
import { mark, SIDES, type Side } from "./ink.ts";
import { TONES, type Action, type Cells, type Layer } from "./heat.ts";
import type { Live } from "./live.ts";
import { esc, initials, n1, pc } from "./text.ts";

export type Subject = { kind: "both" } | { kind: "club"; side: Side } | { kind: "player"; side: Side; name: string };
type Who = "both" | Side | "player";
const $ = <T extends Element = HTMLElement>(s: string) => document.querySelector(s) as unknown as T;

export const focusHtml = (D: any) => {
  const group = (s: Side) =>
    `<optgroup label="${esc(D[s].name)}">${[...D.players[s]]
      .sort((a: any, b: any) => (b.starts ?? 0) - (a.starts ?? 0))
      .map((p: any) => `<option value="${s}:${esc(p.player)}">${esc(p.player)}</option>`)
      .join("")}</optgroup>`;
  return `<section class="panel right" aria-label="Forecast and heatmap">
 <div class="seg fill" role="group" aria-label="Whose forecast"><button data-who="both" aria-pressed="false">Both</button><button data-who="home" aria-pressed="false" aria-label="${esc(D.home.name)}">${esc(D.home.code)}</button><button data-who="away" aria-pressed="false" aria-label="${esc(D.away.name)}">${esc(D.away.code)}</button><button data-who="player" aria-pressed="true">Player</button></div>
 <div class="pick"><select id="subject" aria-label="Which player"><option value="play">On the ball now</option>${group("home")}${group("away")}</select></div>
 <div class="id"><div class="face" id="face"></div><div><h2 id="who"></h2><p class="fine" id="what"></p></div></div>
 <div class="seg fill" role="group" aria-label="Show"><button data-tab="forecast" aria-pressed="true">Forecast</button><button data-tab="heat" aria-pressed="false">Heatmap</button></div>
 <div id="pane"></div><p class="fine by" id="by"></p></section>`;
};

/** Both clubs' maps with how much of the action each is expected to have. */
export const pairOf = (D: any, action: Action): [Layer, Layer] =>
  SIDES.map((side) => ({
    side,
    cells: D.maps.clubs[D[side].slug][action].cells as Cells,
    weight: action === "shot" ? D.stats[side].shots.mean : D.stats[side].possession.mean,
  })) as [Layer, Layer];

/** Two sides, one question a row; the larger number stands out. */
export const versus = (D: any, head: string, list: [string, number, number, (v: number) => string][], id?: string) =>
  `<table class="versus"><thead><tr><th scope="col">${mark("home")}${esc(D.home.code)}</th><th>${head}</th><th scope="col">${esc(D.away.code)}${mark("away")}</th></tr></thead><tbody>${list.map(([k, h, a, f], i) => `<tr><td${id ? ` id="${id}${i}h"` : ""}${h > a ? ' class="up"' : ""}>${f(h)}</td><th scope="row">${k}</th><td${id ? ` id="${id}${i}a"` : ""}${a > h ? ' class="up"' : ""}>${f(a)}</td></tr>`).join("")}</tbody></table>`;

/** One line of the panel: what it is, how it stands, and where it is heading. A line without "now" is a chance. */
type Line = { label: string; now?: string; end: string; range?: string };
const at90 = (m: number) => m >= 89.99;
/** What nobody records for a player has no forecast: only the count of the match on this page is shown. */
const known = (l: Line, forecast: unknown, over: boolean): Line =>
  forecast || over ? l : { ...l, end: "n/a", range: "" };
const line = (label: string, a: { now: number; end: number; lo: number; hi: number }, unit = ""): Line => ({
  label,
  now: `${Math.round(a.now)}${unit}`,
  end: a.end - a.now < 0.005 ? `${Math.round(a.now)}${unit}` : `${a.end >= 20 ? Math.round(a.end) : n1(a.end)}${unit}`,
  range: a.hi > a.lo ? `${a.lo}-${a.hi}` : "",
});
const yes = (p: number | undefined, done: string) => (p === undefined ? "n/a" : p >= 1 ? done : pc(p));

/** Everything the panel says about its subject at this minute. */
const told = (
  D: any,
  L: Live,
  s: Subject,
  m: number,
): { big: [string, string][]; lines: Line[]; pair?: [string, string, string, number][]; state?: string } => {
  const w = L.win(m);
  if (s.kind === "both") {
    const h = L.club(m, "home"),
      a = L.club(m, "away"),
      q = (
        l: string,
        k: "shots" | "target" | "corners" | "yellow" | "past",
        u = "",
      ): [string, string, string, number] => [l, line("", h[k], u).end, line("", a[k], u).end, h[k].end - a[k].end],
      over = at90(m);
    return {
      big: [],
      lines: [],
      pair: [
        [
          "Goals",
          over ? String(h.goals.now) : h.goals.end.toFixed(2),
          over ? String(a.goals.now) : a.goals.end.toFixed(2),
          h.goals.end - a.goals.end,
        ],
        q("Shots", "shots"),
        q("On target", "target"),
        ["Possession", `${h.held.end.toFixed(0)}%`, `${a.held.end.toFixed(0)}%`, h.held.end - a.held.end],
        q("Corners", "corners"),
        ...(D.takeons ? [q("Take-ons won", "past")] : []),
        q("Yellow cards", "yellow"),
        ["Red card", yes(h.red, "yes"), yes(a.red, "yes"), h.red - a.red],
        ["Scores first", yes(h.scoresFirst, "yes"), yes(a.scoresFirst, "yes"), h.scoresFirst - a.scoresFirst],
        ["No goal against", yes(h.clean, "yes"), yes(a.clean, "yes"), h.clean - a.clean],
      ],
    };
  }
  if (s.kind === "club") {
    const c = L.club(m, s.side),
      fm = D.formations[s.side][0];
    return {
      big: [
        [pc(w[s.side]), "wins"],
        [pc(w.draw), "draws"],
        [yes(c.clean, "yes"), "no goal against"],
      ],
      lines: [
        { ...line("Goals", c.goals), end: at90(m) ? String(c.goals.now) : c.goals.end.toFixed(2) },
        line("Shots", c.shots),
        line("On target", c.target),
        {
          label: "Possession",
          now: c.tally.touches || c.held.now !== c.held.end ? `${c.held.now.toFixed(0)}%` : "-",
          end: `${c.held.end.toFixed(0)}%`,
        },
        line("Corners", c.corners),
        ...(D.takeons ? [line("Dribbles tried", c.takes), line("Dribbles won", c.past)] : []),
        line("Yellow cards", c.yellow),
        { label: "Red card", now: String(c.tally.red), end: yes(c.red, "yes") },
        { label: "Usual shape", end: fm.formation, range: pc(fm.p) },
      ],
    };
  }
  const f = D.players[s.side].find((x: any) => x.player === s.name),
    p = L.player(m, s.side, s.name),
    over = at90(m),
    left = Math.max(0, 1 - m / 90),
    usual = f?.rating?.mean as number | undefined,
    rate = p.rating ?? null,
    end = usual === undefined ? null : rate === null ? usual : p.state === "off" ? rate : rate + (usual - 6.5) * left;
  const best = L.best(m).get(`${s.side}:${s.name}`) ?? 0,
    t = p.tally;
  return {
    state:
      p.state === "bench"
        ? over
          ? "did not play"
          : m < 1
            ? "on the bench"
            : "on the bench"
        : p.state === "off"
          ? `off since ${Math.round(p.spell!.off)}'`
          : p.spell!.on
            ? `on since ${Math.round(p.spell!.on)}'`
            : "",
    big: [
      [
        t.goals ? (t.goals > 1 ? `${t.goals} goals` : "scored") : pc(p.score),
        t.goals ? (over ? "in this match" : `${pc(p.again)} again`) : over ? "goals" : "scores",
      ],
      [t.assists ? (t.assists > 1 ? String(t.assists) : "yes") : pc(p.assist), "assists"],
      [pc(best), "best player"],
    ],
    lines: [
      {
        label: "Rating",
        now: rate === null ? "-" : rate.toFixed(1),
        end: end === null ? "n/a" : end.toFixed(1),
        range: !over && f?.rating && rate === null ? `${f.rating.p05.toFixed(1)}-${f.rating.p95.toFixed(1)}` : "",
      },
      line("Touches", p.touches),
      ...(f?.position === "Goalkeeper"
        ? [known(line("Saves", p.saves), f?.saves, over)]
        : [
            known(line("Shots", p.shots), f?.shots, over),
            ...(D.takeons ? [line("Dribbles tried", p.takes), line("Dribbles won", p.past)] : []),
            known(line("Fouls", p.fouls), f?.fouls, over),
            ...(f?.tackles ? [line("Tackles won", p.tackles)] : []),
            ...(f?.cuts ? [line("Interceptions", p.cuts)] : []),
          ]),
      {
        label: "Expected goals",
        now: t.xg.toFixed(2),
        end: at90(m) ? t.xg.toFixed(2) : (t.xg - Math.log(1 - Math.min(0.99, t.goals ? p.again : p.score))).toFixed(2),
      },
      { label: "Yellow card", now: t.yellow ? "yes" : "no", end: yes(p.yellow, "yes") },
      { label: "Red card", now: t.red ? "yes" : "no", end: yes(p.red, "yes") },
      {
        label: "Minutes",
        now: String(Math.round(t.minutes)),
        end: p.state === "on" && !over ? "up to 90" : String(Math.round(t.minutes)),
      },
    ],
  };
};

/** A pitch with its markings and, under them, a smooth map or a dot for each shot. Drawn at the size it is shown. */
export const drawPitch = (
  c: HTMLCanvasElement,
  W: number,
  map: HTMLCanvasElement | null,
  dots?: { side: Side; goal: boolean; xg: number; x: number; y: number }[],
) => {
  const k = W / 105,
    H = Math.round(68 * k),
    r = Math.min(2, devicePixelRatio || 1);
  c.width = W * r;
  c.height = H * r;
  const g = c.getContext("2d")!;
  g.scale(r, r);
  g.fillStyle = "#14241b";
  g.fillRect(0, 0, W, H);
  if (map) {
    g.imageSmoothingQuality = "high";
    g.drawImage(map, 0, 0, W, H);
  }
  g.strokeStyle = "rgba(243,245,246,.62)";
  g.lineWidth = 1;
  g.strokeRect(0.5, 0.5, W - 1, H - 1);
  g.beginPath();
  g.moveTo(W / 2, 0);
  g.lineTo(W / 2, H);
  g.stroke();
  g.beginPath();
  g.arc(W / 2, H / 2, 9.15 * k, 0, 7);
  g.stroke();
  for (const s of [0, 1])
    for (const [d, h] of [
      [16.5, 40.32],
      [5.5, 18.32],
    ] as const)
      g.strokeRect(s ? W - d * k : 0, H / 2 - (h * k) / 2, d * k, h * k);
  for (const d of dots ?? []) {
    g.beginPath();
    g.arc(d.x * k, d.y * k, Math.max(2.5, W / 90) + Math.sqrt(d.xg) * (W / 34), 0, 7);
    g.fillStyle = TONES[d.side][2];
    g.fill();
    g.lineWidth = d.goal ? 2 : 1;
    g.strokeStyle = d.goal ? "#fcee0a" : "#0a0b0d";
    g.stroke();
  }
};
export const scaleKey = (list: readonly Side[]) =>
  `<p class="scale fine"><span>Few</span>${list.map((s) => `<i style="background:linear-gradient(90deg,${TONES[s].join(",")})"></i>`).join("")}<span>Many</span></p>`;

export function createFocus(
  D: any,
  L: Live,
  still: boolean,
  onMap: (rg: Uint8Array | null) => HTMLCanvasElement | null,
) {
  let subject: Subject = { kind: "player", side: "home", name: "" },
    who: Who = "player",
    touched = false,
    follow = true,
    tab: "forecast" | "heat" = "forecast",
    action: Action = "touch",
    key = "",
    minute = 0,
    drawn = -1,
    wrote = 0;
  const pane = $("#pane"),
    pick = $<HTMLSelectElement>("#subject");
  let playing: Subject = { kind: "club", side: "home" },
    cells: HTMLElement[] = [],
    said: string[] = [];
  /** Writes only what changed, so numbers tick without the panel being rebuilt. */
  const fill = (v: string[]) =>
    v.forEach((x, i) => {
      if (said[i] !== x && cells[i]) {
        said[i] = x;
        cells[i]!.textContent = x;
      }
    });
  const words = () => {
    const t = told(D, L, subject, minute);
    return {
      t,
      v: [
        ...t.big.flat(),
        ...(t.pair ?? []).flatMap((r) => [r[1], r[2]]),
        ...t.lines.flatMap((l) => [l.now ?? "", l.end, l.range ?? ""]),
      ],
    };
  };
  const numbers = () => {
    const { t, v } = words();
    fill(v);
    const n = t.big.length * 2;
    (t.pair ?? []).forEach((r, i) => {
      cells[n + i * 2]?.classList.toggle("up", r[3] > 1e-9);
      cells[n + i * 2 + 1]?.classList.toggle("up", r[3] < -1e-9);
    });
    const h = pane.querySelector("[data-head]");
    if (h) h.textContent = at90(minute) ? "Full time" : "By full time";
    state(t.state);
  };
  const state = (x?: string) => {
    const e = document.querySelector("#state");
    if (e && e.textContent !== (x ? `, ${x}` : "")) e.textContent = x ? `, ${x}` : "";
  };
  const layout = () => {
    const { t } = words(),
      c = `<span data-c></span>`;
    pane.innerHTML = `${t.big.length ? `<div class="three">${t.big.map(() => `<div><b data-c></b><span class="fine" data-c></span></div>`).join("")}</div>` : ""}${t.pair ? `<table class="versus"><thead><tr><th scope="col">${mark("home")}${esc(D.home.code)}</th><th data-head></th><th scope="col">${esc(D.away.code)}${mark("away")}</th></tr></thead><tbody>${t.pair.map((r) => `<tr><td data-c></td><th scope="row">${r[0]}</th><td data-c></td></tr>`).join("")}</tbody></table>` : ""}${t.lines.length ? `<table class="course"><thead><tr><td></td><th scope="col">So far</th><th scope="col" data-head></th></tr></thead><tbody>${t.lines.map((l) => `<tr><th scope="row">${l.label}</th><td data-c></td><td><b data-c></b>${c}</td></tr>`).join("")}</tbody></table>` : ""}<p class="fine">“By full time” is updated every minute from the score, the players on the pitch and the time left.${D.week?.includes?.("Championship") || D.league?.name === "Championship" ? " Dribbles are not published for the Championship: those rows are averages per position, at Premier League level." : ""}</p>`;
    if (t.pair)
      pane.querySelector(".fine")!.textContent =
        "Updated every minute from the score, the players on the pitch and the time left.";
    cells = [...pane.querySelectorAll<HTMLElement>("[data-c]")];
    said = [];
    numbers();
  };
  const mapped = () =>
    subject.kind === "both"
      ? L.paint(minute, action, "both")
      : L.paint(minute, action, subject.side, subject.kind === "player" ? subject.name : undefined);
  const mapNow = () => {
    const map = onMap(mapped()),
      one = subject.kind === "both" ? undefined : subject,
      name = one?.kind === "player" ? one.name : undefined,
      list: Side[] = one ? [one.side] : [...SIDES],
      when = at90(minute) ? "The whole match" : `First ${Math.max(1, Math.round(minute))} minutes`,
      shot = action === "shot";
    const said = list.map((s) => {
        const n = L.hits(minute, action, s, name);
        return shot ? `${n}, ${L.tally(minute, s, name).xg.toFixed(2)} xG` : String(n);
      }),
      c = pane.querySelector("canvas")!;
    drawPitch(
      c,
      Math.max(180, pane.clientWidth || 200),
      shot ? null : map,
      shot ? L.shots(minute, one?.side, name) : undefined,
    );
    c.setAttribute(
      "aria-label",
      `${when}: ${list.map((s, i) => `${D[s].short} ${said[i]} ${shot ? "" : "touches"}`).join("; ")}`,
    );
    fill([`${shot ? "Shots" : "Touches"}, ${when.toLowerCase()}`, ...said]);
  };
  const body = () => {
    if (tab === "forecast") {
      onMap(null);
      layout();
      return;
    }
    const list: Side[] = subject.kind === "both" ? [...SIDES] : [subject.side],
      shot = action === "shot";
    pane.innerHTML = `<div class="seg fill" role="group" aria-label="Kind of map"><button data-act="touch" aria-pressed="${!shot}">Touches</button><button data-act="shot" aria-pressed="${shot}">Shots</button></div><p class="expect" data-c></p><div class="map"><canvas role="img"></canvas></div>${shot ? "" : scaleKey(list)}<div class="caps">${list.map((s) => `<p class="cap"><span>${mark(s)}${esc(D[s].code)} attack ${s === "home" ? "right" : "left"}</span><b data-c></b></p>`).join("")}</div><p class="fine">${shot ? "A larger dot is a better chance. A yellow ring is a goal." : list.length > 1 ? "Each place has the colour of the side that has been there more." : "Partly drawn from how each position uses the pitch."}</p>`;
    cells = [...pane.querySelectorAll<HTMLElement>("[data-c]")];
    said = [];
    mapNow();
    pane.querySelectorAll<HTMLButtonElement>("[data-act]").forEach((b) =>
      b.addEventListener("click", () => {
        action = b.dataset.act as Action;
        body();
        $<HTMLButtonElement>(`[data-act="${action}"]`).focus();
      }),
    );
  };
  /** Called every frame; does something four times a second at most, and only when the match has moved on. */
  const tick = (m: number, stamp: number, now = false) => {
    if (!now && (stamp - wrote < 250 || m === minute)) return;
    const jump = Math.abs(m - minute) > 3;
    wrote = stamp;
    minute = m;
    if (tab === "forecast") return numbers();
    const n = L.count(m);
    if (n !== drawn || now || jump) {
      drawn = n;
      mapNow();
    }
  };
  const show = (s: Subject, force = false) => {
    const k = s.kind === "both" ? "both" : s.kind === "club" ? s.side : `${s.side}:${s.name}`;
    if (k === key && !force) return;
    const moved = key !== "";
    key = k;
    subject = s;
    document
      .querySelectorAll<HTMLElement>("[data-who]")
      .forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.who === who)));
    $(".pick").hidden = who !== "player";
    const id = $(".right .id");
    id.hidden = s.kind === "both";
    if (s.kind !== "both") {
      const club = D[s.side],
        face = $("#face"),
        pic = s.kind === "player" ? D.photos[s.name] : null,
        p = s.kind === "player" ? D.players[s.side].find((x: any) => x.player === s.name) : null,
        b = s.kind === "player" ? D.bodies[s.name] : null;
      face.className = `face${s.kind === "club" ? " crest" : ""}`;
      face.innerHTML =
        s.kind === "club"
          ? `<img src="${club.crest}" alt="" width="48" height="48">`
          : pic
            ? `<img src="${pic.src}" alt="${esc(s.name)}" width="48" height="56">`
            : `<span>${esc(initials(s.name))}</span>`;
      $("#who").textContent = s.kind === "club" ? club.name : s.name;
      $("#what").innerHTML =
        `${mark(s.side)}<span>${s.kind === "club" ? (s.side === "home" ? "At home" : "Away") : `${b?.number ? `No. ${b.number}, ` : ""}${esc((p?.position ?? "player").toLowerCase())}`}<span id="state"></span></span>`;
      $("#by").textContent = pic ? `Photo: ${pic.by}` : s.kind === "player" ? "No free photo of this player" : "";
      if (moved && !still && document.body.classList.contains("ready"))
        id.animate([{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0 0 0)" }], {
          duration: 320,
          easing: "cubic-bezier(.2,.9,.25,1)",
        });
    } else $("#by").textContent = "";
    body();
  };
  const setWho = (w: Who) => {
    who = w;
    if (w === "both") show({ kind: "both" }, true);
    else if (w === "player") show(pick.value === "play" ? playing : parse(pick.value), true);
    else show({ kind: "club", side: w }, true);
  };
  const parse = (v: string): Subject => {
    const i = v.indexOf(":");
    return { kind: "player", side: v.slice(0, i) as Side, name: v.slice(i + 1) };
  };
  const setTab = (t: "forecast" | "heat") => {
    tab = t;
    document
      .querySelectorAll("[data-tab]")
      .forEach((b) => b.setAttribute("aria-pressed", String((b as HTMLElement).dataset.tab === t)));
    $('[data-layer="heat"]')?.setAttribute("aria-pressed", String(t === "heat"));
    if (t === "heat" && !touched) setWho("both");
    else body();
  };
  pick.addEventListener("change", () => {
    touched = true;
    follow = pick.value === "play";
    setWho("player");
  });
  document.querySelectorAll<HTMLButtonElement>("[data-who]").forEach((b) =>
    b.addEventListener("click", () => {
      touched = true;
      setWho(b.dataset.who as Who);
    }),
  );
  document
    .querySelectorAll<HTMLButtonElement>("[data-tab]")
    .forEach((b) => b.addEventListener("click", () => setTab(b.dataset.tab as "forecast" | "heat")));
  return {
    /** The match says who matters now; shown only while the reader is following the ball. */
    playing: (side: Side, name: string) => {
      playing = { kind: "player", side, name };
      if (follow && who === "player") show(playing);
    },
    /** "both", "home", "away", "play", or "home:Name". */
    choose: (v: string) => {
      touched = true;
      if (v === "both" || v === "home" || v === "away") return setWho(v);
      pick.value = v;
      follow = v === "play";
      setWho("player");
    },
    tick,
    setTab,
    tab: () => tab,
    name: () => (subject.kind === "player" ? subject.name : ""),
    act: (a: Action) => {
      action = a;
      body();
    },
    refresh: () => show(subject, true),
  };
}

/** Small pieces every screen shares: rolling numbers, panels, faces, the player sheet. */
import type { Photo, PlayerForecast, Range } from "../../../contracts/forecast.ts";
import { club, crestUrl, type ClubData } from "../lib/data.ts";
import { small } from "../lib/sections.ts";
import type { Rated } from "../../ratings.ts";
import { colour } from "../lib/colours.ts";
import { cutout } from "../lib/cutout.ts";
import { h, reduced } from "../lib/dom.ts";
import { chance, day, exact, initials, num, range, waysOf, wide } from "../lib/format.ts";

/** What a score or a chance is: it happened, the model expects it, or it is one example. The same three words on every page. */
export const KIND = { real: "Real result", forecast: "Forecast", simulated: "Simulated" } as const;
export const tag = (kind: keyof typeof KIND) => h("span", { class: `kind ${kind}` }, KIND[kind]);

/** A number whose digits roll to the new value. Only transforms move; the text node changes when the value does. */
export class Roll {
  el = h("span", { class: "roll" });
  private said = h("span", { class: "sr" });
  private face = h("span", { class: "reels", "aria-hidden": "true" });
  private now = "";
  private shape = "";
  constructor(v = "") {
    this.el.append(this.said, this.face);
    if (v) this.set(v);
  }
  set(v: string) {
    if (v === this.now) return;
    this.now = v;
    this.said.textContent = v;
    const shape = v.replace(/\d/g, "0");
    if (shape !== this.shape) {
      this.shape = shape;
      this.face.replaceChildren(
        ...[...v].map((c) =>
          /\d/.test(c)
            ? h(
                "span",
                { class: "reel" },
                h("i", { style: `transform:translateY(${-+c}em)` }, ...[..."0123456789"].map((d) => h("b", null, d))),
              )
            : h("span", null, c),
        ),
      );
      return;
    }
    [...v].forEach((c, i) => {
      if (/\d/.test(c))
        ((this.face.children[i] as HTMLElement).firstElementChild as HTMLElement).style.transform =
          `translateY(${-+c}em)`;
    });
  }
}
/** One chance: number first, what it is, a plain word, then a bar on the one 0 to 100% scale every bar uses. */
export const quote = (
  value: string,
  label: string,
  word: string,
  bar: number | undefined | null,
  /** How far it is from the base, in Live. */ gap: Node | null = null,
  /** The whole sentence, where there is one. */ tip?: string,
) =>
  h(
    "div",
    { class: "ranked" },
    h(
      "div",
      { "data-tip": tip ?? (bar && word ? `${label}: ${exact(bar)}, ${word}` : `${label}: ${value}`) },
      h("span", null, label),
      h("i", { style: `--v:${((bar ?? 0) * 100).toFixed(2)}%` }),
      h("b", null, value, gap),
    ),
  );
/** A chart piece from docs/design/night/ink.ts, as an element. */
export const drawn = (markup: string) => {
  const t = document.createElement("template");
  t.innerHTML = markup;
  return t.content.firstElementChild as HTMLElement;
};
/** One question asked twice, of this season and of the forecast: two dots on one line, the gap is the message. */
export const twice = (label: string, now: [number, string], then: [number, string]) => {
  const [a, b] = [now[0], then[0]].map((v) => Math.min(1, Math.max(0, v))) as [number, number],
    /* a dot is 10 px wide and stays on its line at 0 and at 100% */ at = (v: number) =>
      `calc(5px + (100% - 10px) * ${v.toFixed(4)})`;
  return h(
    "div",
    { "data-tip": `${label}. This season: ${now[1]}. Forecast: ${then[1]}` },
    h("span", null, label),
    h("b", null, now[1]),
    h("b", { class: "was" }, then[1]),
    h(
      "p",
      { style: `--a:${at(Math.min(a, b))};--b:${at(Math.max(a, b))}`, "aria-hidden": "true" },
      h("u"),
      h("i", { class: "then", style: `left:${at(b)}` }),
      h("i", { class: "now", "data-jal-layer": "", style: `left:${at(a)}` }),
    ),
  );
};
/** A range on a fixed scale: the block is the middle half, the tick the average. */
export const span = (r: Range, lo: number, hi: number) => {
  const x = (v: number) => `${(Math.min(1, Math.max(0, (v - lo) / (hi - lo))) * 100).toFixed(1)}%`;
  return h(
    "span",
    { class: "span", "aria-hidden": "true" },
    h("i", { style: `left:${x(r.p25)};width:calc(${x(r.p75)} - ${x(r.p25)})` }),
    h("u", { style: `left:${x(r.mean)}` }),
  );
};
/** A row of choices where exactly one is on. */
/** The way between the league tables and the play-offs, on both pages: the play-offs have no place of their own in the menu. */
export const NOW = "/tables?table=now";
export const twin = (on: typeof NOW | "/tables" | "/play-offs") =>
  h(
    "nav",
    { class: "seg twin", "aria-label": "Tables" },
    (
      [
        [NOW, "Table now"],
        ["/tables", "End of season"],
        ["/play-offs", "Play-offs"],
      ] as const
    ).map(([href, label]) => h("a", { href, ...(href === on ? { "aria-current": "page" } : {}) }, label)),
  );
export function seg<T extends string>(label: string, items: [T, string][], on: T, pick: (v: T) => void): HTMLElement {
  const el = h(
    "div",
    { class: "seg", role: "radiogroup", "aria-label": label },
    items.map(([v, t]) =>
      h(
        "button",
        {
          type: "button",
          role: "radio",
          "aria-checked": String(v === on),
          onclick: (e: Event) => {
            el.querySelectorAll("button").forEach((b) => b.setAttribute("aria-checked", String(b === e.currentTarget)));
            pick(v);
          },
        },
        t,
      ),
    ),
  );
  return el;
}
/** Opens panels with a wipe out of their cut corner, 40 ms apart. */
export function wipe(els: Element[]) {
  if (reduced.matches) return;
  els.forEach((el, i) => {
    (el as HTMLElement).style.setProperty("--d", `${i * 40}ms`);
    el.classList.remove("wipe");
    void (el as HTMLElement).offsetWidth;
    el.classList.add("wipe");
  });
}
/** One slice slips sideways for 160 ms. Used for a goal and for a new club, nowhere else. */
export function slip(el: HTMLElement) {
  if (reduced.matches) return;
  el.dataset.v = el.textContent ?? "";
  el.classList.remove("slip");
  void el.offsetWidth;
  el.classList.add("slip");
  setTimeout(() => el.classList.remove("slip"), 170);
}

export function crest(slug: string, size = 28) {
  const i = h("img", {
    class: "crest",
    src: "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
    alt: "",
    width: size,
    height: size,
    decoding: "async",
  }) as HTMLImageElement;
  void cutout(slug).then(
    (u) => {
      i.src = u;
    },
    () => {
      i.src = crestUrl(slug);
    },
  );
  return i;
}
/** A photo when a licensed one exists, otherwise initials on the club's colour, in the same frame. */
export function face(name: string, slug: string, photo: Photo | undefined, cls = "face", alt = ""): HTMLElement {
  const c = colour(slug);
  if (!photo?.file)
    return h(
      "span",
      { class: `${cls} blank`, style: `background:${c.field};color:${c.ink}`, "aria-hidden": "true" },
      initials(name),
    );
  const src = `/photos/small/${small(photo.file)}`;
  return h(
    "span",
    { class: cls, style: `background:${c.field}` },
    h("img", {
      src,
      alt,
      width: 56,
      height: 64,
      loading: "lazy",
      decoding: "async",
      onerror: (e: Event) => {
        const s = (e.target as HTMLElement).parentElement!;
        s.classList.add("blank");
        s.style.color = c.ink;
        s.replaceChildren(initials(name));
      },
    }),
  );
}
export const photoOf = (list: Photo[], name: string, slug: string) =>
  list.find((p) => p.player === name && p.club === slug);
/** A chance with the figure behind it one hover, tap or focus away. */
export function p(v: number | undefined | null) {
  return h("span", v == null ? null : { "data-tip": exact(v) }, chance(v));
}
export const row = (label: string, value: Node | string, extra?: string) =>
  h("div", { class: "kv" }, h("dt", null, label), h("dd", null, value, extra ? h("small", null, extra) : null));

export const SCALE = "Ratings are this project's own 0 to 10 scale; an average match is 6.5.";
let dialog: HTMLDialogElement | null = null;
export type SheetInput = {
  name: string;
  slug: string;
  photo?: Photo | undefined;
  /** His club's next match, when the forecast has one. */ next?: ClubData["next"];
  season?: (PlayerForecast & { rated?: Rated | null; best?: number | null }) | undefined;
  missing?: string[];
};
export function openPlayer(s: SheetInput) {
  dialog?.remove();
  const c = club(s.slug),
    m = s.next?.men.find((x) => x.player === s.name),
    f = s.season,
    ph = s.photo;
  /** The average, and under it what nine matches in ten lie between. Nothing when it hardly ever happens. */
  const usual = (label: string, r: { mean: number; p05: number; p95: number } | null | undefined, d = 1) =>
    r && r.mean >= 0.05 ? row(label, r.mean.toFixed(d), `${r.p05.toFixed(0)} to ${r.p95.toFixed(0)}`) : null;
  const taken =
    m?.takes &&
    [
      ["Corners", m.takes.corners],
      ["Direct free kicks", m.takes.direct_free_kicks],
      ["Penalties", m.takes.penalties],
    ].filter((x): x is [string, number] => (x[1] as number) >= 0.005);
  const close = h("button", { class: "btn", type: "button", onclick: () => dialog?.close() }, "Close");
  dialog = h(
    "dialog",
    { class: "player", "aria-labelledby": "pname" },
    h(
      "div",
      { class: "phead" },
      face(s.name, s.slug, ph, "face big", ph?.file ? `${s.name}` : ""),
      h(
        "div",
        null,
        h("h2", { id: "pname" }, s.name),
        h(
          "p",
          { class: "dim" },
          crest(s.slug, 22),
          `${c.name}${(m?.position ?? f?.position) ? `, ${(m?.position ?? f?.position)!.toLowerCase()}` : ""}`,
        ),
        close,
      ),
    ),
    f
      ? h(
          "section",
          null,
          h("h3", null, "This season"),
          f.rated
            ? [
                h(
                  "div",
                  { class: "ratebox" },
                  h("strong", null, f.rated[0].toFixed(1)),
                  h(
                    "p",
                    null,
                    `Predicted rating, averaged over the matches his club has left. Nine in ten of his matches lie between ${f.rated[1].toFixed(1)} and ${f.rated[2].toFixed(1)}; ${chance(f.rated[4])} are rated 7 or better.`,
                  ),
                ),
                h("p", { class: "fine" }, SCALE),
              ]
            : null,
          h(
            "dl",
            null,
            f.best != null ? row("Player of the season", p(f.best)) : null,
            row("Goals so far", num(f.goals)),
            row("Final goals", range(f.final_goals), wide(f.final_goals)),
            row("Assists so far", num(f.assists)),
            row(
              "Final assists",
              f.final_assists ? range(f.final_assists) : "not available",
              f.final_assists ? wide(f.final_assists) : undefined,
            ),
            row("Top scorer", p(f.top_scorer.p)),
            row("Most assists", f.top_assist ? p(f.top_assist.p) : "not available"),
            row("Minutes", num(f.minutes)),
          ),
        )
      : null,
    m && s.next
      ? h(
          "section",
          null,
          h("h3", null, `Next match: ${club(s.next.against).name}, ${s.next.side}`),
          h(
            "p",
            { class: "coming" },
            h("span", null, day(s.next.kickoff_utc)),
            h("a", { class: "btn", href: `/match/${s.next.id}` }, "See the match"),
          ),
          m.rating
            ? h(
                "div",
                { class: "ratebox" },
                h("strong", null, m.rating.mean.toFixed(1)),
                h(
                  "p",
                  null,
                  `Predicted rating in this match. Nine times in ten it lies between ${wide(m.rating, "", 1).replace(" to ", " and ")}.`,
                ),
              )
            : null,
          h(
            "dl",
            null,
            m.starts != null ? row("Starts", p(m.starts)) : null,
            m.plays != null ? row("Plays", p(m.plays)) : null,
            row("Scores", p(m.score)),
            row("Scores twice", p(m.score_twice)),
            row("Assists", p(m.assist)),
            row("Booked", p(m.yellow_card)),
            row(
              "Sent off",
              p(m.red_card),
              m.second_yellow != null && m.straight_red != null
                ? `second yellow ${chance(m.second_yellow)}, straight red ${chance(m.straight_red)}`
                : undefined,
            ),
            m.best_player != null ? row("Best on the pitch", p(m.best_player)) : null,
          ),
          h("h3", null, "If he plays"),
          h("p", { class: "fine" }, "The average, and what nine matches in ten lie between."),
          h(
            "dl",
            { class: "usual" },
            usual("Minutes", m.minutes, 0),
            usual("Saves", m.saves),
            usual("Shots", m.shots),
            usual("Shots on target", m.shots_on_target),
            usual("Headed shots", m.headed_shots),
            usual("Dribbles tried", m.tries?.tried),
            usual("Dribbles won", m.tries?.won),
            usual("Tackles won", m.tackles_won),
            usual("Interceptions", m.interceptions),
            usual("Crosses", m.crosses),
            usual("Fouls", m.fouls),
            usual("Fouled", m.fouled),
            usual("Offsides", m.offsides),
          ),
          !m.shots && !m.saves
            ? h(
                "p",
                { class: "fine" },
                c.competition === "Championship"
                  ? "Shots, tackles and fouls of single players are not available for the Championship."
                  : "There is no record of his shots, tackles and fouls yet.",
              )
            : null,
          m.scores_by && m.score >= 0.0005
            ? [
                h("h3", null, "How he scores"),
                h(
                  "dl",
                  null,
                  waysOf(m.scores_by)
                    .slice(0, 5)
                    .map(([label, v]) => row(label, p(v))),
                ),
              ]
            : null,
          taken?.length
            ? [
                h("h3", null, "His share of the set pieces"),
                h(
                  "dl",
                  null,
                  taken.map(([label, v]) => row(label, p(v))),
                  m.assist_from_set_piece != null
                    ? row("Assist from a corner or free kick", p(m.assist_from_set_piece))
                    : null,
                ),
              ]
            : null,
        )
      : null,
    s.missing?.length ? h("p", { class: "fine" }, s.missing.join(" ")) : null,
    h(
      "p",
      { class: "fine credit" },
      ph?.file
        ? [
            "Photo: ",
            ph.source_url
              ? h("a", { href: ph.source_url, target: "_blank", rel: "noreferrer" }, ph.author ?? "unknown author")
              : (ph.author ?? "unknown author"),
            ", ",
            ph.license_url
              ? h("a", { href: ph.license_url, target: "_blank", rel: "noreferrer" }, ph.license ?? "licence")
              : (ph.license ?? ""),
            ", Wikimedia Commons. Cropped by the page.",
          ]
        : "No freely licensed photo of this player was found.",
    ),
  );
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) dialog!.close();
  });
  dialog.addEventListener("close", () => {
    dialog?.remove();
    dialog = null;
  });
  document.body.append(dialog);
  dialog.showModal();
}

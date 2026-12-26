/** Every kind of page: its name, its line for search engines and link previews, and the still image behind it. The server and the pages both read this. */
export const NAME = "Premier League and Championship 2026/27";
export type Section = { title: string; about: string; /** The still that stands before 3D starts, "" for the lists that have none. */ still: "" | "season" | "ground" | "match" };
export const SECTIONS: Record<string, Section> = {
  "": { title: "Season forecast", about: "Who wins the league, who goes up and who goes down: the chances of all 44 clubs, from {n} simulated seasons.", still: "season" },
  "season/walk": { title: "Match by match", about: "One possible season, day by day: every result, every scorer, and how the chances move. It is one season out of many, not the forecast.", still: "ground" },
  "season/end": { title: "How one season ends", about: "The final tables, the play-offs and the top scorers of one possible season. It is one season out of many, not the forecast.", still: "ground" },
  tables: { title: "Predicted tables", about: "Expected points, likely places, and the chance of the title, the top four, promotion and relegation for every club in both leagues.", still: "" },
  "play-offs": { title: "Championship play-offs", about: "Who reaches the Championship play-offs, who meets whom, and how likely each score is.", still: "ground" },
  fixtures: { title: "Fixtures", about: "Every match left in both leagues, with the chance of a home win, a draw and an away win, and the likeliest score.", still: "" },
  match: { title: "Match", about: "One match, before it is played: the chances, the likeliest scores, the players to watch, and one possible match in 3D.", still: "match" },
  club: { title: "Clubs", about: "All 44 clubs of the Premier League and the Championship: likely final places, squads, and the matches still to come.", still: "ground" },
  awards: { title: "Season awards", about: "Who is likely to win the Premier League's season awards, and what each chance rests on.", still: "ground" },
  credits: { title: "Sources and credits", about: "The people whose data, photographs, recordings and tools this forecast is built on, with their licences.", still: "" },
  record: { title: "Track record", about: "What the forecast said before each match, and what happened.", still: "" },
};
/** The address the site is known by, whoever serves it. */
export const HOME = "https://pl.adefebrian.com";
/** The title of a page, always with the leagues and the season behind it. */
export const titled = (what: string) => `${what}: ${NAME}`;
/** Names the page that is open now: its title, and the address search engines should file it under. */
export function entitle(what: string, path: string) {
  document.title = titled(what); let own = document.querySelector<HTMLLinkElement>('link[rel="canonical"]'); if (!own) { own = document.createElement("link"); own.rel = "canonical"; document.head.append(own); } own.href = HOME + path;
}
/** The six awards, in the order they are listed. */
export const AWARD = { "golden-boot": "Top scorer", playmaker: "Most assists", "golden-glove": "Clean sheets", "player-of-the-season": "Player of the season", "young-player-of-the-season": "Young player of the season", "manager-of-the-season": "Manager of the season" } as const;
/** The name of the small copy of a photo. */
export const small = (file: string) => `${file.split("/").pop()!.replace(/\.\w+$/, "")}.jpg`;

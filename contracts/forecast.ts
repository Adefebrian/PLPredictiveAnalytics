/**
 * The one contract between the forecasting engine and every interface.
 * Producers: scripts/baseline (v0) and engine/ (the real model).
 * Consumers: prototype/ and, later, the web app.
 *
 * Files, all under data/forecast/<model>/:
 *   season.json      SeasonForecast
 *   fixtures.json    FixtureForecast[]   every match of the season, played or not
 *   players.json     PlayerForecast[]    every squad player, however unlikely
 *   bracket.json     Bracket             Championship play-offs
 *   timelines.json   MatchTimeline[]     sampled matches that drive the 3D view
 *   squads.json      Squad[]
 *   heatmaps.json    Heatmap[]
 *   reports.json     MatchReport[]       full-time style report for every match still to play
 *   journeys.json    Journey[]           whole simulated seasons to walk through match by match (from v2)
 *
 * Shared by every model: data/photos.json  Photo[]
 *
 * Clubs are referenced by `slug` from data/clubs.json.
 */

export type Competition = "Premier League" | "Championship";

/**
 * A probability that never hides a small chance behind "0%".
 * - `possible: false` means arithmetic rules it out (not merely "never sampled").
 * - `lo`/`hi` is a 95% interval for simulation error. When an event was never
 *   sampled, `p` is 0, `hi` is the rule-of-three bound, and `possible` is true:
 *   show "less than hi", never "0%".
 */
export type Prob = { p: number; lo: number; hi: number; possible: boolean };

export type Quantiles = { p05: number; p25: number; p50: number; p75: number; p95: number };

export type SeasonForecast = {
  model: string;
  generated_at: string;
  /** Last match day included in the fit. */
  data_through: string;
  simulations: number;
  /** What this model does not account for, in plain words, shown in the UI. */
  limits: string[];
  clubs: ClubForecast[];
};

export type ClubForecast = {
  slug: string;
  competition: Competition;
  now: {
    position: number;
    played: number;
    won: number;
    drawn: number;
    lost: number;
    goals_for: number;
    goals_against: number;
    /** After deductions. */
    points: number;
    points_deducted: number;
  };
  strength: { attack: number; defence: number };
  points: Quantiles & { mean: number; min_possible: number; max_possible: number };
  /** Index 0 is first place. Sums to 1. */
  positions: number[];
  events: {
    /** Premier League title or Championship title. */
    title: Prob;
    top4?: Prob;
    top6?: Prob;
    /** Championship only. */
    automatic_promotion?: Prob;
    playoffs?: Prob;
    playoff_winner?: Prob;
    promotion?: Prob;
    relegation: Prob;
  };
  /** Points after each remaining matchweek, for the fan chart. */
  trajectory: ({ matchweek: number; mean: number } & Quantiles)[];
};

export type PlayerChance = {
  player: string;
  club: string;
  /** Chance of at least one goal, at least one assist, and either, in this match. */
  score: number;
  assist: number;
  involved: number;
  /**
   * How much the club's expected points in this match fall when the player is
   * replaced by an average squad alternative. Absent when the model cannot tell.
   */
  impact?: number;
};

export type Range = Quantiles & { mean: number };

/** The moment a shot comes from. The free kick here is one struck straight at goal. */
export type Origin =
  "open play" | "corner" | "free kick cross" | "direct free kick" | "penalty" | "throw-in" | "counter attack";
/** What strikes the ball. */
export type Contact = "right foot" | "left foot" | "header" | "other";
/** How it is struck. "overhead kick" is the bicycle kick. */
export type Technique = "normal" | "half volley" | "volley" | "overhead kick" | "diving header" | "lob" | "backheel";
export type SideStats = {
  /** Percent of the ball. */
  possession: Range;
  shots: Range;
  shots_on_target: Range;
  corners: Range;
  /** Free kicks won, and how many of them are close enough to be struck at goal. Absent without records. */
  free_kicks?: Range;
  direct_free_kick_shots?: Range;
  headed_shots?: Range;
  /** Chance of at least one penalty given to this side, and of scoring at least one. */
  penalty_won?: number;
  penalty_scored?: number;
  /** Times this side is caught offside, and the chance that at least one of its goals is struck off, for any reason. */
  offsides?: Range;
  goal_struck_off?: number;
  /** Chance of at least one decision being changed by the video assistant in favour of this side. */
  var_for?: number;
  fouls: Range;
  yellow_cards: Range;
  /** Chance of at least one red card. */
  /** Chance that the side has at least one man sent off. Its men's own chances add up to about 3% more: two can go in one match. */
  red_card: number;
  /** Chance of 0, 1, 2, ... yellow cards for this side; the last entry is "that many or more". Sums to 1. */
  yellow_card_counts?: number[];
  passes?: Range;
  saves?: Range;
};

/** Every formation the club might use, likeliest first. Sums to 1. */
export type FormationChance = { formation: string; p: number };

export type FixtureForecast = {
  id: string;
  competition: Competition;
  matchweek: number;
  kickoff_utc: string;
  home: string;
  away: string;
  ground: string;
  status: "played" | "scheduled";
  score?: { home: number; away: number };
  /** Present for scheduled matches only. */
  forecast?: {
    home: number;
    draw: number;
    away: number;
    expected_goals: { home: number; away: number };
    /**
     * grid[h][a] for 0..7 goals each; 7 means seven or more. Sums to 1.
     * Over and under goals are sums of this grid. In the Championship those for 2.5 goals have been about a third too
     * far from the average (slope 0.67 [0.41, 0.92]): about two points for an ordinary match, four for an extreme one.
     * This season more goals fall there than forecast: +0.24 a match [+0.05, +0.43]. Say so beside them.
     */
    grid: number[][];
    likeliest: { home: number; away: number; p: number };
    stats: { home: SideStats; away: SideStats };
    /** Empty when no real formation record exists for the club. */
    formations: { home: FormationChance[]; away: FormationChance[] };
    /** Every squad player with a non-zero chance, sorted by `involved`. */
    players: PlayerChance[];
    /** Swing in each club event between a home win and an away win. */
    leverage?: { club: string; event: string; swing: number }[];
  };
};

export type PlayerForecast = {
  player: string;
  club: string;
  competition: Competition;
  position?: string;
  minutes?: number;
  goals: number;
  /** Absent for the Championship: no trustworthy assist record is available. */
  assists?: number;
  xg?: number;
  xa?: number;
  final_goals: Quantiles & { mean: number };
  final_assists?: Quantiles & { mean: number };
  /** Outright or shared top of the list. */
  top_scorer: Prob;
  top_assist?: Prob;
};

export type BracketTie = {
  id: "eliminator-5v8" | "eliminator-6v7" | "semi-3" | "semi-4" | "final";
  /** Who fills each side, across all simulated seasons. */
  sides: [BracketSide[], BracketSide[]];
  /**
   * One complete, internally consistent bracket: the simulated season whose
   * eight clubs and results are the most representative. Winners line up from
   * round to round.
   */
  example: {
    home: string;
    away: string;
    legs: { home: string; away: string; score: { home: number; away: number } }[];
    decided_by: "90 minutes" | "extra time" | "penalties";
    winner: string;
  };
};
export type BracketSide = { club: string; reach: number; win: number };

export type Bracket = {
  season: string;
  ties: BracketTie[];
  /** The three clubs that go up, and how often each combination happens. */
  promoted_trios: { clubs: string[]; p: number }[];
  relegated_trios: { competition: Competition; clubs: string[]; p: number }[];
};

/** Pitch coordinates in metres: x 0..105 toward the opponent goal, y 0..68. */
export type MatchEvent = {
  /** Match clock in minutes, fractional. */
  t: number;
  side: "home" | "away";
  /** "red" follows a second "yellow" for the same player, or comes straight: see `card`. */
  type: "shot" | "goal" | "save" | "yellow" | "red" | "corner" | "free kick" | "penalty" | "offside" | "var";
  player: string;
  assist?: string;
  /** Goals only: `player` belongs to the other side and put it into his own net. It counts in the score and for no scorer. */
  own_goal?: boolean;
  /** Shots and goals only: where the chance came from and how it was struck. */
  origin?: Origin;
  contact?: Contact;
  technique?: Technique;
  /** Red cards only. */
  card?: "second yellow" | "straight red";
  /** Offside only: the ball had been put in the net, so a goal is struck off. Such a goal is never part of the score. */
  goal_struck_off?: boolean;
  /** VAR only: what was looked at and what came of it. The final decision is already in the other events and in the score. */
  check?: "goal" | "penalty" | "red card";
  decision?:
    | "stands"
    | "goal struck off"
    | "goal given"
    | "penalty given"
    | "penalty taken back"
    | "red card given"
    | "red card taken back";
  reason?: "offside" | "handball" | "foul" | "ball out of play";
  /** Player fouled, for cards and free kicks. */
  victim?: string;
  xg?: number;
  x?: number;
  y?: number;
};

export type MatchTimeline = {
  fixture_id: string;
  seed: number;
  score: { home: number; away: number };
  events: MatchEvent[];
  /** Live probabilities through the match, one point per minute. */
  win_probability: { t: number; home: number; draw: number; away: number }[];
  /** Who plays in this draw, and from when until when in minutes. Everyone named in `events` is on the pitch at that minute. */
  lineups?: { home: Spell[]; away: Spell[] };
  /** The formation each side was drawn with, together with its eleven. */
  formations?: { home: string; away: string };
  /** Changes in order. At most five men in three windows; half-time (t = 45) is not a window. */
  subs?: { home: Sub[]; away: Sub[] };
};

/** One substitution, agreeing with `lineups`. */
export type Sub = { t: number; off: string; on: string; reason: "tactical" | "injury" };
/** One man's time on the pitch: `on` is 0 for a starter, `off` is 90 unless he was replaced or sent off. */
export type Spell = {
  player: string;
  position: string;
  on: number;
  off: number;
  /** His rating in this drawn match, 1 to 10, from what he does in it plus a drawn part no count can see. */
  rating?: number;
  /** What the rating was built from, besides the goals, assists, shots and saves in `events`. Both sides' lists
   * agree: fouls by one side are the times the other side was fouled. In the Championship tackles, interceptions
   * and crosses come from the average of his position, because nobody records them per man there. */
  fouls?: number;
  fouled?: number;
  tackles_won?: number;
  interceptions?: number;
  crosses?: number;
  saves?: number;
};

export type Squad = {
  club: string;
  /** Most-used eleven this season, goalkeeper first. */
  eleven: { player: string; position: string }[];
};

/**
 * Where actions are expected on the pitch. cells[row][col], attacking left to
 * right, each a probability; the whole grid sums to 1.
 */
export type Heatmap = {
  subject: { kind: "role" | "club" | "player"; id: string };
  action: "touch" | "shot";
  cols: number;
  rows: number;
  cells: number[][];
  /** What real record the grid was learned from. Shown to the reader. */
  basis: string;
  sample: number;
};

/**
 * A match that has not been played, told as completely as one that has.
 * Every figure is a forecast: a chance, or a range. Only `example` in a
 * MatchTimeline reads like a finished match, and it is labelled as one draw.
 */
export type MatchReport = {
  fixture_id: string;
  /** Likeliest score at the break, with its chance. */
  half_time: { home: number; away: number; p: number };
  /** Chance of each half-time / full-time pair, keyed "home/draw" and so on. Sums to 1. */
  half_time_full_time: Record<string, number>;
  /** Expected goals in each 15-minute band: 0-15 up to 75-90, stoppage time in the last. */
  goal_bands: { home: number[]; away: number[] };
  first_goal: { home: number; away: number; none: number };
  both_score: number;
  clean_sheet: { home: number; away: number };
  /** Chance of at least 1, 2, 3, ... 7 goals in the match. For the Championship see the note at `grid`. */
  total_goals_at_least: number[];
  home: TeamSheet;
  away: TeamSheet;
};

export type TeamSheet = {
  /** Absent when no real record exists. */
  formation?: FormationChance;
  /** Every squad player, probable starters first. Nobody is left out. */
  players: ReportPlayer[];
  /** Why players or figures are missing, in plain words. Empty when complete. */
  missing: string[];
  /** Where this side should be given free kicks, what comes of them, and who takes dead balls. */
  dead_balls?: DeadBalls;
};

/**
 * One player's line in the report. A field is absent when no trustworthy
 * record supports it: absent means "not available", never zero.
 */
export type ReportPlayer = {
  player: string;
  position?: string;
  /** Chance of starting, and of playing at all. Absent without line-up records. */
  starts?: number;
  plays?: number;
  /** Chance that he comes on as a substitute, and that he starts and is then replaced. */
  comes_on?: number;
  taken_off?: number;
  /** Minute he goes off when he starts and is replaced; 45 is half-time. */
  off_minute?: Range;
  /** All ranges below are for a match in which the player plays. */
  minutes?: Range;
  /**
   * This project's own 0-10 rating, average player-match 6.5. Built from
   * predicted actions; never copied from, or presented as, another provider's.
   */
  rating?: Range;
  /** Chances over the whole match, already counting the chance of not playing. */
  score: number;
  score_twice: number;
  assist: number;
  yellow_card: number;
  red_card: number;
  /** The two ways to be sent off. They add up to red_card. */
  second_yellow?: number;
  straight_red?: number;
  /**
   * Chance of scoring at least once in this way. Every way is present for every
   * player who can score at all, however small; none is ever zero.
   */
  scores_by?: {
    open_play: number;
    corner: number;
    free_kick_cross: number;
    direct_free_kick: number;
    penalty: number;
    header: number;
    overhead_kick: number;
    volley: number;
    outside_box: number;
  };
  /** Share of his side's corners, direct free kicks and penalties he takes while on the pitch. */
  takes?: { corners: number; direct_free_kicks: number; penalties: number };
  /** Chance of an assist from a corner or a free kick. */
  assist_from_set_piece?: number;
  headed_shots?: Range;
  /** Highest-rated player on the pitch. Sums to 1 over both teams when present. */
  best_player?: number;
  shots?: Range;
  shots_on_target?: Range;
  tackles_won?: Range;
  interceptions?: Range;
  fouls?: Range;
  fouled?: Range;
  /** Times he is caught offside. */
  offsides?: Range;
  crosses?: Range;
  saves?: Range;
};

/**
 * A real photograph under a free licence, or an honest gap. `file` is absent
 * when no licensed photo of this exact person was found; show initials then.
 */
export type Photo = {
  player: string;
  club: string;
  file?: string;
  author?: string;
  license?: string;
  license_url?: string;
  source_url?: string;
  /** How the person was matched to the photo. */
  matched_by?: "club article link" | "transfermarkt id" | "name and birth date" | "name and club";
};

/**
 * One complete simulated season, told in order, so a reader can walk from the
 * next match to the last one. It is one possible season, never the forecast:
 * the interface says so wherever it is shown.
 *
 * The first journey is the most representative of all simulated seasons (its
 * final tables sit closest to the average); the others show the spread.
 */
export type Journey = {
  id: number;
  seed: number;
  /** Share of simulated seasons that are less ordinary than this one, 0..1. */
  typical: number;
  /** Result of every match still to play, in the order they are played. */
  results: { fixture_id: string; home: number; away: number }[];
  /**
   * What the model says after each day of matches in this season, computed from
   * the state of that day. `day` 0 is today, before anything is played.
   */
  days: {
    day: number;
    /** Date of the matches just played, YYYY-MM-DD. */
    date: string;
    /** How many entries of `results` are played by the end of this day. */
    played: number;
    clubs: Record<string, JourneyClub>;
  }[];
  /** Play-off ties of this season, first round to final. */
  playoffs: BracketTie["example"][];
  /** Clubs that go up, go down, and win each league in this season. */
  outcome: { champion: Record<Competition, string>; relegated: Record<Competition, string[]>; promoted: string[] };
  /** Goals and assists of the leading players when this season ends. */
  top_scorers: { player: string; club: string; competition: Competition; goals: number }[];
  top_assists: { player: string; club: string; competition: Competition; assists: number }[];
};
export type JourneyClub = {
  position: number;
  points: number;
  goals_for: number;
  goals_against: number;
  /** Chances from this day on. Zero only when arithmetic rules the event out. */
  title: number;
  relegation: number;
  top4?: number;
  promotion?: number;
  /** Expected final points from this day on. */
  points_mean: number;
};

/**
 * The season awards the Premier League really gives (awards.json, optional).
 * Three are counted on the pitch, three are voted. A voted award can only be
 * forecast from how past votes followed the numbers, so `kind` is always shown.
 */
export type Award = {
  id:
    | "golden-boot"
    | "playmaker"
    | "golden-glove"
    | "player-of-the-season"
    | "young-player-of-the-season"
    | "manager-of-the-season";
  competition: "premier-league";
  kind: "counted" | "voted";
  /** What decides it, in plain words. */
  rule: string;
  /** What the chances were learned from, and how many past seasons. Shown to the reader. */
  basis: string;
  past_seasons: number;
  /** Everyone who can still win, likeliest first. Nobody is dropped and no chance is zero. */
  candidates: {
    name: string;
    club: string;
    /** Chance of winning, shared awards counted for each winner. */
    p: number;
    /** The figure that decides or drives it, now and at the end: goals, assists, clean sheets, or average rating. */
    measure: string;
    now?: number;
    final?: Range;
    /** The figures behind the chance, strongest first, for the reader. */
    because?: { label: string; value: string }[];
  }[];
};

/** Zones in metres, attacking toward x = 105. Together they cover the last 45 metres; every zone is listed, however rare. */
export type DeadBalls = {
  free_kicks: {
    x0: number;
    x1: number;
    y0: number;
    y1: number;
    /** Expected in this match. */ expected: number;
    /** Of one given here: struck at goal, swung in, played short. Sums to 1. */ direct: number;
    cross: number;
    short: number;
    /** Of one struck at goal from here: scored. */ goal: number;
  }[];
  /** Metres from the goal of a free kick struck at goal. */
  distance: Quantiles;
  /** Everyone who might take it, likeliest first; for each kind the chances sum to 1. */
  takers: { kind: "penalty" | "direct free kick" | "free kick cross" | "corner"; player: string; p: number }[];
};

/** Whether a man can play, match by match to the end of the season. Written to availability.json. */
export type Availability = {
  player: string;
  club: string;
  competition: Competition;
  position?: string;
  /** From league matches: in the last squad seen, missing from it, or not known. */
  status: "playing" | "missing" | "unknown";
  /** League matches missed in a row up to the last one played. */
  missed: number;
  /** Only when a record says so. Without one the reason is not known, and the reader is told that. */
  injury?: { what: string; since: string; source: string };
  /** Date of birth, when known: two men may share a name, and one man may be on two clubs' lists. */
  born?: string;
  /** Suspended for this many more league matches. */
  banned?: number;
  /**
   * What the ban rests on. out: chance that it still keeps him out of each of the next league
   * matches, at most five. basis: what could make it wrong (an appeal, a length not on record).
   */
  ban?: { reason: string; shown: string; out: number[]; basis: string };
  /** Lent to another club: he cannot play here before the loan ends. recall: chance of an early return, 0 when nobody has announced one. */
  away?: { kind: "loan"; to: string; to_club?: string; since: string; until?: string; recall: number; source: string };
  /** Here on loan. barred: days on which he may not play because his club meets its own player. */
  on_loan?: { from_club: string; until?: string; barred?: string[] };
  /** Chance that he can play in each of his club's remaining league matches, in order. */
  next: number[];
  /** Chance that a new injury costs him at least one more league match, and at least eight. */
  hurt: { any: number; long: number };
  /**
   * Leaving in January. "estimated": no news of a move, only the chance past windows give a man
   * like him. "reported" is never a fact: the chance is at least that of the tenth of men most
   * likely to go. last_day is the last date he can play for this club; without it, on a
   * confirmed move, the day is drawn evenly from the window.
   */
  leaving?: {
    kind: string;
    status: "confirmed" | "agreed" | "reported" | "estimated";
    to?: string;
    to_club?: string;
    last_day?: string;
    chance: number;
    source?: string;
  };
  /** Coming back to this club in January, and not able to play for it before first_day. */
  arriving?: {
    kind: string;
    status: "confirmed" | "agreed" | "reported";
    first_day?: string;
    chance: number;
    source: string;
  };
  /** Away with his country. Empty in 2026/27: no tournament falls inside the season. */
  called_up?: { tournament: string; country: string; from: string; back: string; source: string };
};

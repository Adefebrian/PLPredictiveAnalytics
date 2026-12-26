/** Canonical club names (as used by the `nightly` source) from any source spelling. */
const ALIASES: Record<string, string> = {
  birmingham: "Birmingham City",
  blackburn: "Blackburn Rovers",
  bolton: "Bolton Wanderers",
  bradford: "Bradford City",
  brighton: "Brighton and Hove Albion",
  "brighton & hove albion": "Brighton and Hove Albion",
  cardiff: "Cardiff City",
  charlton: "Charlton Athletic",
  coventry: "Coventry City",
  derby: "Derby County",
  huddersfield: "Huddersfield Town",
  hull: "Hull City",
  ipswich: "Ipswich Town",
  leeds: "Leeds United",
  leicester: "Leicester City",
  luton: "Luton Town",
  "man city": "Manchester City",
  "man united": "Manchester United",
  "manchester utd": "Manchester United",
  newcastle: "Newcastle United",
  norwich: "Norwich City",
  nottingham: "Nottingham Forest",
  "nott'm forest": "Nottingham Forest",
  oldham: "Oldham Athletic",
  qpr: "Queens Park Rangers",
  "sheffield weds": "Sheffield Wednesday",
  stoke: "Stoke City",
  swansea: "Swansea City",
  swindon: "Swindon Town",
  tottenham: "Tottenham Hotspur",
  "west brom": "West Bromwich Albion",
  "west ham": "West Ham United",
  wigan: "Wigan Athletic",
  wolves: "Wolverhampton Wanderers",
};

export function club(name: string): string {
  const bare = name
    .trim()
    .replace(/^AFC (?=Bournemouth)/, "")
    .replace(/ A?FC$/, "");
  return ALIASES[bare.toLowerCase()] ?? bare;
}

// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
import { expect, test } from "bun:test";
import { find, parse, template } from "./teamsheet.ts";
import { loss } from "./sheet.ts";

const club = (tag: string) => [
  { player: `Jordan ${tag}ford`, position: "Goalkeeper" },
  { player: `Mark ${tag}vers`, position: "Goalkeeper" },
  ...[
    "Vitalii Mykolenko",
    "Jake O'Brien",
    "Merlin Röhl",
    "Kiernan Dewsbury-Hall",
    "Jack Grealish",
    "James Garner",
    "James Tarkowski",
    "Thierno Barry",
    "Tyler Dibling",
    "Enzo Le Fée",
    "Harry Barry",
  ].map((player) => ({ player: `${player}`, position: "Midfielder" })),
];
const men = () => ({ home: club("Pick"), away: club("Roe") });
const ten =
  "Mykolenko, O'Brien, Rohl, Dewsbury-Hall, 10 Grealish, Garner (c), J. Tarkowski, Thierno Barry, Dibling, Le Fee";

test("a typed name finds its man, and only when there is one", () => {
  const v = club("Pick");
  expect(find("ROHL", v)).toBe("Merlin Röhl");
  expect(find("Le Fée", v)).toBe("Enzo Le Fée");
  expect(find("22 Jake O’Brien (sub)", v)).toBe("Jake O'Brien");
  expect(find("T Barry", v)).toBe("Thierno Barry");
  expect(() => find("Barry", v)).toThrow("can be Thierno Barry or Harry Barry");
  expect(() => find("James", v)).toThrow("can be");
  expect(() => find("Tarkovski", v)).toThrow("near it: James Tarkowski");
  expect(() => find("Erling Haaland", v)).toThrow("not on this club's list");
});
test("a file is read whole, or refused with the reason", () => {
  const good = `# note\nmatch 7\nhome: Pickford, ${ten}\nhome bench:\nHarry Barry\nMark Pickvers\nhome formation: 4-2-3-1\naway: Roeford; ${ten.replace(/,/g, ";")}\n`;
  const s = parse(good, men, ["4-2-3-1"]);
  expect(s.home.eleven).toHaveLength(11);
  expect(s.home.bench).toEqual(["Harry Barry", "Mark Pickvers"]);
  expect([s.home.formation, s.away.formation, s.away.bench]).toEqual(["4-2-3-1", null, null]);
  expect(() => parse(good.replace("Pickford, ", ""), men, ["4-2-3-1"])).toThrow("10 men");
  expect(() =>
    parse(
      good.replace(
        "Dibling, Le Fee\nhome bench:\nHarry Barry\nMark Pickvers",
        "Dibling, Mark Pickvers\nhome bench:\nHarry Barry",
      ),
      men,
      ["4-2-3-1"],
    ),
  ).toThrow("2 goalkeepers");
  expect(() => parse(good.replace("Harry Barry", "Dibling"), men, ["4-2-3-1"])).toThrow("stands twice");
  expect(() => parse(good, men, ["4-3-3"])).toThrow("no formation");
  expect(() => parse(good.replace("match 7", ""), men, ["4-2-3-1"])).toThrow("match 2645358");
});
test("the empty file reads back once it is filled in", () => {
  const f = { id: "7", home: "everton", away: "sunderland", kickoff_utc: "2026-12-26T15:00:00Z" },
    t = template(f, men());
  expect(() => parse(t, men, [])).toThrow("0 men");
  const full = t.replace("\nhome:\n", `\nhome:\nPickford, ${ten}\n`).replace("\naway:\n", `\naway:\nRoeford, ${ten}\n`);
  expect(parse(full, men, []).away.eleven[0]).toBe("Jordan Roeford");
});
test("the loss is that of the chance given to what happened", () => {
  const grid = Array.from({ length: 8 }, (_, h) =>
    Array.from({ length: 8 }, (_, a) => (h === 7 && a === 1 ? 0.25 : 0.01)),
  );
  const x = loss({ home: 0.5, draw: 0.3, away: 0.2, grid }, 9, 1);
  expect(x[0]).toBeCloseTo(-Math.log(0.25));
  expect(x[1]).toBeCloseTo(-Math.log(0.5));
});

import { describe, expect, it } from "vitest";
import type { BracketGame, Match, Team } from "@/db/schema";
import { feederOf, fieldOf, isFinalFour, waitingOn, regionNames, regionOf, resolveBracket, teamPath } from "./bracket";

const team = (slug: string): Team => ({
  slug,
  ncaaId: null,
  shortName: slug.toUpperCase(),
  fullName: null,
  nickname: null,
  char6: null,
  conferenceSlug: null,
  conferenceName: null,
  espnId: null,
  espnName: null,
  abbreviation: null,
  logoUrl: null,
  color: null,
  isD1: true,
  updatedAt: new Date(),
});

const game = (o: Partial<BracketGame> & Pick<BracketGame, "position">): BracketGame => ({
  season: 2026,
  round: Math.floor(o.position / 100),
  roundTitle: "",
  region: regionOf(o.position),
  matchId: `m${o.position}`,
  nextPosition: null,
  nextSlot: null,
  topSlug: null,
  topSeed: null,
  bottomSlug: null,
  bottomSeed: null,
  winnerSlug: null,
  gameDate: null,
  startTime: null,
  broadcast: null,
  updatedAt: new Date(),
  ...o,
});

const match = (id: string, homeSlug: string, awaySlug: string, homeSets: number | null, awaySets: number | null, state = "final"): Match => ({
  id,
  gameDate: "2026-12-03",
  startTime: null,
  homeSlug,
  awaySlug,
  homeSets,
  awaySets,
  state,
  period: null,
  homeRank: null,
  awayRank: null,
  homeConfSlug: null,
  awayConfSlug: null,
  conferenceMatch: false,
  neutral: false,
  venue: null,
  broadcast: null,
  espnEventId: null,
  setScores: null,
  boxscoreLoaded: false,
  updatedAt: new Date(),
});

// A two-round slice: 101 and 102 feed 201.
const games = [
  game({ position: 101, nextPosition: 201, nextSlot: "top", topSlug: "neb", topSeed: 1, bottomSlug: "fdu" }),
  game({ position: 102, nextPosition: 201, nextSlot: "bottom", topSlug: "sdsu", bottomSlug: "mia", bottomSeed: 8 }),
  game({ position: 201 }),
];
const teams = new Map(["neb", "fdu", "sdsu", "mia"].map((s) => [s, team(s)]));

describe("regionOf", () => {
  it("reads the region off the bracket position", () => {
    expect([101, 108, 109, 132].map(regionOf)).toEqual([1, 1, 2, 4]);
    expect([201, 204, 205, 216].map(regionOf)).toEqual([1, 1, 2, 4]);
    expect([301, 302, 303, 308].map(regionOf)).toEqual([1, 1, 2, 4]);
    expect([401, 402, 404].map(regionOf)).toEqual([1, 2, 4]);
    expect([501, 502, 601].map(regionOf)).toEqual([null, null, null]);
  });
});

describe("resolveBracket", () => {
  it("advances winners from match results, whichever side was home", () => {
    // Miami hosted SDSU; Nebraska hosted FDU. The bracket slot order differs from home/away.
    const ms = new Map([
      ["m101", match("m101", "neb", "fdu", 3, 0)],
      ["m102", match("m102", "mia", "sdsu", 1, 3)],
    ]);
    const r = resolveBracket(games, ms, teams);
    const [g101, g102, g201] = r;
    expect(g101).toMatchObject({ winner: "top", state: "final", top: { sets: 3 }, bottom: { sets: 0 } });
    expect(g102).toMatchObject({ winner: "top", top: { slug: "sdsu", sets: 3 }, bottom: { slug: "mia", sets: 1 } });
    expect(g201.top).toMatchObject({ slug: "neb", seed: 1 });
    expect(g201.bottom).toMatchObject({ slug: "sdsu", seed: null });
    expect(g201).toMatchObject({ state: "pre", winner: null, hasMatch: false });
  });

  it("falls back to the feed's winner flag when the match row is missing", () => {
    const withFlag = games.map((g) => (g.position === 101 ? { ...g, winnerSlug: "fdu" } : g));
    const r = resolveBracket(withFlag, new Map(), teams);
    expect(r[0].winner).toBe("bottom");
    expect(r[2].top.slug).toBe("fdu");
    expect(r[2].bottom.slug).toBeNull();
  });

  it("does not call a live match", () => {
    const ms = new Map([["m101", match("m101", "neb", "fdu", 2, 1, "live")]]);
    const r = resolveBracket(games, ms, teams);
    expect(r[0]).toMatchObject({ state: "live", winner: null, top: { sets: 2 } });
    expect(r[2].top.slug).toBeNull();
  });

  it("lists the field and names regions after their top seed", () => {
    const r = resolveBracket(games, new Map(), teams);
    expect(fieldOf(r).map((s) => s.slug)).toEqual(["neb", "fdu", "sdsu", "mia"]);
    expect(regionNames(r).get(1)).toBe("NEB region");
    expect(regionNames(r).get(2)).toBe("Region 2");
  });
});

describe("feederOf and isFinalFour", () => {
  it("finds the game that fills a slot, and waits for every regional winner", () => {
    const one = resolveBracket(games, new Map([["m101", match("m101", "neb", "fdu", 3, 0)]]), teams);
    expect(feederOf(one, 201, "bottom")?.position).toBe(102);
    expect(feederOf(one, 201, "top")?.position).toBe(101);
    expect(feederOf(one, 999, "top")).toBeNull();
    // Nebraska won; its second-round opponent comes from 102, which has not been played.
    expect(waitingOn(one, one[2], "neb")?.position).toBe(102);
    const both = resolveBracket(
      games,
      new Map([
        ["m101", match("m101", "neb", "fdu", 3, 0)],
        ["m102", match("m102", "mia", "sdsu", 3, 2)],
      ]),
      teams,
    );
    expect(waitingOn(both, both[2], "neb")).toBeNull();
    // 201 is a round-2 game, so the slice is "regional" until it is decided too.
    expect(isFinalFour(one)).toBe(false);
    const all = resolveBracket(
      [...games.slice(0, 2), { ...games[2], winnerSlug: "neb" }],
      new Map([
        ["m101", match("m101", "neb", "fdu", 3, 0)],
        ["m102", match("m102", "mia", "sdsu", 3, 1)],
      ]),
      teams,
    );
    expect(isFinalFour(all)).toBe(true);
    expect(isFinalFour([])).toBe(false);
  });
});

describe("teamPath", () => {
  it("tracks a team that is still alive, then out", () => {
    const r = resolveBracket(games, new Map([["m101", match("m101", "neb", "fdu", 3, 0)]]), teams);
    expect(teamPath(r, "neb")).toMatchObject({ seed: 1, region: 1, status: "alive", next: { position: 201 }, lastGame: null });
    expect(teamPath(r, "fdu")).toMatchObject({ status: "eliminated", next: null, lastGame: { position: 101 } });
    expect(teamPath(r, "nobody")).toBeNull();
  });

  it("recognises the champion", () => {
    const final = [game({ position: 601, topSlug: "neb", bottomSlug: "mia" })];
    const r = resolveBracket(final, new Map([["m601", match("m601", "neb", "mia", 3, 2)]]), teams);
    expect(teamPath(r, "neb")?.status).toBe("champion");
    expect(teamPath(r, "mia")?.status).toBe("eliminated");
  });
});

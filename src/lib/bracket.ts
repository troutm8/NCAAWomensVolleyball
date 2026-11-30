/**
 * The real NCAA tournament bracket, once the selection show has published it.
 *
 * `bracket_games` holds the shape of the bracket and whatever teams ncaa.com has placed in
 * each slot. Results are read from `matches` (the same rows the scores pages use), and a
 * winner is advanced into the next game here even if the bracket feed has not caught up yet.
 */
import { eq, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { bracketGames, matches, teams, type BracketGame, type Match, type Team } from "@/db/schema";
import { SEASON_YEAR } from "./season";

export const BRACKET_GAMES = 63;
export const REGIONS = [1, 2, 3, 4] as const;
/** Regional rounds per region: 8 first-round games, then 4, 2, 1. */
export const REGIONAL_ROUNDS = [1, 2, 3, 4] as const;

/** ncaa.com numbers games round × 100 + index; the round is the hundreds digit. */
export function roundOf(position: number): number {
  return Math.floor(position / 100);
}

/**
 * Which of the four regions a game sits in, or null for the national semifinals and final.
 * The feed's own `sectionId` is the round, not the region, and its regions are unnamed, so
 * the region is read off the position: the first eight first-round games are region 1, etc.
 */
export function regionOf(position: number): number | null {
  const round = roundOf(position);
  if (round < 1 || round > 4) return null;
  const index = position % 100;
  const perRegion = 8 >> (round - 1);
  return Math.ceil(index / perRegion);
}

export type Side = "top" | "bottom";

export type BracketSlot = { slug: string | null; seed: number | null; team: Team | null; sets: number | null };

export type ResolvedGame = {
  position: number;
  round: number;
  roundTitle: string;
  region: number | null;
  matchId: string;
  top: BracketSlot;
  bottom: BracketSlot;
  winner: Side | null;
  state: "pre" | "live" | "final";
  period: string | null;
  /** True when `matches` has a row for this game, i.e. there is a match page to link to. */
  hasMatch: boolean;
  gameDate: string | null;
  startTime: Date | null;
  broadcast: string | null;
  nextPosition: number | null;
  nextSlot: Side | null;
};

/**
 * Fill every slot and result. Games are processed in position order, so each round sees
 * the winners of the one before. A slot the feed has filled wins over an advanced winner;
 * a final in `matches` wins over the feed's own winner flag.
 */
export function resolveBracket(games: BracketGame[], matchById: Map<string, Match>, teamBySlug: Map<string, Team>): ResolvedGame[] {
  const sorted = [...games].sort((a, b) => a.position - b.position);
  // A team's seed holds for the whole tournament; the feed only prints it in some slots.
  const seedOf = new Map<string, number>();
  for (const g of sorted) {
    if (g.topSlug && g.topSeed != null) seedOf.set(g.topSlug, g.topSeed);
    if (g.bottomSlug && g.bottomSeed != null) seedOf.set(g.bottomSlug, g.bottomSeed);
  }
  const advanced = new Map<number, { top?: string; bottom?: string }>();
  const out: ResolvedGame[] = [];

  for (const g of sorted) {
    const adv = advanced.get(g.position) ?? {};
    const topSlug = g.topSlug ?? adv.top ?? null;
    const bottomSlug = g.bottomSlug ?? adv.bottom ?? null;
    const m = matchById.get(g.matchId);

    let topSets: number | null = null;
    let bottomSets: number | null = null;
    let state: ResolvedGame["state"] = "pre";
    if (m) {
      state = m.state === "final" || m.state === "live" ? m.state : "pre";
      if (topSlug && m.homeSlug === topSlug) [topSets, bottomSets] = [m.homeSets, m.awaySets];
      else if (topSlug && m.awaySlug === topSlug) [topSets, bottomSets] = [m.awaySets, m.homeSets];
      else if (bottomSlug && m.homeSlug === bottomSlug) [topSets, bottomSets] = [m.awaySets, m.homeSets];
      else if (bottomSlug && m.awaySlug === bottomSlug) [topSets, bottomSets] = [m.homeSets, m.awaySets];
    }

    let winner: Side | null = null;
    if (state === "final" && topSets != null && bottomSets != null && topSets !== bottomSets) {
      winner = topSets > bottomSets ? "top" : "bottom";
    } else if (g.winnerSlug && g.winnerSlug === topSlug) {
      winner = "top";
    } else if (g.winnerSlug && g.winnerSlug === bottomSlug) {
      winner = "bottom";
    }
    if (winner && state !== "final") state = "final";

    const winnerSlug = winner === "top" ? topSlug : winner === "bottom" ? bottomSlug : null;
    if (winnerSlug && g.nextPosition && g.nextSlot) {
      const next = advanced.get(g.nextPosition) ?? {};
      next[g.nextSlot] = winnerSlug;
      advanced.set(g.nextPosition, next);
    }

    const slot = (slug: string | null, sets: number | null): BracketSlot => ({
      slug,
      seed: slug ? (seedOf.get(slug) ?? null) : null,
      team: slug ? (teamBySlug.get(slug) ?? null) : null,
      sets,
    });
    out.push({
      position: g.position,
      round: g.round,
      roundTitle: g.roundTitle,
      region: g.region,
      matchId: g.matchId,
      top: slot(topSlug, topSets),
      bottom: slot(bottomSlug, bottomSets),
      winner,
      state,
      period: m?.period ?? null,
      hasMatch: !!m,
      gameDate: m?.gameDate ?? g.gameDate,
      startTime: m?.startTime ?? g.startTime,
      broadcast: m?.broadcast ?? g.broadcast,
      nextPosition: g.nextPosition,
      nextSlot: g.nextSlot,
    });
  }
  return out;
}

/** The 64 teams in the field, from the first-round slots. */
export function fieldOf(games: ResolvedGame[]): (BracketSlot & { slug: string })[] {
  return games.filter((g) => g.round === 1).flatMap((g) => [g.top, g.bottom].filter((s): s is BracketSlot & { slug: string } => !!s.slug));
}

/** Regions are unnamed upstream; call each one after its top seed ("Nebraska region"). */
export function regionNames(games: ResolvedGame[]): Map<number, string> {
  const names = new Map<number, string>();
  for (const g of games) {
    if (g.round !== 1 || g.region == null) continue;
    for (const s of [g.top, g.bottom]) if (s.seed === 1) names.set(g.region, `${s.team?.shortName ?? s.slug} region`);
  }
  for (const r of REGIONS) if (!names.has(r)) names.set(r, `Region ${r}`);
  return names;
}

export type TeamPath = {
  seed: number | null;
  region: number | null;
  games: ResolvedGame[];
  status: "alive" | "eliminated" | "champion";
  /** The game the team plays next (or is playing now), if it is still alive. */
  next: ResolvedGame | null;
  /** The game that ended its tournament, if it is out. */
  lastGame: ResolvedGame | null;
};

/** One team's route through the bracket so far. Null if the team is not in the field. */
export function teamPath(games: ResolvedGame[], slug: string): TeamPath | null {
  const mine = games.filter((g) => g.top.slug === slug || g.bottom.slug === slug).sort((a, b) => a.position - b.position);
  if (!mine.length) return null;
  const sideOf = (g: ResolvedGame): Side => (g.top.slug === slug ? "top" : "bottom");
  const lost = mine.find((g) => g.winner && g.winner !== sideOf(g)) ?? null;
  const last = mine[mine.length - 1];
  const champion = last.round === 6 && last.winner === sideOf(last);
  const first = mine[0];
  return {
    seed: (sideOf(first) === "top" ? first.top : first.bottom).seed,
    region: first.region,
    games: mine,
    status: champion ? "champion" : lost ? "eliminated" : "alive",
    next: !champion && !lost ? (mine.find((g) => !g.winner) ?? null) : null,
    lastGame: lost,
  };
}

/**
 * The game whose winner fills one slot of `position`: used to say who a team is waiting
 * on ("the winner of Florida and Florida A&M") before its next opponent is known.
 */
export function feederOf(games: ResolvedGame[], position: number, side: Side): ResolvedGame | null {
  return games.find((g) => g.nextPosition === position && g.nextSlot === side) ?? null;
}

/** The other slot of a game, from one team's point of view. */
export function opponentSide(g: ResolvedGame, slug: string): Side {
  return g.top.slug === slug ? "bottom" : "top";
}

/** The game a team is waiting on for its next opponent; null once that opponent is known. */
export function waitingOn(games: ResolvedGame[], next: ResolvedGame, slug: string): ResolvedGame | null {
  const side = opponentSide(next, slug);
  return next[side].slug ? null : feederOf(games, next.position, side);
}

/** True once every regional game is decided: the tournament is down to the Final Four. */
export function isFinalFour(games: ResolvedGame[]): boolean {
  const regional = games.filter((g) => g.round <= 4);
  return regional.length > 0 && regional.every((g) => g.winner);
}

/** Load the stored bracket and resolve it against match results. Empty before selection. */
export async function getBracket(season = SEASON_YEAR): Promise<ResolvedGame[]> {
  const d = await db();
  const games = await d.select().from(bracketGames).where(eq(bracketGames.season, season));
  if (!games.length) return [];
  const ids = games.map((g) => g.matchId);
  const ms = await d.select().from(matches).where(inArray(matches.id, ids));
  const slugs = new Set<string>();
  for (const g of games) for (const s of [g.topSlug, g.bottomSlug, g.winnerSlug]) if (s) slugs.add(s);
  for (const m of ms) slugs.add(m.homeSlug).add(m.awaySlug);
  const ts = slugs.size ? await d.select().from(teams).where(inArray(teams.slug, [...slugs])) : [];
  return resolveBracket(games, new Map(ms.map((m) => [m.id, m])), new Map(ts.map((t) => [t.slug, t])));
}

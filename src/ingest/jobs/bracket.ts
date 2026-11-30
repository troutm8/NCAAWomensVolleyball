import { and, eq, notInArray } from "drizzle-orm";
import type { Db } from "@/db/client";
import { bracketGames } from "@/db/schema";
import { BRACKET_GAMES, regionOf, roundOf } from "@/lib/bracket";
import { SEASON_YEAR } from "@/lib/season";
import * as ncaa from "../sources/ncaa";
import { loadTeamIndex, log } from "./common";

type BracketRow = typeof bracketGames.$inferInsert;

/**
 * Turn the feed's championship into one row per game. Pure, so it is tested offline
 * against the saved fixture. `known` filters team slugs: ingest refuses teams it has no
 * row for and leaves the slot empty rather than inventing one.
 */
export function bracketRows(
  champ: ncaa.NcaaBracket["championships"][number],
  known: (slug: string) => boolean = () => true,
): { rows: BracketRow[]; unknown: string[] } {
  const roundTitle = new Map(champ.rounds.map((r) => [r.roundNumber, r.title]));
  const unknown: string[] = [];
  const rows = champ.games.map((g): BracketRow => {
    const round = roundOf(g.bracketPositionId);
    const pick = (isTop: boolean) => {
      const t = g.teams.find((x) => x.isTop === isTop);
      if (!t) return { slug: null, seed: null };
      if (!known(t.seoname)) {
        unknown.push(t.seoname);
        return { slug: null, seed: t.seed ?? null };
      }
      return { slug: t.seoname, seed: t.seed ?? null };
    };
    const top = pick(true);
    const bottom = pick(false);
    const winner = g.teams.find((t) => t.isWinner);
    const epoch = g.hasStartTime === false ? null : g.startTimeEpoch;
    return {
      season: champ.year,
      position: g.bracketPositionId,
      round,
      roundTitle: roundTitle.get(round) ?? `Round ${round}`,
      region: regionOf(g.bracketPositionId),
      matchId: g.contestId,
      nextPosition: g.victorBracketPositionId,
      nextSlot: g.victorGamePosition === "Top" ? "top" : g.victorGamePosition === "Bottom" ? "bottom" : null,
      topSlug: top.slug,
      topSeed: top.seed,
      bottomSlug: bottom.slug,
      bottomSeed: bottom.seed,
      winnerSlug: winner && known(winner.seoname) ? winner.seoname : null,
      gameDate: ncaa.ncaaDateToYmd(g.startDate ?? undefined),
      startTime: epoch ? new Date(epoch * 1000) : null,
      broadcast: g.broadcaster?.name ?? null,
      updatedAt: new Date(),
    };
  });
  return { rows, unknown };
}

/** Reasons a parsed bracket should not replace what is stored. Empty means it is usable. */
export function bracketProblems(champ: ncaa.NcaaBracket["championships"][number], seasonYear = SEASON_YEAR): string[] {
  const problems: string[] = [];
  if (champ.year !== seasonYear) problems.push(`bracket is for ${champ.year}, not ${seasonYear}`);
  if (champ.games.length !== BRACKET_GAMES) problems.push(`${champ.games.length} games, expected ${BRACKET_GAMES}`);
  const firstRound = champ.games.filter((g) => roundOf(g.bracketPositionId) === 1);
  const placed = firstRound.reduce((n, g) => n + g.teams.length, 0);
  if (placed !== 64) problems.push(`${placed} teams in the first round, expected 64`);
  return problems;
}

export async function ingestBracket(db: Db, seasonYear = SEASON_YEAR): Promise<number> {
  const feed = await ncaa.fetchBracket(seasonYear);
  const champ = feed.championships[0];
  const problems = bracketProblems(champ, seasonYear);
  if (problems.length) {
    // Before the selection show the feed is empty or last year's; keep whatever is stored.
    log(`bracket: skipped (${problems.join("; ")})`);
    return 0;
  }
  const idx = await loadTeamIndex(db);
  const { rows, unknown } = bracketRows(champ, (slug) => idx.bySlug.has(slug));
  for (const slug of new Set(unknown)) log(`bracket: no team for "${slug}", slot left empty`);
  for (const row of rows) {
    const { season, position, ...rest } = row;
    await db
      .insert(bracketGames)
      .values(row)
      .onConflictDoUpdate({ target: [bracketGames.season, bracketGames.position], set: rest });
  }
  await db.delete(bracketGames).where(
    and(
      eq(bracketGames.season, seasonYear),
      notInArray(
        bracketGames.position,
        rows.map((r) => r.position),
      ),
    ),
  );
  const placed = rows.filter((r) => r.round === 1).reduce((n, r) => n + (r.topSlug ? 1 : 0) + (r.bottomSlug ? 1 : 0), 0);
  log(`bracket: ${rows.length} games, ${placed} first-round teams (${champ.title})`);
  return rows.length;
}

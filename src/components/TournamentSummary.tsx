import { opponentSide, teamPath, waitingOn, type BracketSlot, type ResolvedGame } from "@/lib/bracket";
import { fmtDateTime, fmtYmd } from "@/lib/format";
import { teamView } from "@/lib/views";
import { TeamName } from "./TeamName";

function seeded(s: BracketSlot): string {
  return s.team ? `${s.seed ? `No. ${s.seed} ` : ""}${s.team.shortName}` : "TBD";
}

/** One sentence on where a team stands in the real bracket. */
export function TeamBracketStatus({ games, regions, slug }: { games: ResolvedGame[]; regions: Map<number, string>; slug: string }) {
  const path = teamPath(games, slug);
  const team = games.flatMap((g) => [g.top, g.bottom]).find((s) => s.slug === slug)?.team;
  if (!path || !team) return <p className="text-lg text-muted">The featured team is not in the field.</p>;
  const name = <TeamName team={teamView(team)} size={28} bold featured />;
  const seeding = path.seed ? `the No. ${path.seed} seed` : "unseeded";
  const where = path.region ? ` in the ${regions.get(path.region)}` : "";

  if (path.status === "champion") {
    return (
      <p className="text-lg">
        {name} won the national championship as {seeding}
        {where}.
      </p>
    );
  }
  if (path.status === "eliminated" && path.lastGame) {
    const g = path.lastGame;
    const opp = g[opponentSide(g, slug)];
    const mine = g.top.slug === slug ? g.top : g.bottom;
    return (
      <p className="text-lg">
        {name}, {seeding}
        {where}, went out in the <strong>{g.roundTitle.toLowerCase()}</strong> to {seeded(opp)}
        {mine.sets != null && opp.sets != null ? `, ${opp.sets}-${mine.sets}` : ""}.
      </p>
    );
  }
  const next = path.next;
  const wins = path.games.filter((g) => g.winner).length;
  const feeder = next ? waitingOn(games, next, slug) : null;
  const opponent = !next
    ? ""
    : feeder
      ? `the winner of ${seeded(feeder.top)} and ${seeded(feeder.bottom)}`
      : seeded(next[opponentSide(next, slug)]);
  return (
    <p className="text-lg">
      {name} is <strong>{seeding}</strong>
      {where}
      {wins ? ` and has won ${wins} tournament match${wins === 1 ? "" : "es"}` : ""}.
      {next && (
        <>
          {" "}
          {next.state === "live" ? "Playing now" : "Next"}: {next.roundTitle.toLowerCase()} against {opponent}
          {next.state === "pre" && (next.startTime || next.gameDate) ? `, ${next.startTime ? fmtDateTime(next.startTime) : fmtYmd(next.gameDate!)}` : ""}.
        </>
      )}
    </p>
  );
}

import Link from "next/link";
import type { ResolvedGame, Side } from "@/lib/bracket";
import { REGIONAL_ROUNDS } from "@/lib/bracket";
import { fmtDateTime, fmtYmd } from "@/lib/format";
import { teamView } from "@/lib/views";
import { TeamName } from "./TeamName";

function SlotRow({ g, side, featured }: { g: ResolvedGame; side: Side; featured: string }) {
  const s = g[side];
  const won = g.winner === side;
  const lost = !!g.winner && !won;
  const isFeatured = !!s.slug && s.slug === featured;
  return (
    <div className={`flex items-center gap-1.5 px-2 py-1 ${won ? "font-semibold" : ""} ${lost ? "text-muted" : ""} ${isFeatured ? "bg-soft" : ""}`}>
      <span className="w-4 shrink-0 text-right text-[10px] tabular text-muted">{s.seed ?? ""}</span>
      <span className="min-w-0 flex-1 truncate">
        {s.team ? <TeamName team={teamView(s.team)} size={16} featured={isFeatured} /> : <span className="text-muted">{s.slug ?? "TBD"}</span>}
      </span>
      <span className="shrink-0 tabular">{s.sets ?? ""}</span>
    </div>
  );
}

function GameStatus({ g }: { g: ResolvedGame }) {
  const when =
    g.state === "live" ? (
      <span className="font-semibold text-live">Live{g.period ? ` · ${g.period}` : ""}</span>
    ) : g.state === "final" ? (
      <span>Final</span>
    ) : g.startTime ? (
      <span>{fmtDateTime(g.startTime)}</span>
    ) : g.gameDate ? (
      <span>{fmtYmd(g.gameDate)}</span>
    ) : (
      <span>TBA</span>
    );
  return (
    <div className="flex items-center justify-between gap-2 border-t border-line px-2 py-0.5 text-[10px] text-muted">
      {when}
      <span className="truncate">
        {g.broadcast && g.state !== "final" ? <span className="mr-2">{g.broadcast}</span> : null}
        {g.hasMatch && (
          <Link href={`/matches/${g.matchId}`} className="underline">
            {g.state === "final" ? "Box score" : "Match"}
          </Link>
        )}
      </span>
    </div>
  );
}

export function GameCell({ g, featured }: { g: ResolvedGame; featured: string }) {
  return (
    <div className="rounded-md border border-line bg-card text-xs shadow-sm" data-bracket-game={g.position}>
      <SlotRow g={g} side="top" featured={featured} />
      <SlotRow g={g} side="bottom" featured={featured} />
      <GameStatus g={g} />
    </div>
  );
}

/** One region, first round to regional final, left to right. Scrolls sideways on a phone. */
export function RegionBracket({ games, featured }: { games: ResolvedGame[]; featured: string }) {
  return (
    <div className="overflow-x-auto">
      <div className="grid min-w-[760px] grid-cols-4 gap-3">
        {REGIONAL_ROUNDS.map((round) => {
          const col = games.filter((g) => g.round === round).sort((a, b) => a.position - b.position);
          return (
            <div key={round} className="flex flex-col">
              <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted">{col[0]?.roundTitle ?? `Round ${round}`}</h3>
              <div className="flex flex-1 flex-col justify-around gap-2">
                {col.map((g) => (
                  <GameCell key={g.position} g={g} featured={featured} />
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

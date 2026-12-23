import { unstable_cache } from "next/cache";
import { SLEEPER_API_BASE, SEASON_LEAGUE_IDS, REVALIDATE, CACHE_TAGS } from "@/lib/config";
import { getNFLPlayers } from "@/lib/sleeper";
import { getCachedNflPosStats, type NflPosStat } from "@/lib/cached-stats";

interface SleeperSeasonStats {
  gp?: number;
  tm?: string;
  team?: string;
  pos?: string;
  [key: string]: unknown;
}

export interface PlayerSeasonSummary {
  season: string;
  totalPoints: number;
  ppg: number;
  gamesPlayed: number;
  posRank: number | null;
  overallRank: number | null;
  position: string;
  nflTeam: string | null;
}

// 1 + number of players (any position) who outscored `points`.
function overallRank(scored: Record<string, NflPosStat>, points: number): number {
  let ahead = 0;
  for (const s of Object.values(scored)) if (s.points > points) ahead++;
  return ahead + 1;
}

/** The only raw-stats fields the career table needs, per player. */
export interface SeasonPlayerInfo {
  gp: number;
  team?: string;
  pos?: string;
}

// Reduce Sleeper's league-wide season stats file (every stat for every NFL
// player) to games played / team / position for players who appeared.
export function slimSeasonStats(
  full: Record<string, SleeperSeasonStats | null>,
): Record<string, SeasonPlayerInfo> {
  const out: Record<string, SeasonPlayerInfo> = {};
  for (const [pid, s] of Object.entries(full)) {
    if (!s?.gp) continue;
    const info: SeasonPlayerInfo = { gp: s.gp };
    const team = s.team || s.tm;
    if (team) info.team = team;
    if (s.pos) info.pos = s.pos;
    out[pid] = info;
  }
  return out;
}

// A player page covers up to 8 seasons and used to parse each season's full
// stats file on every rebuild to read one player's row. Cache the slim version
// instead, shared by all player pages.
async function getSeasonPlayerInfo(
  season: string,
  currentSeason: string,
): Promise<Record<string, SeasonPlayerInfo>> {
  const revalidate = season === currentSeason ? 3600 : REVALIDATE.finishedSeason;
  const cached = unstable_cache(
    async (yr: string) => {
      const res = await fetch(`${SLEEPER_API_BASE}/stats/nfl/regular/${yr}`, {
        next: { revalidate, tags: [CACHE_TAGS.sleeper] },
      });
      // Throw rather than return {} so a failed fetch is never cached.
      if (!res.ok) throw new Error(`Sleeper API error: ${res.status} for ${yr} season stats`);
      return slimSeasonStats(await res.json());
    },
    ["season-player-info-v1"],
    { revalidate, tags: [CACHE_TAGS.sleeper] },
  );
  try {
    return await cached(season);
  } catch {
    return {};
  }
}

export function getRelevantSeasons(
  yearsExp: number | undefined,
  currentSeason: string,
): string[] {
  const current = parseInt(currentSeason, 10);
  const firstSeason = current - (yearsExp ?? 0);
  const available = Object.keys(SEASON_LEAGUE_IDS);
  return available
    .filter((s) => parseInt(s, 10) >= firstSeason && parseInt(s, 10) <= current)
    .sort((a, b) => parseInt(b, 10) - parseInt(a, 10));
}

export async function getPlayerCareerStats(
  playerId: string,
  position: string,
  yearsExp: number | undefined,
  currentSeason: string,
): Promise<PlayerSeasonSummary[]> {
  const seasons = getRelevantSeasons(yearsExp, currentSeason);
  if (seasons.length === 0) return [];

  // Points and ranks use the league's own scoring (see getCachedNflPosStats),
  // matching Sleeper's in-league Players view; the slimmed season
  // stats supply games played and NFL team.
  const nflPlayers = await getNFLPlayers();
  const results = await Promise.allSettled(
    seasons.map((s) =>
      Promise.all([
        getSeasonPlayerInfo(s, currentSeason),
        getCachedNflPosStats(s, nflPlayers, s === currentSeason),
      ]).then(([data, scored]) => ({ season: s, data, scored })),
    ),
  );

  const summaries: PlayerSeasonSummary[] = [];
  for (const result of results) {
    if (result.status !== "fulfilled") continue;
    const { season, data, scored } = result.value;
    const stats = data[playerId];
    if (!stats) continue;

    const mine: NflPosStat | undefined = scored[playerId];
    const pts = mine?.points ?? 0;
    summaries.push({
      season,
      totalPoints: pts,
      ppg: pts / stats.gp,
      gamesPlayed: stats.gp,
      posRank: mine?.posRank ?? null,
      overallRank: mine ? overallRank(scored, mine.points) : null,
      position: stats.pos || position,
      nflTeam: stats.team || null,
    });
  }

  summaries.sort((a, b) => parseInt(b.season, 10) - parseInt(a.season, 10));
  return summaries;
}

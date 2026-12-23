export const revalidate = 300;

import { Suspense } from "react";
import { notFound } from "next/navigation";
import Image from "next/image";
import { Card, CardHeader, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { getTeamsData, calculateStandings, getContracts, getCapHits, getAllTransactions, buildRosterOwnerMap, getLatestActiveContracts, getLeagueUsers, getLeagueHistory } from "@/lib/data";
import { getCachedLatestNflPosRanks } from "@/lib/cached-stats";
import { getPlayerValueMap } from "@/lib/trade-analyzer/player-values";
import { getNFLPlayers, getDisplayName } from "@/lib/sleeper";
import { OWNER_LAST_NAME_MAP, AUCTION_DATE, SALARY_CAP, ROSTER_SIZE } from "@/lib/config";
import { TradeHistory } from "./trade-history";

import { buildContractLookup, enrichTrades } from "@/lib/trade-utils";
import { getDivisionVariant, getDivisionColor, getDivisionColorAlpha } from "@/lib/ui-utils";
import { ContractWithValue } from "@/types/contracts";
import { SleeperPlayersMap } from "@/types/sleeper";
import { RosterTable } from "./roster-table";
import type { RosterPlayer } from "./roster-table";
import { CapHitsTable } from "./cap-hits-table";
import type { CapHitEntry } from "./cap-hits-table";
import { SleeperAvatarImage, OwnerAvatarsProvider } from "@/components/owner-avatar";
import { OwnerLink } from "@/components/owner-link";


// Required for `revalidate` to do anything here: without generateStaticParams,
// Next renders a dynamic-param route on every request. The empty list means
// nothing is built ahead of time (no Sleeper calls during the build); each page
// is saved on its first visit and reused for the revalidate window.
export function generateStaticParams() {
  return [];
}

function getOwnerLastName(displayName: string): string {
  for (const [lastName, fullName] of Object.entries(OWNER_LAST_NAME_MAP)) {
    if (fullName === displayName) return lastName;
  }
  return displayName.split(" ").pop() || displayName;
}

function buildMergedRoster(
  sleeperPlayerIds: string[],
  nflPlayers: SleeperPlayersMap,
  contracts: ContractWithValue[],
  posRanks: Record<string, number>,
  valueByPlayerId: Map<string, number>,
): RosterPlayer[] {
  const contractByPlayerId = new Map<string, ContractWithValue>();
  const contractByName = new Map<string, ContractWithValue>();
  for (const c of contracts) {
    if (c.playerId && c.playerId !== "#N/A" && c.playerId !== "N/A" && c.playerId !== "") {
      contractByPlayerId.set(c.playerId, c);
    }
    if (c.player) {
      contractByName.set(c.player.toLowerCase().trim(), c);
    }
  }

  return sleeperPlayerIds.map((pid) => {
    const sleeperPlayer = nflPlayers[pid];
    let contract = contractByPlayerId.get(pid);
    if (!contract && sleeperPlayer) {
      const fullName = (sleeperPlayer.full_name || `${sleeperPlayer.first_name} ${sleeperPlayer.last_name}`).toLowerCase().trim();
      contract = contractByName.get(fullName);
    }

    const name = sleeperPlayer
      ? (sleeperPlayer.full_name || `${sleeperPlayer.first_name} ${sleeperPlayer.last_name}`)
      : contract?.player || `Unknown (${pid})`;

    return {
      playerId: pid,
      name,
      position: sleeperPlayer?.position || contract?.position || "—",
      nflTeam: sleeperPlayer?.team || "FA",
      salary: contract ? contract.salary : null,
      years: contract ? contract.years : null,
      dpOriginalOwner: contract?.dpOriginalOwner || "",
      isMidSeasonPickup: contract?.isMidSeasonPickup || false,
      hasContract: !!contract,
      posRank: posRanks[pid],
      value: valueByPlayerId.get(pid) ?? null,
    };
  });
}

const POSITION_ORDER: Record<string, number> = { QB: 0, RB: 1, WR: 2, TE: 3, K: 4, DEF: 5 };

function sortRoster(players: RosterPlayer[]): RosterPlayer[] {
  return [...players].sort((a, b) => {
    const pa = POSITION_ORDER[a.position] ?? 99;
    const pb = POSITION_ORDER[b.position] ?? 99;
    if (pa !== pb) return pa - pb;
    const salA = a.salary ?? -1;
    const salB = b.salary ?? -1;
    if (salA !== salB) return salB - salA;
    return a.name.localeCompare(b.name);
  });
}

function fmtDollar(n: number): string {
  return n % 1 === 0 ? `$${n}` : `$${n.toFixed(1)}`;
}

function SectionTick({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <span className="w-1 h-5 rounded-sm shrink-0 bg-gold" />
      <span className="font-heading text-xl font-extrabold uppercase tracking-widest">{label}</span>
    </div>
  );
}

function TradeHistorySkeleton() {
  return (
    <div>
      <div className="mb-4">
        <SectionTick label="Trade History" />
      </div>
      <div className="flex flex-col gap-3.5">
        {Array.from({ length: 3 }).map((_, i) => (
          <Card key={i} className="p-4 flex items-center gap-3">
            <Skeleton className="h-9 w-9 rounded-full shrink-0" />
            <Skeleton className="h-4 w-48" />
            <Skeleton className="h-4 w-24 ml-auto" />
          </Card>
        ))}
      </div>
    </div>
  );
}

// Streamed separately because it needs the full league-history chain plus every
// season's transactions — the heaviest fetch on the page. The rest of the page
// (hero, roster, draft picks, schedule, cap hits) renders without waiting on it.
async function OwnerTradeHistory({
  ownerName,
  nflPlayers,
  allActiveContracts,
}: {
  ownerName: string;
  nflPlayers: SleeperPlayersMap;
  allActiveContracts: ContractWithValue[];
}) {
  const leagues = await getLeagueHistory();
  const contractMap = buildContractLookup(allActiveContracts);

  const leagueResults = await Promise.all(
    leagues.map(async (league) => {
      const [txns, leagueRosterMap] = await Promise.all([
        getAllTransactions(league.league_id).catch(() => [] as Awaited<ReturnType<typeof getAllTransactions>>),
        buildRosterOwnerMap(league.league_id),
      ]);
      return { season: league.season, txns, rosterOwnerMap: leagueRosterMap };
    })
  );

  const allEnrichedTrades: import("@/components/trade-card").EnrichedTrade[] = [];
  for (const { season: leagueSeason, txns, rosterOwnerMap: leagueRosterMap } of leagueResults) {
    const counter = { value: 0 };
    allEnrichedTrades.push(...enrichTrades(txns, leagueRosterMap, contractMap, nflPlayers, leagueSeason, counter));
  }

  const enrichedTrades = allEnrichedTrades
    .filter((t) => t.sides.some((s) => s.owner === ownerName))
    .sort((a, b) => b.created - a.created);

  return (
    <>
      <div className="mb-4">
        <SectionTick label={`Trade History (${enrichedTrades.length})`} />
      </div>
      {enrichedTrades.length === 0 ? (
        <Card>
          <CardContent>
            <p className="text-sm text-muted-foreground italic">
              No trades on record. Either everyone is happy or nobody has leverage.
            </p>
          </CardContent>
        </Card>
      ) : (
        <TradeHistory trades={enrichedTrades} />
      )}
    </>
  );
}

export async function generateMetadata({ params }: { params: Promise<{ owner: string }> }) {
  const { owner } = await params;
  // The route segment IS the owner's display name (e.g. "Clancy") — no fetch needed.
  return { title: decodeURIComponent(owner) };
}

export default async function TeamDetailPage({ params }: { params: Promise<{ owner: string }> }) {
  const { owner: rawOwner } = await params;
  const ownerName = decodeURIComponent(rawOwner);

  // Bail out before the heavy loads: crawlers keep requesting former owners'
  // pages, and each one used to run the full page build just to 404. This map
  // resolves names exactly as getTeamsData does (including "Team N").
  const rosterOwnerMap = await buildRosterOwnerMap();
  if (!Object.values(rosterOwnerMap).includes(ownerName)) return notFound();

  const [teamsData, contracts, capHits, nflPlayers, users, playerValues] = await Promise.all([
    getTeamsData(),
    getContracts(),
    getCapHits(),
    getNFLPlayers(),
    getLeagueUsers(),
    getPlayerValueMap(),
  ]);

  const { teams, season, currentWeek, allMatchups, allScheduleMatchups } = teamsData;

  // Current-season ranks once games have been played (last season's before that).
  const posRanks = await getCachedLatestNflPosRanks(season, nflPlayers);
  const standings = calculateStandings(teams, allMatchups);

  const team = standings.find((t) => t.displayName === ownerName);
  if (!team) return notFound();

  const ownerLastName = getOwnerLastName(ownerName);
  // Every sheet spelling for this owner (e.g. HoganLamb is written as "Hogan",
  // "Lamb" or "HoganLamb" in the sheet) — matching only the first alias hid
  // that team's draft picks and dead cap.
  const ownerSheetNames = new Set(
    [ownerLastName, ownerName, ...Object.keys(OWNER_LAST_NAME_MAP).filter((k) => OWNER_LAST_NAME_MAP[k] === ownerName)]
      .map((n) => n.toLowerCase()),
  );
  const allActiveContracts = getLatestActiveContracts(contracts);

  const ownerAvatars: Record<string, string> = {};
  for (const user of users) {
    if (user.avatar) ownerAvatars[getDisplayName(user)] = user.avatar;
  }

  const rosterPlayers = sortRoster(buildMergedRoster(team.players, nflPlayers, allActiveContracts, posRanks, playerValues.valueByPlayerId));

  const currentSeasonNum = parseInt(season, 10);

  const ownerDraftPicks = contracts
    .filter((c) =>
      c.contractStatus.toLowerCase() === "active" &&
      c.position.toLowerCase() === "draft pick" &&
      ownerSheetNames.has(c.owner.toLowerCase()) &&
      parseInt(c.season, 10) >= currentSeasonNum
    )
    .sort((a, b) => {
      const sd = a.season.localeCompare(b.season);
      if (sd !== 0) return sd;
      return a.player.localeCompare(b.player);
    });

  let draftPickSalary = 0, draftPickYears = 0;
  for (const p of ownerDraftPicks) {
    if (parseInt(p.season, 10) === currentSeasonNum) {
      draftPickSalary += p.salary;
      draftPickYears += p.years;
    }
  }

  const rosterSalary = rosterPlayers.reduce((sum, p) => sum + (p.salary ?? 0), 0) + draftPickSalary;
  const rosterYears = rosterPlayers.reduce((sum, p) => sum + (p.years ?? 0), 0) + draftPickYears;
  const maxRosterSalary = Math.max(...rosterPlayers.map((p) => p.salary ?? 0), 1);

  // Once the current league season's FA auction has happened, the roster is set
  // and fully paid for that season, so the cap view pivots to planning the NEXT
  // season: expiring 1-year deals fall off and only cap penalties + multi-year
  // salaries carry forward. AUCTION_DATE always points at the upcoming auction,
  // so the current season's auction is complete either when AUCTION_DATE has
  // already been rolled to a later year than the league season, or — while it
  // still points at the current season — once that date has passed. This one
  // signal drives both the stat cards and the cap-hit table so they agree.
  const auctionYear = AUCTION_DATE.getFullYear();
  const currentAuctionDone =
    auctionYear > currentSeasonNum || (auctionYear === currentSeasonNum && new Date() >= AUCTION_DATE);
  const displaySeason = currentAuctionDone ? currentSeasonNum + 1 : currentSeasonNum;
  const capHitYear = displaySeason;

  const ownerCapHitRows = capHits.filter((ch) => ownerSheetNames.has(ch.owner.toLowerCase()));
  const capHitTotal = ownerCapHitRows.reduce((sum, ch) => sum + (ch.yearlyHits[capHitYear] ?? 0), 0);

  // Salary on the books for the display season. Looking ahead, only players
  // whose contracts extend past the current season (years > 1) still count —
  // expiring 1-year deals free up. Before the auction, the whole current roster
  // salary counts against the cap.
  const capSpaceSalary = currentAuctionDone
    ? rosterPlayers.filter((p) => (p.years ?? 0) > 1).reduce((sum, p) => sum + (p.salary ?? 0), 0)
    : rosterSalary;
  const capSpace = SALARY_CAP - capSpaceSalary - capHitTotal;

  const ownerCapHits = ownerCapHitRows.filter((ch) =>
    Object.entries(ch.yearlyHits).some(([year, value]) => parseInt(year, 10) >= displaySeason && value > 0)
  );

  const nameToPlayerId = new Map<string, string>();
  for (const [pid, p] of Object.entries(nflPlayers)) {
    const name = p.full_name || `${p.first_name} ${p.last_name}`;
    nameToPlayerId.set(name.toLowerCase().trim(), pid);
  }
  const capHitEntries: CapHitEntry[] = ownerCapHits.map((ch) => ({
    player: ch.player,
    playerId: nameToPlayerId.get(ch.player.toLowerCase().trim()) || "",
    position: ch.position,
    salary: ch.salary,
    years: ch.years,
    capHit: ch.capHit,
    seasonCapHit: ch.yearlyHits[displaySeason] || 0,
    season: ch.season,
  }));

  // Schedule — use allScheduleMatchups which includes future/unplayed weeks
  const schedule: { week: number; opponent: string; myScore: number; oppScore: number; completed: boolean }[] = [];
  for (let w = 1; w <= 13; w++) {
    const weekMatchups = allScheduleMatchups.get(w);
    if (!weekMatchups) { schedule.push({ week: w, opponent: "TBD", myScore: 0, oppScore: 0, completed: false }); continue; }
    const myMatchup = weekMatchups.find((m) => m.roster_id === team.rosterId);
    if (!myMatchup) { schedule.push({ week: w, opponent: "TBD", myScore: 0, oppScore: 0, completed: false }); continue; }
    const oppMatchup = weekMatchups.find((m) => m.matchup_id === myMatchup.matchup_id && m.roster_id !== team.rosterId);
    const oppName = oppMatchup ? (rosterOwnerMap[oppMatchup.roster_id] || `Team ${oppMatchup.roster_id}`) : "BYE";
    const completed = myMatchup.points > 0 || (oppMatchup?.points ?? 0) > 0;
    schedule.push({ week: w, opponent: oppName, myScore: myMatchup.points, oppScore: oppMatchup?.points ?? 0, completed });
  }

  // Hero helpers
  const divisionColor = getDivisionColor(team.division);
  const ghostInitials = team.displayName.split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase();

  return (
    <OwnerAvatarsProvider avatars={ownerAvatars}>
    <div className="space-y-6">
      {/* ── Hero ─────────────────────────────────────────────────────────────── */}
      <div className="relative overflow-hidden border-b border-border">
        {/* Division gradient stripe */}
        <div
          className="h-1"
          style={{ background: `linear-gradient(90deg, ${divisionColor} 0%, transparent 60%)` }}
        />

        {/* Ghost avatar watermark — division-colored */}
        <div
          className="absolute right-2 top-0 select-none pointer-events-none leading-none"
          style={{ width: "220px", height: "220px", opacity: 0.06 }}
        >
          {ownerAvatars[team.displayName] ? (
            <Image
              src={`https://sleepercdn.com/avatars/${ownerAvatars[team.displayName]}`}
              alt=""
              fill
              sizes="220px"
              className="object-cover rounded-full"
              style={{ filter: `drop-shadow(0 0 40px ${divisionColor})` }}
            />
          ) : (
            <span
              className="font-heading font-black block"
              style={{ fontSize: "200px", color: getDivisionColorAlpha(team.division, 0.04), opacity: 1 }}
            >
              {ghostInitials}
            </span>
          )}
        </div>

        <div className="p-6 sm:p-8 flex items-start justify-between gap-6">
          {/* Left: identity */}
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-4 flex-wrap">
              <Badge variant={getDivisionVariant(team.division)}>{team.division}</Badge>
              <Badge variant="outline">#{team.rank} Overall</Badge>
            </div>
            <h1 className="font-heading font-black uppercase tracking-[0.01em] leading-none text-5xl sm:text-[64px]">
              {team.displayName.toUpperCase()}
            </h1>
            <div className="flex items-center gap-3.5 mt-[18px]">
              <div className="flex items-baseline gap-1">
                <span className="font-heading text-[32px] font-extrabold text-emerald-400">{team.wins}</span>
                <span className="font-heading text-xl font-semibold text-muted-foreground">-</span>
                <span className="font-heading text-[32px] font-extrabold text-red-400">{team.losses}</span>
                {team.ties > 0 && <span className="font-heading text-xl text-muted-foreground ml-1">({team.ties}T)</span>}
              </div>
              <span className="font-heading text-sm font-semibold text-muted-foreground tracking-wide pl-2.5 border-l border-border whitespace-nowrap uppercase">{currentWeek <= 1 ? "Preseason" : `Week ${currentWeek}`} · {season}</span>
            </div>
          </div>

          {/* Right: stat boxes */}
          <div className="hidden sm:flex gap-0.5 items-stretch shrink-0">
            {[
              { label: "Salary Used", value: fmtDollar(rosterSalary), sub: `of $${SALARY_CAP}`, pct: rosterSalary / SALARY_CAP, color: "var(--color-gold)" },
              { label: "Years Used", value: String(rosterYears), sub: "of 60", pct: rosterYears / 60, color: "var(--color-dark-knight)" },
              { label: "Cap Hit", value: fmtDollar(capHitTotal), sub: `${capHitYear} dead cap`, pct: null as number | null, color: "var(--color-ittwa)" },
              { label: "Cap Space", value: fmtDollar(capSpace), sub: `${capHitYear} avail`, pct: null as number | null, color: capSpace >= 0 ? "#4ade80" : "#FD4A48" },
              { label: "Roster Size", value: String(rosterPlayers.length), sub: "players", pct: rosterPlayers.length / ROSTER_SIZE, color: divisionColor },
              { label: "Draft Picks", value: String(ownerDraftPicks.length), sub: "on hand", pct: null as number | null, color: divisionColor },
            ].map((s) => (
              <div key={s.label} className="rounded-lg border border-border bg-secondary px-5 py-4 min-w-[110px] flex flex-col gap-1.5">
                <span className="text-[10px] font-bold tracking-[0.08em] uppercase text-muted-foreground">{s.label}</span>
                <span className="font-heading text-[34px] font-extrabold leading-none" style={{ color: s.color }}>{s.value}</span>
                <span className="text-[11px] text-muted-foreground">{s.sub}</span>
                {s.pct !== null && (
                  <div className="h-[3px] bg-border rounded-sm mt-0.5">
                    <div className="h-full rounded-sm" style={{ width: `${s.pct * 100}%`, backgroundColor: s.color }} />
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Mobile-only stat row */}
        <div className="sm:hidden flex gap-2 px-6 pb-6 overflow-x-auto">
          {[
            { label: "Salary", value: fmtDollar(rosterSalary), color: "var(--color-gold)" },
            { label: "Years", value: String(rosterYears), color: "var(--color-dark-knight)" },
            { label: "Cap Hit", value: fmtDollar(capHitTotal), color: "var(--color-ittwa)" },
            { label: "Cap Space", value: fmtDollar(capSpace), color: capSpace >= 0 ? "#4ade80" : "#FD4A48" },
            { label: "Roster", value: String(rosterPlayers.length), color: divisionColor },
            { label: "Picks", value: String(ownerDraftPicks.length), color: divisionColor },
          ].map((s) => (
            <div key={s.label} className="rounded-lg border border-border bg-secondary px-4 py-2 text-center shrink-0">
              <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-0.5">{s.label}</p>
              <p className="font-heading text-xl font-extrabold" style={{ color: s.color }}>{s.value}</p>
            </div>
          ))}
        </div>
      </div>

      {/* ── Roster ───────────────────────────────────────────────────────────── */}
      <Card>
        <CardHeader className="pb-3">
          <SectionTick label={`Roster (${rosterPlayers.length} players)`} />
        </CardHeader>
        <CardContent className="p-0">
          <RosterTable players={rosterPlayers} maxRosterSalary={maxRosterSalary} rosterSalary={rosterSalary} />
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      {/* ── Draft Picks ──────────────────────────────────────────────────────── */}
      <Card>
        <CardHeader className="pb-3">
          <SectionTick label="Draft Picks" />
        </CardHeader>
        <CardContent>
          {ownerDraftPicks.length === 0 ? (
            <p className="text-sm text-muted-foreground italic">No draft picks. Traded them all away, apparently.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="px-4 py-2 text-left font-medium">Name</th>
                    <th className="px-4 py-2 text-left font-medium">DP Original Owner</th>
                    <th className="px-4 py-2 text-right font-medium">Salary</th>
                    <th className="px-4 py-2 text-center font-medium">Years</th>
                  </tr>
                </thead>
                <tbody>
                  {ownerDraftPicks.map((dp, i) => (
                    <tr key={i} className="border-b border-border/50 hover:bg-accent/50 transition-colors">
                      <td className="px-4 py-2 font-medium">{dp.player}</td>
                      <td className="px-4 py-2 text-muted-foreground">
                        {dp.dpOriginalOwner ? (
                          <div className="flex items-center gap-1.5">
                            <div
                              className="w-5 h-5 rounded-md flex-shrink-0 flex items-center justify-center overflow-hidden"
                              style={{ background: "rgba(96,165,250,0.1)", border: "1px solid rgba(96,165,250,0.25)" }}
                            >
                              <SleeperAvatarImage
                                avatarId={ownerAvatars[dp.dpOriginalOwner]}
                                name={dp.dpOriginalOwner}
                                fallback={<span className="font-heading text-[7px] font-bold text-[#60a5fa]">{dp.dpOriginalOwner.slice(0, 2).toUpperCase()}</span>}
                              />
                            </div>
                            <OwnerLink name={dp.dpOriginalOwner} className="text-muted-foreground hover:text-foreground hover:underline underline-offset-2 transition-colors">{dp.dpOriginalOwner}</OwnerLink>
                          </div>
                        ) : "—"}
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums">
                        {dp.salary > 0 ? <span className="text-gold">{`$${dp.salary.toFixed(1)}`}</span> : <span className="text-muted-foreground">—</span>}
                      </td>
                      <td className="px-4 py-2 text-center tabular-nums">
                        {dp.years > 0 ? dp.years : <span className="text-muted-foreground">—</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* ── Schedule ─────────────────────────────────────────────────────────── */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <SectionTick label="Season Schedule" />
            <span className="font-heading text-lg font-bold text-muted-foreground">
              <span className="text-emerald-400">{schedule.filter(g => g.completed && g.myScore > g.oppScore).length}W</span>
              {" – "}
              <span className="text-ittwa">{schedule.filter(g => g.completed && g.myScore < g.oppScore).length}L</span>
            </span>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-card text-muted-foreground">
                  <th className="px-4 py-2 text-center font-medium w-12">Wk</th>
                  <th className="px-4 py-2 text-left font-medium">Opponent</th>
                  <th className="px-4 py-2 text-center font-medium">Score</th>
                  <th className="px-4 py-2 text-center font-medium w-10"></th>
                </tr>
              </thead>
              <tbody>
                {schedule.map((g) => {
                  const won = g.completed && g.myScore > g.oppScore;
                  const lost = g.completed && g.myScore < g.oppScore;
                  return (
                    <tr key={g.week} className="border-b border-border/50" style={{ background: won ? "rgba(74,222,128,0.03)" : lost ? "rgba(253,74,72,0.03)" : undefined }}>
                      <td className="px-4 py-2 text-center text-muted-foreground tabular-nums">W{g.week}</td>
                      <td className="px-4 py-2">
                        {g.opponent === "TBD" || g.opponent === "BYE" ? (
                          <span className="text-muted-foreground">{g.opponent}</span>
                        ) : (
                          <OwnerLink name={g.opponent} className="flex items-center gap-2 hover:opacity-80 transition-opacity">
                            <div
                              className="w-6 h-6 rounded-md flex-shrink-0 flex items-center justify-center overflow-hidden"
                              style={{ background: "rgba(96,165,250,0.1)", border: "1px solid rgba(96,165,250,0.25)" }}
                            >
                              <SleeperAvatarImage
                                avatarId={ownerAvatars[g.opponent]}
                                name={g.opponent}
                                fallback={<span className="font-heading text-[9px] font-bold text-[#60a5fa]">{g.opponent.slice(0, 2).toUpperCase()}</span>}
                              />
                            </div>
                            <span>{g.opponent}</span>
                          </OwnerLink>
                        )}
                      </td>
                      <td className="px-4 py-2 text-center tabular-nums">
                        {g.completed ? `${g.myScore.toFixed(2)} – ${g.oppScore.toFixed(2)}` : "—"}
                      </td>
                      <td className="px-4 py-2 text-center">
                        {won && <span className="text-emerald-400 font-bold">W</span>}
                        {lost && <span className="text-red-400 font-bold">L</span>}
                        {g.completed && !won && !lost && <span className="text-muted-foreground">T</span>}
                        {!g.completed && <span className="text-muted-foreground">—</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
      </div>

      {/* ── Cap Hits ─────────────────────────────────────────────────────────── */}
      <Card>
        <CardHeader className="pb-3">
          <SectionTick label="Cap Hits" />
        </CardHeader>
        <CardContent>
          {capHitEntries.length === 0 ? (
            <p className="text-sm text-muted-foreground italic">
              No open cap hits. Remarkable financial discipline from this franchise.
            </p>
          ) : (
            <CapHitsTable entries={capHitEntries} displaySeason={displaySeason} />
          )}
        </CardContent>
      </Card>

      {/* ── Trade History (streamed — needs full league history) ──────────────── */}
      <div>
        <Suspense fallback={<TradeHistorySkeleton />}>
          <OwnerTradeHistory
            ownerName={ownerName}
            nflPlayers={nflPlayers}
            allActiveContracts={allActiveContracts}
          />
        </Suspense>
      </div>
    </div>
    </OwnerAvatarsProvider>
  );
}

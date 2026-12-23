// ITTWA League Configuration

export const LEAGUE_ID = process.env.NEXT_PUBLIC_SLEEPER_LEAGUE_ID || "1351401929883807744";
export const GOOGLE_SHEETS_ID = process.env.NEXT_PUBLIC_GOOGLE_SHEETS_ID || "17kspYjtSNtiBuUxbdWYkHbP8Y5K7qs0nJ-D1VA-Wpwo";

export const SEASON_LEAGUE_IDS: Record<string, string> = {
  "2026": "1351401929883807744",
  "2025": "1215789390190624768",
  "2024": "1048335951803654144",
  "2023": "918205115247595520",
  "2022": "784874392973864960",
  "2021": "649992285311823872",
  "2020": "517158603993014272",
  "2019": "382790660568178688",
};

export const SALARY_CAP = 270;
export const YEARS_CAP = 60;
export const SALARY_FLOOR = 220;
export const FAAB_BUDGET = 100;
export const ROSTER_SIZE = 22;

// Sleeper display_name → ITTWA display name mapping
// Maps every Sleeper display name to "First Last" format used across the site.
export const USERNAME_OVERRIDES: Record<string, string> = {
  t11clancy: "Clancy",
  mdurkin5: "Durkin",
  bpeterson: "Peterson",
  braintrust: "HoganLamb",
  mschapman: "Chapman",
  breezy7: "Brown",
  TheresaHitsOnMe: "Williams",
  Lropc: "Collins",
  rbohne: "Bohne",
  zachkatz: "Katz",
  BooCake: "Albarran",
  SamCummings: "Cummings",
  // Legacy / alternate handles
  Rackalamb: "HoganLamb",
  HoganLamb: "HoganLamb",
};

// Division configuration — permanent, year-over-year
export const DIVISIONS: Record<string, string[]> = {
  Concussion: ["Clancy", "Collins", "Katz"],
  "Hey Arnold": ["Chapman", "Albarran", "Durkin"],
  Replacements: ["Peterson", "Cummings", "Bohne"],
  "Dark Knight Rises": ["HoganLamb", "Brown", "Williams"],
};

// Sleeper division number → division name
// Sleeper rosters have a settings.division field (1-4) that maps to these names.
// This is more reliable than matching display names which may differ from real names.
export const DIVISION_NUMBER_MAP: Record<number, string> = {
  1: "Concussion",
  2: "Hey Arnold",
  3: "Replacements",
  4: "Dark Knight Rises",
};

// Reverse lookup: display name → division
export const OWNER_DIVISION: Record<string, string> = {};
for (const [div, owners] of Object.entries(DIVISIONS)) {
  for (const owner of owners) {
    OWNER_DIVISION[owner] = div;
  }
}

// All owner display names
export const ALL_OWNERS = Object.values(DIVISIONS).flat();

// Owner last name mapping for Google Sheets → display name
export const OWNER_LAST_NAME_MAP: Record<string, string> = {
  Clancy: "Clancy",
  Collins: "Collins",
  Katz: "Katz",
  Chapman: "Chapman",
  Albarran: "Albarran",
  Durkin: "Durkin",
  Peterson: "Peterson",
  Cummings: "Cummings",
  Bohne: "Bohne",
  Lamb: "HoganLamb",
  Brown: "Brown",
  Williams: "Williams",
  Hogan: "HoganLamb",
  HoganLamb: "HoganLamb",
};

// Rookie draft pick contract values — hardcoded per league rules
export const ROOKIE_PICK_CONTRACTS: Record<string, { years: number; salary: number }> = {
  "1.01": { years: 4, salary: 14 },
  "1.02": { years: 4, salary: 13 },
  "1.03": { years: 4, salary: 12 },
  "1.04": { years: 4, salary: 11 },
  "1.05": { years: 4, salary: 10 },
  "1.06": { years: 4, salary: 9 },
  "1.07": { years: 4, salary: 8 },
  "1.08": { years: 4, salary: 8 },
  "1.09": { years: 4, salary: 8 },
  "1.10": { years: 4, salary: 8 },
  "1.11": { years: 4, salary: 8 },
  "1.12": { years: 4, salary: 8 },
  "2.01": { years: 4, salary: 7 },
  "2.02": { years: 4, salary: 6 },
  "2.03": { years: 4, salary: 5 },
  "2.04": { years: 4, salary: 4 },
  "2.05": { years: 4, salary: 3 },
  "2.06": { years: 4, salary: 2 },
  "2.07": { years: 4, salary: 2 },
  "2.08": { years: 4, salary: 2 },
  "2.09": { years: 4, salary: 2 },
  "2.10": { years: 4, salary: 2 },
  "2.11": { years: 4, salary: 2 },
  "2.12": { years: 4, salary: 2 },
};

// Contract value multipliers by years remaining
// Used for FA bidding and contract valuation
export const CONTRACT_VALUE_MULTIPLIERS: Record<number, number> = {
  0: 0,    // Mid-season pickup — no contract value
  1: 1.0,
  2: 1.4,
  3: 1.7,
  4: 1.9,
  5: 2.0,
};

// Annual auction date — update each season before the new year kicks off.
// League convention: the third Tuesday of August.
export const AUCTION_DATE = new Date("2027-08-17");

// Payout structure
export const PAYOUTS = {
  first: 1250,
  second: 300,
  third: 150,
  pointsLeader: 100,
};

// API base URL
export const SLEEPER_API_BASE = "https://api.sleeper.app/v1";

// Cache tags for on-demand invalidation.
// Every Sleeper fetch carries `sleeper`, every Google Sheets fetch carries
// `sheets`, and the derived unstable_cache entries carry whichever source they
// are built from. The footer "Refresh" button expires both tags so a commish
// who just made a trade doesn't have to wait out the revalidate window.
export const CACHE_TAGS = {
  sleeper: "sleeper",
  sheets: "sheets",
} as const;

// Revalidation intervals (seconds)
export const REVALIDATE = {
  players: 86400,      // 24 hours
  roster: 600,         // 10 minutes — keep roster moves (adds/drops/trades) fresh
  matchups: 300,       // 5 minutes
  sheets: 60,          // 1 minute
  finishedSeason: 604800, // 7 days — past seasons never change (see leagueRevalidate)
} as const;

// A season's league is finished once a newer season's league is the current
// one. Its matchups, transactions, rosters and drafts are final, so refetching
// them every 5–10 minutes only burns CPU. Unknown league IDs count as live.
export function isFinishedSeasonLeague(
  leagueId: string,
  currentLeagueId: string = LEAGUE_ID,
): boolean {
  const seasons = Object.keys(SEASON_LEAGUE_IDS).sort();
  const seasonOf = (id: string) => seasons.find((s) => SEASON_LEAGUE_IDS[s] === id);
  const season = seasonOf(leagueId);
  const currentSeason = seasonOf(currentLeagueId) ?? seasons[seasons.length - 1];
  return season !== undefined && season < currentSeason;
}

// Revalidate window for a league-scoped Sleeper fetch: `live` for the current
// season, 7 days for finished ones. The footer Refresh button still expires
// both, because every Sleeper fetch carries the `sleeper` tag.
export function leagueRevalidate(leagueId: string, live: number): number {
  return isFinishedSeasonLeague(leagueId) ? REVALIDATE.finishedSeason : live;
}

// NFL team abbreviation → full name
export const NFL_TEAMS: Record<string, string> = {
  ARI: "Arizona Cardinals",
  ATL: "Atlanta Falcons",
  BAL: "Baltimore Ravens",
  BUF: "Buffalo Bills",
  CAR: "Carolina Panthers",
  CHI: "Chicago Bears",
  CIN: "Cincinnati Bengals",
  CLE: "Cleveland Browns",
  DAL: "Dallas Cowboys",
  DEN: "Denver Broncos",
  DET: "Detroit Lions",
  GB: "Green Bay Packers",
  HOU: "Houston Texans",
  IND: "Indianapolis Colts",
  JAX: "Jacksonville Jaguars",
  KC: "Kansas City Chiefs",
  LAC: "Los Angeles Chargers",
  LAR: "Los Angeles Rams",
  LV: "Las Vegas Raiders",
  MIA: "Miami Dolphins",
  MIN: "Minnesota Vikings",
  NE: "New England Patriots",
  NO: "New Orleans Saints",
  NYG: "New York Giants",
  NYJ: "New York Jets",
  PHI: "Philadelphia Eagles",
  PIT: "Pittsburgh Steelers",
  SEA: "Seattle Seahawks",
  SF: "San Francisco 49ers",
  TB: "Tampa Bay Buccaneers",
  TEN: "Tennessee Titans",
  WAS: "Washington Commanders",
};

import { describe, it, expect } from "vitest";
import { SEASON_LEAGUE_IDS, REVALIDATE, isFinishedSeasonLeague, leagueRevalidate } from "./config";

const seasons = Object.keys(SEASON_LEAGUE_IDS).sort();
const latest = SEASON_LEAGUE_IDS[seasons[seasons.length - 1]];
const previous = SEASON_LEAGUE_IDS[seasons[seasons.length - 2]];

describe("isFinishedSeasonLeague", () => {
  it("treats only seasons before the current league's as finished", () => {
    expect(isFinishedSeasonLeague(latest, latest)).toBe(false);
    expect(isFinishedSeasonLeague(previous, latest)).toBe(true);
  });

  it("keeps the current league live even when a newer season is already configured", () => {
    expect(isFinishedSeasonLeague(previous, previous)).toBe(false);
    expect(isFinishedSeasonLeague(latest, previous)).toBe(false);
  });

  it("treats unknown leagues as live, and falls back to the newest season as current", () => {
    expect(isFinishedSeasonLeague("nope", latest)).toBe(false);
    expect(isFinishedSeasonLeague(previous, "nope")).toBe(true);
    expect(isFinishedSeasonLeague(latest, "nope")).toBe(false);
  });
});

describe("leagueRevalidate", () => {
  it("uses the live window for the current season and the long one for old seasons", () => {
    expect(leagueRevalidate(latest, 300)).toBe(300);
    expect(leagueRevalidate(SEASON_LEAGUE_IDS[seasons[0]], 300)).toBe(REVALIDATE.finishedSeason);
  });
});

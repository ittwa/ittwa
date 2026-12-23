import { describe, it, expect } from "vitest";
import { slimSeasonStats } from "./player-stats";

describe("slimSeasonStats", () => {
  it("keeps only gp/team/pos and drops players who never appeared", () => {
    expect(
      slimSeasonStats({
        "1": { gp: 16, team: "KC", tm: "XX", pos: "QB", pass_yd: 4800 },
        "2": { gp: 3, tm: "BUF", rec: 4 },
        "3": { gp: 0, team: "NYJ" },
        "4": { rec: 1 },
        "5": null,
      }),
    ).toEqual({
      "1": { gp: 16, team: "KC", pos: "QB" },
      "2": { gp: 3, team: "BUF" },
    });
  });
});

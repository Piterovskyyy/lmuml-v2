package pl.lmuml.football.matches;

import java.util.List;
import java.util.UUID;

import com.fasterxml.jackson.annotation.JsonInclude;

record MatchPreviewSummary(UUID matchId, boolean lineupsAvailable, Team home, Team away) {
    @JsonInclude(JsonInclude.Include.ALWAYS)
    record Team(String form, LeaguePosition leaguePosition, Integer missing, Integer questionable,
                List<RecentTeamMatch> recentMatches) {
        Team {
            recentMatches = List.copyOf(recentMatches);
        }

        boolean hasSummaryData() {
            return form != null || leaguePosition != null || !recentMatches.isEmpty()
                    || (missing != null && missing > 0) || (questionable != null && questionable > 0);
        }
    }

    record LeaguePosition(String leagueName, int position) {}

    boolean hasSummaryData() { return lineupsAvailable || home.hasSummaryData() || away.hasSummaryData(); }
}

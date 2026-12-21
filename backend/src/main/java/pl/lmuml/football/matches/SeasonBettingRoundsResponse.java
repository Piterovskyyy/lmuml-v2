package pl.lmuml.football.matches;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import com.fasterxml.jackson.annotation.JsonInclude;
import pl.lmuml.football.matches.SeasonMatchesResponse.Competition;
import pl.lmuml.football.matches.SeasonMatchesResponse.MatchItem;
import pl.lmuml.football.matches.SeasonMatchesResponse.Season;

record SeasonBettingRoundsResponse(Season season, Competition competition, List<BettingRound> rounds,
        Instant fixturesCapturedAt, long fixturesRevision) {
    SeasonBettingRoundsResponse {
        rounds = List.copyOf(rounds);
    }

    record BettingRound(UUID id, int number, String name, Instant publishedAt, boolean awaitingFinal,
            List<MatchItem> matches,
            @JsonInclude(JsonInclude.Include.NON_EMPTY) List<MatchPreviewSummary> previewSummaries,
            @JsonInclude(JsonInclude.Include.NON_EMPTY) List<ModelForecast> modelForecasts) {
        BettingRound {
            matches = List.copyOf(matches);
            previewSummaries = List.copyOf(previewSummaries);
            modelForecasts = List.copyOf(modelForecasts);
        }
    }

    record ModelForecast(UUID matchId, Instant capturedAt, int home, int draw, int away) {}
}

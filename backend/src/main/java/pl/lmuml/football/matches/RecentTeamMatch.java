package pl.lmuml.football.matches;

import java.time.Instant;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonProperty;

@JsonInclude(JsonInclude.Include.ALWAYS)
public record RecentTeamMatch(long fixtureId, String opponentName, String opponentLogoUrl, String competition,
                              Instant kickoffAt, int goalsFor, int goalsAgainst, Result result,
                              Integer penaltyGoalsFor, Integer penaltyGoalsAgainst) {
    public enum Result {
        @JsonProperty("W") WIN,
        @JsonProperty("D") DRAW,
        @JsonProperty("L") LOSS
    }
}

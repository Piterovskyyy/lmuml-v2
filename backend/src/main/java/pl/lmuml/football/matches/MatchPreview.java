package pl.lmuml.football.matches;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import com.fasterxml.jackson.annotation.JsonInclude;

@JsonInclude(JsonInclude.Include.ALWAYS)
public record MatchPreview(UUID matchId, HeadToHead headToHead, TeamForm homeForm, TeamForm awayForm,
                           Absences absences) {

    public record HeadToHead(Instant capturedAt, List<PastMatch> items) {
        public HeadToHead {
            items = List.copyOf(items);
        }
    }

    public record PastMatch(Instant kickoffAt, String competition, String homeTeam, String awayTeam,
                            int homeGoals, int awayGoals) {}

    @JsonInclude(JsonInclude.Include.ALWAYS)
    public record TeamForm(Instant capturedAt, String recentForm, Integer played, Integer won, Integer drawn,
                           Integer lost, Integer goalsFor, Integer goalsAgainst, Integer cleanSheets) {}

    public record Absences(Instant capturedAt, List<Absence> items) {
        public Absences {
            items = List.copyOf(items);
        }
    }

    @JsonInclude(JsonInclude.Include.ALWAYS)
    public record Absence(Side side, String playerName, Availability status, String reason, String photoUrl) {}

    public enum Side { HOME, AWAY }

    public enum Availability { MISSING, QUESTIONABLE, UNKNOWN }
}

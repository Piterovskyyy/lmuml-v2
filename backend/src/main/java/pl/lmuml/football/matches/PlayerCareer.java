package pl.lmuml.football.matches;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

import com.fasterxml.jackson.annotation.JsonInclude;

@JsonInclude(JsonInclude.Include.ALWAYS)
public record PlayerCareer(long playerId, Snapshot<Team> teams, Snapshot<Transfer> transfers,
                           Profile profile, Snapshot<FootballTrophy> trophies, Snapshot<Absence> absences,
                           SeasonPerformance seasonPerformance) {
    @JsonInclude(JsonInclude.Include.ALWAYS)
    public record Profile(String firstName, String lastName, LocalDate birthDate, String birthPlace,
                          String birthCountry, Integer heightCm, Integer weightKg, Instant capturedAt) {}

    public record Snapshot<T>(Instant capturedAt, List<T> items) {
        public Snapshot {
            items = List.copyOf(items);
        }
    }

    @JsonInclude(JsonInclude.Include.ALWAYS)
    public record Team(long id, String name, String logoUrl, List<Integer> seasons) {
        public Team {
            seasons = List.copyOf(seasons);
        }
    }

    @JsonInclude(JsonInclude.Include.ALWAYS)
    public record Club(long id, String name, String logoUrl) {}

    @JsonInclude(JsonInclude.Include.ALWAYS)
    public record Transfer(LocalDate date, String type, Club from, Club to) {}

    @JsonInclude(JsonInclude.Include.ALWAYS)
    public record Absence(String reason, LocalDate startDate, LocalDate endDate) {}

    public record SeasonPerformance(String competitionName, List<SeasonResult> items) {
        public SeasonPerformance {
            items = List.copyOf(items);
        }
    }

    @JsonInclude(JsonInclude.Include.ALWAYS)
    public record SeasonResult(int year, Club team, Integer appearances, Integer goals, Integer assists,
                               Integer minutes) {}
}

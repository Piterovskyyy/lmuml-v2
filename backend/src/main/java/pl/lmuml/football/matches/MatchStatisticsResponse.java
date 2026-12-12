package pl.lmuml.football.matches;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import com.fasterxml.jackson.annotation.JsonInclude;

record MatchStatisticsResponse(UUID matchId, Instant capturedAt, TeamStatistics home, TeamStatistics away,
        @JsonInclude(JsonInclude.Include.NON_EMPTY) List<PeriodStatistics> periods) {

    MatchStatisticsResponse {
        periods = List.copyOf(periods);
    }

    enum Period { FULL_MATCH, FIRST_HALF, SECOND_HALF }

    record PeriodStatistics(Period period, Instant capturedAt, TeamStatistics home, TeamStatistics away) {}

    record TeamStatistics(Integer shotsTotal, Integer shotsOnTarget, BigDecimal possessionPercent,
            Integer corners, Integer fouls, Integer saves) {}
}

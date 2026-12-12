package pl.lmuml.football.matches;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import javax.sql.DataSource;

import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

@Component
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
final class SeasonStandingsHistoryQuery {

    private final JdbcClient jdbc;

    SeasonStandingsHistoryQuery(DataSource dataSource) {
        this.jdbc = JdbcClient.create(dataSource);
    }

    Optional<History> find(String seasonCode, UUID teamId) {
        return jdbc.sql("""
                SELECT history.captured_at, history.position, history.played, history.points
                FROM lmuml.seasons season
                LEFT JOIN lmuml.season_standings_history history
                  ON history.season_id = season.id AND history.team_id = :teamId
                WHERE season.code = :seasonCode
                ORDER BY history.captured_at
                """)
                .param("seasonCode", seasonCode)
                .param("teamId", teamId)
                .query(result -> {
                    if (!result.next()) return Optional.empty();
                    var observations = new ArrayList<Observation>();
                    do {
                        var time = result.getObject("captured_at", OffsetDateTime.class);
                        if (time != null) {
                            observations.add(new Observation(time.toInstant(), result.getInt("position"),
                                    result.getInt("played"), result.getInt("points")));
                        }
                    } while (result.next());
                    return Optional.of(new History(seasonCode, teamId, List.copyOf(observations)));
                });
    }

    record History(String seasonCode, UUID teamId, List<Observation> observations) {}

    record Observation(Instant capturedAt, int position, int played, int points) {}
}

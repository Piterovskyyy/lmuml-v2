package pl.lmuml.player;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import javax.sql.DataSource;

import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
class PredictionChanges {
    private final JdbcClient jdbc;

    PredictionChanges(DataSource source) {
        jdbc = JdbcClient.create(source);
    }

    List<Change> forPlayer(UUID playerId, UUID roundId) {
        return jdbc.sql("""
                SELECT c.action, c.recorded_at, home.name AS home_name, away.name AS away_name,
                       c.home_goals, c.away_goals
                FROM lmuml.betting_rounds r
                JOIN lmuml.betting_round_groups g ON g.betting_round_id = r.id
                JOIN lmuml.betting_round_matches m ON m.season_id = g.season_id AND m.group_key = g.group_key
                JOIN lmuml.prediction_changes c ON c.match_id = m.match_id
                JOIN lmuml.teams home ON home.id = c.home_team_id
                JOIN lmuml.teams away ON away.id = c.away_team_id
                WHERE r.id = :round AND r.published_at IS NOT NULL AND c.player_id = :player
                ORDER BY c.id DESC
                """).param("round", roundId).param("player", playerId)
                .query((row, index) -> {
                    var at = row.getObject("recorded_at", OffsetDateTime.class);
                    return new Change(Action.valueOf(row.getString("action")), at == null ? null : at.toInstant(),
                            row.getString("home_name"), row.getString("away_name"),
                            row.getInt("home_goals"), row.getInt("away_goals"));
                }).list();
    }

    enum Action { INITIAL, SAVED, CHANGED, WITHDRAWN }

    record Change(Action action, Instant recordedAt, String homeName, String awayName, int homeGoals, int awayGoals) {}
}

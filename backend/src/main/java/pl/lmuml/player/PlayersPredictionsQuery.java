package pl.lmuml.player;

import java.nio.charset.StandardCharsets;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import javax.sql.DataSource;

import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

import pl.lmuml.football.seasons.SeasonFixturesLock;
import pl.lmuml.player.PlayerPredictionsStore.ScoredPrediction;

@Repository
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
class PlayersPredictionsQuery {

    private static final String SELECT_PLAYERS_PREDICTIONS = PublishedPredictionMatches.ROUND_REVEAL_CTES + """
            , revealed_predictions AS (
                SELECT prediction.player_id, prediction.match_id, prediction.home_goals, prediction.away_goals,
                       m.kickoff_at, m.provider_status, m.fulltime_home, m.fulltime_away, m.live_home, m.live_away
                FROM revealed_matches m
                JOIN lmuml.current_player_predictions prediction ON prediction.match_id = m.match_id
            ), participants AS (
                SELECT DISTINCT p.id, p.display_name
                FROM lmuml.players p
                JOIN lmuml.current_player_predictions prediction ON prediction.player_id = p.id
                JOIN round_matches m ON m.match_id = prediction.match_id
                WHERE :signedIn OR EXISTS (
                    SELECT 1 FROM revealed_predictions revealed WHERE revealed.player_id = p.id
                )
            )
            SELECT r.id AS round_id, checked_at.server_now, p.id AS player_id, p.display_name,
                   prediction.match_id, prediction.home_goals, prediction.away_goals,
                   prediction.provider_status, prediction.live_home, prediction.live_away,
                   prediction.fulltime_home AS regulation_home, prediction.fulltime_away AS regulation_away
            FROM selected_round r CROSS JOIN checked_at
            LEFT JOIN participants p ON TRUE
            LEFT JOIN revealed_predictions prediction ON prediction.player_id = p.id
            ORDER BY p.display_name, p.id, prediction.kickoff_at, prediction.match_id
            """;

    private final JdbcClient jdbc;

    PlayersPredictionsQuery(DataSource source) {
        jdbc = JdbcClient.create(source);
    }

    @Transactional(readOnly = true)
    Optional<ReadResult> find(UUID roundId, UUID currentPlayerId) {
        SeasonFixturesLock.shareForRound(jdbc, roundId);
        return jdbc.sql(SELECT_PLAYERS_PREDICTIONS)
                .param("roundId", roundId)
                .param("signedIn", currentPlayerId != null)
                .query(rows -> {
                    return readPlayers(rows, currentPlayerId);
                });
    }

    private static Optional<ReadResult> readPlayers(ResultSet rows, UUID currentPlayerId) throws SQLException {
        if (!rows.next()) return Optional.empty();
        UUID roundId = rows.getObject("round_id", UUID.class);
        Instant serverNow = rows.getObject("server_now", OffsetDateTime.class).toInstant();
        var players = new ArrayList<Player>();
        boolean hasRow = true;
        while (hasRow) {
            UUID playerId = rows.getObject("player_id", UUID.class);
            if (playerId == null) break;
            String displayName = rows.getString("display_name");
            var predictions = new ArrayList<ScoredPrediction>();
            do {
                UUID matchId = rows.getObject("match_id", UUID.class);
                if (matchId != null) predictions.add(PlayerPredictionsStore.sharedPrediction(rows, matchId));
            } while ((hasRow = rows.next()) && playerId.equals(rows.getObject("player_id", UUID.class)));
            UUID visibleId = currentPlayerId == null
                    ? UUID.nameUUIDFromBytes((roundId + "/" + playerId).getBytes(StandardCharsets.UTF_8))
                    : playerId;
            players.add(new Player(visibleId, displayName, playerId.equals(currentPlayerId), List.copyOf(predictions)));
        }
        return Optional.of(new ReadResult(roundId, serverNow, List.copyOf(players)));
    }

    record ReadResult(UUID roundId, Instant serverNow, List<Player> players) {}
    record Player(UUID id, String displayName, boolean isCurrentPlayer, List<ScoredPrediction> predictions) {}
}

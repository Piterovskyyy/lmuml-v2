package pl.lmuml.player;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Collectors;
import javax.sql.DataSource;

import com.fasterxml.jackson.annotation.JsonInclude;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.jdbc.core.ResultSetExtractor;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

import pl.lmuml.player.PredictionLeaderboard.PlayerTotal;
import pl.lmuml.player.PredictionLeaderboard.Sort;

@Repository
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
class RoundRecapQuery {

    private final JdbcClient jdbc;
    private final TransactionTemplate read;
    private final SharedRead<String, Optional<SeasonRecap>> recaps = new SharedRead<>();

    RoundRecapQuery(DataSource source, PlatformTransactionManager transactions) {
        jdbc = JdbcClient.create(source);
        read = new TransactionTemplate(transactions);
        read.setReadOnly(true);
        read.setIsolationLevel(TransactionDefinition.ISOLATION_REPEATABLE_READ);
        // A read that hangs would hold up everyone waiting for the next one.
        read.setTimeout((int) SharedRead.LONGEST_WAIT.toSeconds());
    }

    Optional<Response> find(String seasonCode, UUID currentPlayerId) {
        return recaps.get(seasonCode, () -> readRecap(seasonCode))
                .map(season -> new Response(season.seenBy(currentPlayerId)));
    }

    private Optional<SeasonRecap> readRecap(String seasonCode) {
        return read.execute(transaction -> jdbc.sql("SELECT id FROM lmuml.seasons WHERE code = :seasonCode")
                .param("seasonCode", seasonCode)
                .query(UUID.class).optional()
                .map(seasonId -> latestCompletedRound(seasonId).map(round -> summarize(seasonId, round))
                        .orElse(SeasonRecap.NONE)));
    }

    private Optional<Round> latestCompletedRound(UUID seasonId) {
        return PublishedPredictionMatches.inSeason(jdbc, seasonId, null, """
                SELECT m.round_id, m.round_number, m.round_name
                FROM published_matches m
                WHERE NOT EXISTS (
                    SELECT 1 FROM lmuml.betting_round_groups g
                    LEFT JOIN lmuml.betting_round_matches rm
                      ON rm.season_id = g.season_id AND rm.group_key = g.group_key
                    WHERE g.betting_round_id = m.round_id AND g.season_id = :seasonId
                      AND %s
                )
                GROUP BY m.round_id, m.round_number, m.round_name
                HAVING BOOL_AND(m.provider_status IN ('CANC', 'AWD', 'WO')
                                OR (m.started AND m.has_regulation_result) IS TRUE)
                ORDER BY m.round_number DESC
                LIMIT 1
                """.formatted(pl.lmuml.bettingrounds.FinalReservation.PENDING))
                .query((row, index) -> new Round(row.getObject("round_id", UUID.class),
                        row.getInt("round_number"), row.getString("round_name")))
                .optional();
    }

    private SeasonRecap summarize(UUID seasonId, Round round) {
        ResultSetExtractor<SeasonRecap> totals = rows -> summarize(rows, round);
        return PublishedPredictionMatches.inSeason(jdbc, seasonId, null, """
                SELECT m.id AS match_id, m.round_number, m.provider_status, m.fulltime_home, m.fulltime_away,
                       p.id AS player_id, p.display_name, prediction.home_goals, prediction.away_goals,
                       home.name AS home_team_name, away.name AS away_team_name
                FROM published_matches m
                JOIN lmuml.current_player_predictions prediction ON prediction.match_id = m.id
                JOIN lmuml.players p ON p.id = prediction.player_id
                JOIN lmuml.teams home ON home.id = m.home_team_id
                JOIN lmuml.teams away ON away.id = m.away_team_id
                WHERE m.started AND m.has_regulation_result AND m.round_number <= :roundNumber
                ORDER BY m.kickoff_at, m.id
                """).param("roundNumber", round.number()).query(totals);
    }

    private static SeasonRecap summarize(ResultSet rows, Round round) throws SQLException {
        var earlierTotals = new HashMap<UUID, PlayerTotal>();
        var roundTotals = new HashMap<UUID, PlayerTotal>();
        var bestMatches = new HashMap<UUID, BestMatch>();
        while (rows.next()) {
            var result = PredictionScoring.settle(rows.getInt("home_goals"), rows.getInt("away_goals"),
                    rows.getString("provider_status"), rows.getObject("fulltime_home", Integer.class),
                    rows.getObject("fulltime_away", Integer.class));
            if (result.isEmpty()) continue;

            var playerId = rows.getObject("player_id", UUID.class);
            var score = PlayerTotal.from(playerId, rows.getString("display_name"), result.get(), 0);
            boolean inRound = rows.getInt("round_number") == round.number();
            var totals = inRound ? roundTotals : earlierTotals;
            totals.merge(playerId, score, PlayerTotal::add);
            if (inRound) {
                var match = new BestMatch(rows.getObject("match_id", UUID.class), rows.getString("home_team_name"),
                        rows.getString("away_team_name"), score.points());
                // The earliest match wins a tie.
                bestMatches.merge(playerId, match, (best, next) -> next.points() > best.points() ? next : best);
            }
        }

        var roundPlacements = PredictionLeaderboard.rank(roundTotals.values(), Sort.POINTS);
        var winners = roundPlacements.stream()
                .takeWhile(placement -> placement.position() == 1)
                .map(placement -> new Winner(placement.player().displayName(), placement.player().points()))
                .toList();
        var before = PredictionLeaderboard.rank(earlierTotals.values(), Sort.POINTS).stream()
                .collect(Collectors.toMap(placement -> placement.player().playerId(), PredictionLeaderboard.Placement::position));
        roundTotals.forEach((id, score) -> earlierTotals.merge(id, score, PlayerTotal::add));
        var climbers = PredictionLeaderboard.rank(earlierTotals.values(), Sort.POINTS).stream()
                .map(placement -> new Climber(placement.player().displayName(),
                        before.getOrDefault(placement.player().playerId(), placement.position()) - placement.position()))
                .filter(climber -> climber.placesGained() > 0)
                .toList();
        int biggestGain = climbers.stream().mapToInt(Climber::placesGained).max().orElse(0);
        var biggestClimbers = climbers.stream().filter(climber -> climber.placesGained() == biggestGain).toList();
        var personal = roundPlacements.stream().collect(Collectors.toMap(placement -> placement.player().playerId(),
                placement -> new Personal(placement.player().points(), placement.position(),
                        before.get(placement.player().playerId()), bestMatches.get(placement.player().playerId()))));
        return new SeasonRecap(new Recap(round, winners, biggestClimbers, null), personal);
    }

    /** Everyone's results of a round. {@link #seenBy} picks the one the reader may get. */
    private record SeasonRecap(Recap shared, Map<UUID, Personal> personal) {
        static final SeasonRecap NONE = new SeasonRecap(null, Map.of());

        Recap seenBy(UUID playerId) {
            if (shared == null || playerId == null) return shared;
            return new Recap(shared.round(), shared.winners(), shared.biggestClimbers(), personal.get(playerId));
        }
    }

    record Response(@JsonInclude(JsonInclude.Include.ALWAYS) Recap recap) {}
    record Recap(Round round, List<Winner> winners, List<Climber> biggestClimbers,
            @JsonInclude(JsonInclude.Include.ALWAYS) Personal personal) {}
    record Round(UUID id, int number, String name) {}
    record Winner(String displayName, long points) {}
    record Climber(String displayName, int placesGained) {}
    /** position covers this round only; previousPosition is the season ranking before it, null without earlier points. */
    record Personal(long points, int position, Integer previousPosition, BestMatch bestMatch) {}
    record BestMatch(UUID matchId, String homeTeamName, String awayTeamName, long points) {}
}

package pl.lmuml.player;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Supplier;
import javax.sql.DataSource;

import com.fasterxml.jackson.annotation.JsonInclude;

import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.support.SqlArrayValue;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import pl.lmuml.football.seasons.SeasonFixturesLock;

@Repository
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
class PlayerPredictionsStore {

    private static final String FIND_PREDICTIONS = PublishedPredictionMatches.ROUND_REVEAL_CTES + """
            , outcome_counts AS (
                SELECT p.match_id,
                       count(*) FILTER (WHERE p.home_goals > p.away_goals) AS home_count,
                       count(*) FILTER (WHERE p.home_goals = p.away_goals) AS draw_count,
                       count(*) FILTER (WHERE p.home_goals < p.away_goals) AS away_count
                FROM revealed_matches m
                JOIN lmuml.current_player_predictions p ON p.match_id = m.match_id
                GROUP BY p.match_id
            )
            SELECT m.match_id, p.match_id IS NOT NULL AS has_prediction, p.home_goals, p.away_goals,
                   checked_at.server_now, m.provider_status, m.fulltime_home AS regulation_home,
                   m.fulltime_away AS regulation_away, c.match_id IS NOT NULL AS has_outcome_counts,
                   m.kickoff_at <= checked_at.server_now AS started,
                   p.home_team_id, p.away_team_id, p.revision,
                   (p.home_team_id <> m.home_team_id OR p.away_team_id <> m.away_team_id) AS participants_changed,
                   m.live_home, m.live_away, c.home_count, c.draw_count, c.away_count
            FROM selected_round CROSS JOIN checked_at
            LEFT JOIN round_matches m ON TRUE
            LEFT JOIN lmuml.player_predictions p ON p.match_id = m.match_id AND p.player_id = :playerId
            LEFT JOIN outcome_counts c ON c.match_id = m.match_id
            ORDER BY m.match_id
            """;

    private static final String ROUND_WRITE_CTES = """
            round_matches AS (
                SELECT rm.match_id, m.provider_status, m.kickoff_at, m.predictions_locked, m.home_team_id, m.away_team_id
                FROM lmuml.betting_round_groups g
                JOIN lmuml.betting_round_matches rm USING (season_id, group_key)
                JOIN lmuml.matches m ON m.id = rm.match_id
                WHERE g.betting_round_id = :roundId
            ),
            checked_at AS MATERIALIZED (
                SELECT clock_timestamp() AS server_now
            ),
            open_matches AS (
                SELECT match_id, home_team_id, away_team_id
                FROM round_matches CROSS JOIN checked_at
                WHERE NOT predictions_locked AND provider_status = 'NS' AND kickoff_at > server_now
            ),
            stored AS (
                SELECT p.match_id, p.revision
                FROM lmuml.player_predictions p JOIN submitted USING (match_id)
                WHERE p.player_id = :playerId
            ),
            """;

    private static final String SAVE_PREDICTIONS = """
            WITH submitted AS (
                SELECT *
                FROM unnest(CAST(:matchIds AS uuid[]), CAST(:homeTeamIds AS uuid[]), CAST(:awayTeamIds AS uuid[]),
                            CAST(:homeGoals AS integer[]), CAST(:awayGoals AS integer[]), CAST(:revisions AS uuid[]))
                    WITH ORDINALITY AS scores(match_id, home_team_id, away_team_id, home_goals, away_goals,
                                              expected_revision, position)
            ),
            """ + ROUND_WRITE_CTES + """
            saved AS (
                INSERT INTO lmuml.player_predictions AS prediction
                    (player_id, match_id, home_team_id, away_team_id, home_goals, away_goals)
                SELECT :playerId, match_id, home_team_id, away_team_id, submitted.home_goals, submitted.away_goals
                FROM submitted JOIN open_matches USING (match_id, home_team_id, away_team_id)
                LEFT JOIN stored USING (match_id)
                WHERE stored.revision IS NOT DISTINCT FROM submitted.expected_revision
                ON CONFLICT (player_id, match_id) DO UPDATE
                    SET home_team_id = EXCLUDED.home_team_id, away_team_id = EXCLUDED.away_team_id,
                        home_goals = EXCLUDED.home_goals, away_goals = EXCLUDED.away_goals,
                        revision = EXCLUDED.revision
                    WHERE prediction.revision = (SELECT expected_revision FROM submitted
                                                 WHERE match_id = EXCLUDED.match_id)
                RETURNING player_id, match_id, home_team_id, away_team_id, home_goals, away_goals, revision
            ),
            recorded AS (
                INSERT INTO lmuml.prediction_changes
                    (player_id, match_id, home_team_id, away_team_id, home_goals, away_goals,
                     revision, action, recorded_at)
                SELECT s.player_id, s.match_id, s.home_team_id, s.away_team_id, s.home_goals, s.away_goals,
                       s.revision, CASE WHEN stored.revision IS NULL THEN 'SAVED' ELSE 'CHANGED' END, server_now
                FROM saved s LEFT JOIN stored USING (match_id) CROSS JOIN checked_at
            )
            SELECT submitted.match_id, submitted.home_goals, submitted.away_goals, checked_at.server_now,
                saved.revision,
                CASE
                    WHEN round_matches.match_id IS NULL THEN 'NOT_IN_ROUND'
                    WHEN open_matches.match_id IS NULL THEN 'LOCKED'
                    WHEN (open_matches.home_team_id, open_matches.away_team_id)
                      <> (submitted.home_team_id, submitted.away_team_id) THEN 'PARTICIPANTS_CHANGED'
                    ELSE 'PREDICTION_CHANGED'
                END AS rejection_reason
            FROM submitted
            LEFT JOIN round_matches USING (match_id)
            LEFT JOIN open_matches USING (match_id)
            LEFT JOIN saved USING (match_id)
            CROSS JOIN checked_at
            ORDER BY submitted.position
            """;

    // An absent row makes retries idempotent; another revision must never be deleted.
    private static final String WITHDRAW_PREDICTIONS = """
            WITH submitted AS (
                SELECT *
                FROM unnest(CAST(:matchIds AS uuid[]), CAST(:revisions AS uuid[]))
                    WITH ORDINALITY AS ids(match_id, expected_revision, position)
            ),
            """ + ROUND_WRITE_CTES + """
            withdrawn AS (
                DELETE FROM lmuml.player_predictions prediction
                USING submitted, open_matches
                WHERE prediction.match_id = submitted.match_id
                  AND prediction.match_id = open_matches.match_id AND prediction.player_id = :playerId
                  AND prediction.revision = submitted.expected_revision
                RETURNING prediction.*
            ),
            recorded AS (
                INSERT INTO lmuml.prediction_changes
                    (player_id, match_id, home_team_id, away_team_id, home_goals, away_goals,
                     revision, action, recorded_at)
                SELECT player_id, match_id, home_team_id, away_team_id, home_goals, away_goals,
                       revision, 'WITHDRAWN', server_now
                FROM withdrawn CROSS JOIN checked_at
            )
            SELECT submitted.match_id, checked_at.server_now, CASE
                WHEN round_matches.match_id IS NULL THEN 'NOT_IN_ROUND'
                WHEN open_matches.match_id IS NULL THEN 'LOCKED'
                WHEN withdrawn.match_id IS NOT NULL OR stored.match_id IS NULL THEN 'WITHDRAWN'
                ELSE 'PREDICTION_CHANGED'
            END AS status
            FROM submitted CROSS JOIN checked_at
            LEFT JOIN round_matches USING (match_id)
            LEFT JOIN open_matches USING (match_id)
            LEFT JOIN stored USING (match_id)
            LEFT JOIN withdrawn USING (match_id)
            ORDER BY submitted.position
            """;

    private final JdbcClient jdbc;
    private final TransactionTemplate write;

    PlayerPredictionsStore(DataSource source, PlatformTransactionManager transactions) {
        jdbc = JdbcClient.create(source);
        write = new TransactionTemplate(transactions);
    }

    @Transactional(readOnly = true)
    Optional<ReadResult> find(UUID playerId, UUID roundId) {
        SeasonFixturesLock.shareForRound(jdbc, roundId);
        return jdbc.sql(FIND_PREDICTIONS)
                .param("playerId", playerId)
                .param("roundId", roundId)
                .query(rows -> {
                    if (!rows.next()) return Optional.empty();
                    Instant serverNow = serverNow(rows);
                    var predictions = new ArrayList<ScoredPrediction>();
                    var outcomeCounts = new ArrayList<OutcomeCounts>();
                    do {
                        UUID matchId = rows.getObject("match_id", UUID.class);
                        boolean hasOutcomeCounts = rows.getBoolean("has_outcome_counts");
                        if (rows.getBoolean("has_prediction")) {
                            predictions.add(ownPrediction(rows, matchId));
                        }
                        if (hasOutcomeCounts) {
                            outcomeCounts.add(new OutcomeCounts(matchId, rows.getLong("home_count"),
                                    rows.getLong("draw_count"), rows.getLong("away_count")));
                        }
                    } while (rows.next());
                    return Optional.of(new ReadResult(List.copyOf(predictions), serverNow, List.copyOf(outcomeCounts)));
                });
    }

    Optional<SaveResult> save(UUID playerId, UUID roundId, List<SubmittedPrediction> predictions) {
        return withinPublishedRound(playerId, roundId, () -> jdbc.sql(SAVE_PREDICTIONS)
                .param("playerId", playerId)
                .param("roundId", roundId)
                .param("matchIds", new SqlArrayValue("uuid", predictions.stream()
                        .map(SubmittedPrediction::matchId).toArray(UUID[]::new)))
                .param("homeTeamIds", new SqlArrayValue("uuid", predictions.stream()
                        .map(SubmittedPrediction::homeTeamId).toArray(UUID[]::new)))
                .param("awayTeamIds", new SqlArrayValue("uuid", predictions.stream()
                        .map(SubmittedPrediction::awayTeamId).toArray(UUID[]::new)))
                .param("homeGoals", new SqlArrayValue("integer", predictions.stream()
                        .map(SubmittedPrediction::homeGoals).toArray(Integer[]::new)))
                .param("awayGoals", new SqlArrayValue("integer", predictions.stream()
                        .map(SubmittedPrediction::awayGoals).toArray(Integer[]::new)))
                .param("revisions", new SqlArrayValue("uuid", predictions.stream()
                        .map(SubmittedPrediction::expectedRevision).toArray(UUID[]::new)))
                .query(PlayerPredictionsStore::saveResult));
    }

    Optional<WithdrawResult> withdraw(UUID playerId, UUID roundId, Withdrawal withdrawal) {
        return withdrawBatch(playerId, roundId, List.of(withdrawal))
                .map(result -> new WithdrawResult(result.results().getFirst().status(), result.serverNow()));
    }

    Optional<WithdrawBatchResult> withdrawBatch(UUID playerId, UUID roundId, List<Withdrawal> withdrawals) {
        return withinPublishedRound(playerId, roundId, () -> jdbc.sql(WITHDRAW_PREDICTIONS)
                .param("playerId", playerId)
                .param("roundId", roundId)
                .param("matchIds", new SqlArrayValue("uuid", withdrawals.stream()
                        .map(Withdrawal::matchId).toArray(UUID[]::new)))
                .param("revisions", new SqlArrayValue("uuid", withdrawals.stream()
                        .map(Withdrawal::expectedRevision).toArray(UUID[]::new)))
                .query(PlayerPredictionsStore::withdrawalResult));
    }

    private static WithdrawBatchResult withdrawalResult(ResultSet rows) throws SQLException {
        if (!rows.next()) throw new IllegalStateException("A withdrawal batch must contain at least one result");
        Instant serverNow = serverNow(rows);
        var results = new ArrayList<WithdrawEntry>();
        do {
            results.add(new WithdrawEntry(rows.getObject("match_id", UUID.class),
                    WithdrawStatus.valueOf(rows.getString("status"))));
        } while (rows.next());
        return new WithdrawBatchResult(List.copyOf(results), serverNow);
    }

    private <T> Optional<T> withinPublishedRound(UUID playerId, UUID roundId, Supplier<T> operation) {
        return write.execute(transaction -> {
            // Finish this player's previous write before checking any deadlines.
            var active = jdbc.sql("SELECT id FROM lmuml.players WHERE id = :playerId AND closed_at IS NULL FOR NO KEY UPDATE")
                    .param("playerId", playerId).query(UUID.class).optional();
            if (active.isEmpty()) return Optional.empty();

            var published = jdbc.sql("""
                    SELECT id FROM lmuml.betting_rounds
                    WHERE id = :roundId AND published_at IS NOT NULL FOR SHARE
                    """).param("roundId", roundId).query(UUID.class).optional();
            if (published.isEmpty()) return Optional.empty();
            SeasonFixturesLock.shareForRound(jdbc, roundId);
            return Optional.of(operation.get());
        });
    }

    private static SaveResult saveResult(ResultSet rows) throws SQLException {
        if (!rows.next()) throw new IllegalStateException("A prediction batch must contain at least one result");
        Instant serverNow = serverNow(rows);
        var saved = new ArrayList<Prediction>();
        var rejected = new ArrayList<Rejected>();
        do {
            UUID matchId = rows.getObject("match_id", UUID.class);
            UUID revision = rows.getObject("revision", UUID.class);
            if (revision != null) {
                saved.add(new Prediction(matchId, rows.getInt("home_goals"), rows.getInt("away_goals"), revision));
            } else {
                var reason = RejectionReason.valueOf(rows.getString("rejection_reason"));
                rejected.add(new Rejected(matchId, reason));
            }
        } while (rows.next());
        return new SaveResult(List.copyOf(saved), List.copyOf(rejected), serverNow);
    }

    private static ScoredPrediction ownPrediction(ResultSet row, UUID matchId) throws SQLException {
        boolean participantsChanged = row.getBoolean("participants_changed");
        var prediction = scoredPrediction(row, matchId, row.getBoolean("started") && !participantsChanged,
                PredictionScope.OWN);
        return prediction.withStoredDetails(row.getObject("home_team_id", UUID.class),
                row.getObject("away_team_id", UUID.class), participantsChanged, row.getObject("revision", UUID.class));
    }

    static ScoredPrediction sharedPrediction(ResultSet row, UUID matchId) throws SQLException {
        return scoredPrediction(row, matchId, true, PredictionScope.SHARED);
    }

    private static ScoredPrediction scoredPrediction(ResultSet row, UUID matchId, boolean started, PredictionScope scope)
            throws SQLException {
        int homeGoals = row.getInt("home_goals");
        int awayGoals = row.getInt("away_goals");
        if (!started) {
            return new ScoredPrediction(matchId, homeGoals, awayGoals, null, null, null, null, null, null, null);
        }
        Integer regulationHome = row.getObject("regulation_home", Integer.class);
        Integer regulationAway = row.getObject("regulation_away", Integer.class);
        Integer liveHome = row.getObject("live_home", Integer.class);
        Integer liveAway = row.getObject("live_away", Integer.class);
        String status = row.getString("provider_status");
        Long points = PredictionScoring.settle(homeGoals, awayGoals, status, regulationHome, regulationAway)
                .map(PredictionScoring.Settlement::points).orElse(null);
        Long provisionalPoints = points == null
                ? PredictionScoring.provisionalPoints(homeGoals, awayGoals, status, liveHome, liveAway,
                        regulationHome, regulationAway).orElse(null)
                : null;
        var nextGoal = scope == PredictionScope.OWN && provisionalPoints != null
                ? PredictionScoring.nextGoal(homeGoals, awayGoals, status, liveHome, liveAway).orElse(null)
                : null;
        return new ScoredPrediction(matchId, homeGoals, awayGoals, points, provisionalPoints, nextGoal,
                null, null, null, null);
    }

    private static Instant serverNow(ResultSet row) throws SQLException {
        return row.getObject("server_now", OffsetDateTime.class).toInstant();
    }

    record Prediction(UUID matchId, int homeGoals, int awayGoals, UUID revision) {}
    record SubmittedPrediction(UUID matchId, UUID homeTeamId, UUID awayTeamId, int homeGoals, int awayGoals,
            UUID expectedRevision) {}
    record Withdrawal(UUID matchId, UUID expectedRevision) {}
    record ScoredPrediction(UUID matchId, int homeGoals, int awayGoals, Long points,
            @JsonInclude(JsonInclude.Include.NON_NULL) Long provisionalPoints,
            @JsonInclude(JsonInclude.Include.NON_NULL) PredictionScoring.NextGoal nextGoal,
            @JsonInclude(JsonInclude.Include.NON_NULL) UUID homeTeamId,
            @JsonInclude(JsonInclude.Include.NON_NULL) UUID awayTeamId,
            @JsonInclude(JsonInclude.Include.NON_NULL) Boolean requiresConfirmation,
            @JsonInclude(JsonInclude.Include.NON_NULL) UUID revision) {
        ScoredPrediction withStoredDetails(UUID homeId, UUID awayId, boolean participantsChanged, UUID revision) {
            return new ScoredPrediction(matchId, homeGoals, awayGoals, points, provisionalPoints, nextGoal,
                    homeId, awayId, participantsChanged ? true : null, revision);
        }
    }
    record OutcomeCounts(UUID matchId, long home, long draw, long away) {}
    record ReadResult(List<ScoredPrediction> predictions, Instant serverNow, List<OutcomeCounts> outcomeCounts) {}
    record SaveResult(List<Prediction> saved, List<Rejected> rejected, Instant serverNow) {}
    record WithdrawResult(WithdrawStatus status, Instant serverNow) {}
    record WithdrawEntry(UUID matchId, WithdrawStatus status) {}
    record WithdrawBatchResult(List<WithdrawEntry> results, Instant serverNow) {}
    record Rejected(UUID matchId, RejectionReason reason) {}
    enum RejectionReason { LOCKED, NOT_IN_ROUND, PARTICIPANTS_CHANGED, PREDICTION_CHANGED }
    enum WithdrawStatus { WITHDRAWN, LOCKED, NOT_IN_ROUND, PREDICTION_CHANGED }
    private enum PredictionScope { OWN, SHARED }
}

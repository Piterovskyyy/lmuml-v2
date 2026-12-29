package pl.lmuml.player;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Types;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.Comparator;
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

import pl.lmuml.player.PredictionLeaderboard.Placement;
import pl.lmuml.player.PredictionLeaderboard.PlayerTotal;
import pl.lmuml.player.PredictionLeaderboard.Sort;

@Repository
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
class PlayerRankingQuery {

    private static final String RANKING_MATCHES = """
            , ranking_matches AS (
                SELECT * FROM published_matches
                WHERE CAST(:throughRoundNumber AS integer) IS NULL OR round_number <= :throughRoundNumber
            )
            """;

    private final JdbcClient jdbc;
    private final TransactionTemplate read;
    private final SharedRead<Scope, Optional<Standings>> standings = new SharedRead<>();

    PlayerRankingQuery(DataSource source, PlatformTransactionManager transactions) {
        jdbc = JdbcClient.create(source);
        read = new TransactionTemplate(transactions);
        read.setReadOnly(true);
        read.setIsolationLevel(TransactionDefinition.ISOLATION_REPEATABLE_READ);
        // A read that hangs would hold up everyone waiting for the next one.
        read.setTimeout((int) SharedRead.LONGEST_WAIT.toSeconds());
    }

    Optional<Ranking> find(String seasonCode, UUID roundId, UUID throughRoundId, UUID currentPlayerId, Sort sort) {
        var scope = new Scope(seasonCode, roundId, throughRoundId);
        return standings.get(scope, () -> readStandings(scope))
                .map(found -> ranking(found, scope, currentPlayerId, sort));
    }

    private Optional<Standings> readStandings(Scope scope) {
        return read.execute(transaction -> jdbc.sql("""
                SELECT s.id, s.name, snapshot.captured_at, snapshot.fixtures_revision
                FROM lmuml.seasons s
                JOIN lmuml.competitions c ON c.id = s.competition_id
                LEFT JOIN lmuml.fixture_snapshot_times snapshot
                    ON snapshot.league_id = c.api_football_id AND snapshot.season = s.start_year
                WHERE s.code = :seasonCode
                """)
                .param("seasonCode", scope.seasonCode())
                .query((row, index) -> {
                    var capturedAt = row.getObject("captured_at", OffsetDateTime.class);
                    return new Season(row.getObject("id", UUID.class), row.getString("name"),
                            capturedAt == null ? null : capturedAt.toInstant(), row.getLong("fixtures_revision"));
                })
                .optional()
                .flatMap(season -> readStandings(season, scope.roundId(), scope.throughRoundId())));
    }

    private Optional<Standings> readStandings(Season season, UUID roundId, UUID throughRoundId) {
        List<Round> rounds = jdbc.sql("""
                SELECT id, number, name
                FROM lmuml.betting_rounds
                WHERE season_id = :seasonId AND published_at IS NOT NULL
                ORDER BY number DESC
                """)
                .param("seasonId", season.id())
                .query((row, index) -> new Round(row.getObject("id", UUID.class), row.getInt("number"),
                        row.getString("name")))
                .list();
        UUID selectedRoundId = roundId != null ? roundId : throughRoundId;
        Round selectedRound = rounds.stream().filter(round -> round.id().equals(selectedRoundId)).findFirst().orElse(null);
        if (selectedRoundId != null && selectedRound == null) {
            return Optional.empty();
        }
        Integer throughRoundNumber = throughRoundId == null ? null : selectedRound.number();

        Round latestScoredRound = roundId == null ? latestScoredRound(season.id(), throughRoundNumber) : null;
        ResultSetExtractor<Scores> scoring = rows -> scorePlayers(rows, latestScoredRound);
        Scores scores = matchesInScope(season.id(), roundId, throughRoundNumber, """
                SELECT p.id AS player_id, p.display_name, prediction.home_goals, prediction.away_goals,
                       m.id AS match_id, m.provider_status, m.fulltime_home, m.fulltime_away, m.round_id,
                       m.live_home, m.live_away
                FROM ranking_matches m
                JOIN lmuml.current_player_predictions prediction ON prediction.match_id = m.id
                JOIN lmuml.players p ON p.id = prediction.player_id
                WHERE m.started
                """).query(scoring);
        return Optional.of(new Standings(season, rounds, latestScoredRound, scores,
                refreshKickoffs(season.id(), roundId, throughRoundNumber)));
    }

    private Round latestScoredRound(UUID seasonId, Integer throughRoundNumber) {
        return matchesInScope(seasonId, null, throughRoundNumber, """
                SELECT DISTINCT round_id, round_number, round_name
                FROM ranking_matches
                WHERE started AND has_regulation_result
                ORDER BY round_number DESC
                LIMIT 1
                """)
                .query((row, index) -> new Round(row.getObject("round_id", UUID.class), row.getInt("round_number"),
                        row.getString("round_name")))
                .optional().orElse(null);
    }

    private List<Instant> refreshKickoffs(UUID seasonId, UUID roundId, Integer throughRoundNumber) {
        return matchesInScope(seasonId, roundId, throughRoundNumber, """
                SELECT DISTINCT kickoff_at
                FROM ranking_matches
                WHERE kickoff_at >= CURRENT_TIMESTAMP - INTERVAL '1 day'
                  AND provider_status IN ('NS', '1H', '2H', 'ET', 'P', 'LIVE', 'HT', 'BT', 'SUSP', 'INT',
                                          'FT', 'AET', 'PEN', 'AWD', 'WO')
                ORDER BY kickoff_at
                """)
                .query((row, index) -> row.getObject("kickoff_at", OffsetDateTime.class).toInstant())
                .list();
    }

    private JdbcClient.StatementSpec matchesInScope(UUID seasonId, UUID roundId, Integer throughRoundNumber,
            String select) {
        return PublishedPredictionMatches.inSeason(jdbc, seasonId, roundId, RANKING_MATCHES + select)
                .param("throughRoundNumber", throughRoundNumber, Types.INTEGER);
    }

    private static Scores scorePlayers(ResultSet rows, Round latestScoredRound) throws SQLException {
        var totals = new HashMap<UUID, PlayerTotal>();
        var liveTotals = new HashMap<UUID, PlayerTotal>();
        var nextGoals = new NextGoalPlaces();
        while (rows.next()) {
            int predictedHome = rows.getInt("home_goals");
            int predictedAway = rows.getInt("away_goals");
            String status = rows.getString("provider_status");
            Integer regulationHome = rows.getObject("fulltime_home", Integer.class);
            Integer regulationAway = rows.getObject("fulltime_away", Integer.class);
            UUID playerId = rows.getObject("player_id", UUID.class);
            String displayName = rows.getString("display_name");
            var settled = PredictionScoring.settle(predictedHome, predictedAway, status, regulationHome, regulationAway);
            if (settled.isPresent()) {
                var result = settled.get();
                long latestRoundPoints = latestScoredRound != null
                        && latestScoredRound.id().equals(rows.getObject("round_id", UUID.class)) ? result.points() : 0;
                totals.merge(playerId, PlayerTotal.from(playerId, displayName, result, latestRoundPoints),
                        PlayerTotal::add);
            } else {
                Integer liveHome = rows.getObject("live_home", Integer.class);
                Integer liveAway = rows.getObject("live_away", Integer.class);
                UUID matchId = rows.getObject("match_id", UUID.class);
                PredictionScoring.provisionalSettlement(predictedHome, predictedAway, status, liveHome, liveAway,
                        regulationHome, regulationAway).ifPresent(result -> {
                            var current = PlayerTotal.from(playerId, displayName, result, 0);
                            liveTotals.merge(playerId, current, PlayerTotal::add);
                            PredictionScoring.settleNextGoal(predictedHome, predictedAway, status, liveHome, liveAway)
                                    .ifPresent(goal -> nextGoals.add(matchId, liveHome, liveAway, current, goal));
                        });
            }
        }
        return new Scores(totals, liveTotals, nextGoals);
    }

    // Only this part depends on who asks. It reads the shared standings and changes nothing in them.
    private static Ranking ranking(Standings standings, Scope scope, UUID currentPlayerId, Sort sort) {
        var season = standings.season();
        var totals = standings.scores().settled();
        var liveTotals = standings.scores().live();
        var latestScoredRound = standings.latestScoredRound();
        var official = PredictionLeaderboard.rank(totals.values(), sort);
        List<Entry> entries = official.stream().map(placement -> {
            PlayerTotal player = placement.player();
            return new Entry(placement.position(), sharedId(player, currentPlayerId), player.displayName(),
                    player.points(), player.exactScores(),
                    player.correctOutcomes(), player.predictions(), player.playerId().equals(currentPlayerId),
                    latestScoredRound == null ? null : player.latestRoundPoints());
        }).toList();
        List<LiveEntry> live = liveTotals.values().stream()
                .sorted(Comparator.comparingLong(PlayerTotal::points).reversed()
                        .thenComparing(PlayerTotal::displayName).thenComparing(PlayerTotal::playerId))
                .map(player -> new LiveEntry(player.displayName(), player.points(), player.predictions(),
                        player.playerId().equals(currentPlayerId)))
                .toList();
        List<ProjectedEntry> projectedEntries = List.of();
        List<NextGoalPlaces.Outlook> nextGoals = List.of();
        if (!liveTotals.isEmpty()) {
            var projected = new HashMap<>(totals);
            liveTotals.forEach((id, score) -> projected.merge(id, score, PlayerTotal::add));
            projectedEntries = projectedEntries(official, projected, liveTotals, sort, currentPlayerId);
            nextGoals = standings.scores().nextGoals().placesOf(currentPlayerId, projected, sort);
        }
        return new Ranking(season.name(), standings.rounds(), scope.roundId(), scope.throughRoundId(), entries, live,
                projectedEntries, nextGoals, standings.refreshKickoffs(), latestScoredRound,
                season.fixturesCapturedAt(), season.fixturesRevision());
    }

    private static List<ProjectedEntry> projectedEntries(List<Placement> official, Map<UUID, PlayerTotal> projected,
            Map<UUID, PlayerTotal> live, Sort sort, UUID currentPlayerId) {
        var officialPositions = official.stream().collect(Collectors.toMap(
                placement -> placement.player().playerId(), Placement::position));
        return PredictionLeaderboard.rank(projected.values(), sort).stream().map(placement -> {
            var player = placement.player();
            var liveScore = live.get(player.playerId());
            return new ProjectedEntry(placement.position(), officialPositions.get(player.playerId()),
                    sharedId(player, currentPlayerId), player.displayName(), player.points(),
                    liveScore == null ? 0 : liveScore.points(),
                    liveScore == null ? 0 : liveScore.predictions(), player.exactScores(), player.correctOutcomes(),
                    player.playerId().equals(currentPlayerId));
        }).toList();
    }

    // Visitors see no stable player ids, as in the shared predictions.
    private static UUID sharedId(PlayerTotal player, UUID currentPlayerId) {
        return currentPlayerId == null ? null : player.playerId();
    }

    private record Season(UUID id, String name, Instant fixturesCapturedAt, long fixturesRevision) {}
    private record Scope(String seasonCode, UUID roundId, UUID throughRoundId) {}
    private record Scores(Map<UUID, PlayerTotal> settled, Map<UUID, PlayerTotal> live, NextGoalPlaces nextGoals) {}
    /** The part of a ranking that is the same for everyone, whatever the sort. */
    private record Standings(Season season, List<Round> rounds, Round latestScoredRound, Scores scores,
            List<Instant> refreshKickoffs) {}

    record Ranking(String seasonName, List<Round> rounds, UUID roundId, UUID throughRoundId, List<Entry> entries,
            List<LiveEntry> liveEntries, List<ProjectedEntry> projectedEntries, List<NextGoalPlaces.Outlook> nextGoals,
            List<Instant> refreshKickoffs, Round latestScoredRound, Instant fixturesCapturedAt, long fixturesRevision) {}
    record Round(UUID id, int number, String name) {}
    record Entry(int position, @JsonInclude(JsonInclude.Include.NON_NULL) UUID playerId, String displayName, long points,
            int exactScores, int correctOutcomes, int settledPredictions, boolean isCurrentPlayer,
            Long latestRoundPoints) {}
    record LiveEntry(String displayName, long points, int predictions, boolean isCurrentPlayer) {}
    record ProjectedEntry(int position, Integer officialPosition, @JsonInclude(JsonInclude.Include.NON_NULL) UUID playerId,
            String displayName, long points, long livePoints, int livePredictions, int exactScores, int correctOutcomes,
            boolean isCurrentPlayer) {}
}

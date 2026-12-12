package pl.lmuml.football.apifootball;

import java.sql.Types;
import java.time.ZoneOffset;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;
import javax.sql.DataSource;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import pl.lmuml.football.apifootball.ApiFootballPlayerCatalogWriter.Identity;
import tools.jackson.databind.json.JsonMapper;

final class ApiFootballPlayerLeaderboardImporter {

    enum Outcome { IMPORTED, NO_DATA, INCONSISTENT }

    private final JdbcClient jdbc;
    private final TransactionTemplate transactions;
    private final ApiFootballSnapshotStore snapshots;
    private final ApiFootballPlayerCatalogWriter players;

    ApiFootballPlayerLeaderboardImporter(DataSource source, PlatformTransactionManager manager, JsonMapper json) {
        this.jdbc = JdbcClient.create(source);
        this.transactions = new TransactionTemplate(manager);
        this.snapshots = new ApiFootballSnapshotStore(source, manager, json);
        this.players = new ApiFootballPlayerCatalogWriter(source);
    }

    Outcome importSample(ApiFootballPlayerLeaderboardSample sample) {
        if (sample.rows().isEmpty()) return Outcome.NO_DATA;
        return transactions.execute(status -> {
            UUID seasonId = seasonId(sample.snapshot());
            Map<Long, Long> teamFixtures = teamFixtureCounts(seasonId);
            if (sample.rows().stream().anyMatch(row -> {
                Long fixtures = teamFixtures.get(row.teamId());
                return fixtures == null || (row.appearances() != null && row.appearances() > fixtures);
            })) {
                return Outcome.INCONSISTENT;
            }
            // The raw snapshot serialization also protects the projection from stale and concurrent imports.
            snapshots.save(sample.snapshot());
            players.rememberPlayers(sample.rows().stream()
                    .map(row -> new Identity(row.playerId(), row.playerName())).toList());
            replaceRows(seasonId, sample);
            return Outcome.IMPORTED;
        });
    }

    private UUID seasonId(ApiFootballSnapshot snapshot) {
        return jdbc.sql("""
                SELECT s.id
                FROM lmuml.seasons s
                JOIN lmuml.competitions c ON c.id = s.competition_id
                WHERE c.api_football_id = :league AND s.start_year = :season
                """)
                .param("league", snapshot.leagueId())
                .param("season", snapshot.season())
                .query(UUID.class).optional()
                .orElseThrow(() -> new IllegalArgumentException("Import the league catalog before player leaderboards."));
    }

    private Map<Long, Long> teamFixtureCounts(UUID seasonId) {
        return jdbc.sql("""
                SELECT t.api_football_id, COUNT(*) AS fixture_count
                FROM lmuml.matches m
                JOIN lmuml.teams t ON t.id IN (m.home_team_id, m.away_team_id)
                WHERE m.season_id = :season
                GROUP BY t.api_football_id
                """)
                .param("season", seasonId)
                .query((row, index) -> Map.entry(row.getLong("api_football_id"), row.getLong("fixture_count")))
                .list().stream().collect(Collectors.toMap(Map.Entry::getKey, Map.Entry::getValue));
    }

    private void replaceRows(UUID seasonId, ApiFootballPlayerLeaderboardSample sample) {
        String category = sample.category().name();
        var capturedAt = sample.snapshot().capturedAt().atOffset(ZoneOffset.UTC);
        jdbc.sql("DELETE FROM lmuml.season_player_leaderboards WHERE season_id = :season AND category = :category")
                .param("season", seasonId).param("category", category).update();
        for (var row : sample.rows()) {
            jdbc.sql("""
                    INSERT INTO lmuml.season_player_leaderboards (
                        season_id, category, position, player_id, player_name, player_photo_url, team_id,
                        team_name, team_logo_url, appearances, minutes, value, captured_at
                    ) VALUES (
                        :season, :category, :rank, :playerId, :playerName, :photo, :teamId,
                        :teamName, :logo, :appearances, :minutes, :value, :capturedAt
                    )
                    """)
                    .param("season", seasonId).param("category", category).param("rank", row.rank())
                    .param("playerId", row.playerId()).param("playerName", row.playerName())
                    .param("photo", row.playerPhotoUrl(), Types.VARCHAR)
                    .param("teamId", row.teamId()).param("teamName", row.teamName())
                    .param("logo", row.teamLogoUrl(), Types.VARCHAR)
                    .param("appearances", row.appearances(), Types.INTEGER).param("minutes", row.minutes(), Types.INTEGER)
                    .param("value", row.value()).param("capturedAt", capturedAt).update();
        }
    }
}

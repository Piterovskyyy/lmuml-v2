package pl.lmuml.football.apifootball;

import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import javax.sql.DataSource;

import org.springframework.jdbc.core.simple.JdbcClient;
import pl.lmuml.football.apifootball.ApiFootballProRefreshStore.RequestKind;

import static pl.lmuml.football.apifootball.ApiFootballClient.PLAYER_BATCH_LIMIT;

final class ApiFootballProPlayerBatchSchedule {
    private static final Duration RETRY_DELAY = Duration.ofDays(1);
    private final JdbcClient jdbc;

    ApiFootballProPlayerBatchSchedule(DataSource source) {
        jdbc = JdbcClient.create(source);
    }

    Optional<List<Long>> next(Dataset dataset, UUID seasonId, Instant now) {
        var at = now.atOffset(ZoneOffset.UTC);
        var players = jdbc.sql("""
                SELECT member.player_provider_id
                FROM lmuml.season_team_player_entries member
                LEFT JOIN lmuml.%s cached ON cached.player_provider_id = member.player_provider_id
                LEFT JOIN lmuml.football_player_career_sync_attempts attempted
                    ON attempted.player_provider_id = member.player_provider_id AND attempted.kind = :kind
                WHERE member.season_id = :season
                  AND (cached.captured_at IS NULL OR cached.captured_at <= :freshAfter)
                  AND (attempted.attempted_at IS NULL OR attempted.attempted_at <= :retryAfter)
                  AND NOT EXISTS (SELECT 1 FROM lmuml.api_football_pro_usage usage
                      WHERE usage.utc_day = :day AND usage.kind = :kind AND usage.attempts >= :dailyMax)
                GROUP BY member.player_provider_id
                ORDER BY max(member.minutes) DESC NULLS LAST, member.player_provider_id
                LIMIT :batchSize
                """.formatted(dataset.table)).param("season", seasonId)
                .param("kind", dataset.kind.name()).param("day", at.toLocalDate())
                .param("dailyMax", dataset.kind.dailyMax()).param("batchSize", PLAYER_BATCH_LIMIT)
                .param("freshAfter", at.minus(dataset.freshness)).param("retryAfter", at.minus(RETRY_DELAY))
                .query(Long.class).list();
        return players.isEmpty() ? Optional.empty() : Optional.of(players);
    }

    List<Long> claim(Dataset dataset, UUID seasonId, List<Long> players, Instant now) {
        if (players.isEmpty()) return List.of();

        var at = now.atOffset(ZoneOffset.UTC);
        return jdbc.sql("""
                INSERT INTO lmuml.football_player_career_sync_attempts AS stored
                    (kind, player_provider_id, attempted_at)
                SELECT DISTINCT :kind, member.player_provider_id, :at
                FROM lmuml.season_team_player_entries member
                LEFT JOIN lmuml.%s cached ON cached.player_provider_id = member.player_provider_id
                WHERE member.season_id = :season AND member.player_provider_id IN (:players)
                  AND (cached.captured_at IS NULL OR cached.captured_at <= :freshAfter)
                ORDER BY member.player_provider_id
                ON CONFLICT (kind, player_provider_id) DO UPDATE SET attempted_at = EXCLUDED.attempted_at
                WHERE stored.attempted_at <= :retryAfter
                RETURNING player_provider_id
                """.formatted(dataset.table)).param("season", seasonId).param("players", players)
                .param("kind", dataset.kind.name()).param("at", at)
                .param("freshAfter", at.minus(dataset.freshness)).param("retryAfter", at.minus(RETRY_DELAY))
                .query(Long.class).list();
    }

    enum Dataset {
        TROPHIES(RequestKind.PLAYER_TROPHIES, "football_player_trophies", Duration.ofDays(30)),
        ABSENCES(RequestKind.PLAYER_ABSENCES, "football_player_absences", Duration.ofDays(7));

        private final RequestKind kind;
        private final String table;
        private final Duration freshness;

        Dataset(RequestKind kind, String table, Duration freshness) {
            this.kind = kind;
            this.table = table;
            this.freshness = freshness;
        }

        RequestKind kind() {
            return kind;
        }
    }
}

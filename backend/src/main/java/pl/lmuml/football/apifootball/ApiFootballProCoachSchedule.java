package pl.lmuml.football.apifootball;

import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.UUID;
import javax.sql.DataSource;

import org.springframework.jdbc.core.simple.JdbcClient;
import pl.lmuml.football.apifootball.ApiFootballProRefreshStore.RequestKind;

final class ApiFootballProCoachSchedule {
    private static final Duration PROFILE_FRESHNESS = Duration.ofDays(7);
    private static final Duration TROPHY_FRESHNESS = Duration.ofDays(30);
    private static final Duration RETRY_DELAY = Duration.ofDays(1);
    private final JdbcClient jdbc;

    ApiFootballProCoachSchedule(DataSource source) {
        jdbc = JdbcClient.create(source);
    }

    Optional<Long> nextClub(UUID season, Instant now) {
        var at = now.atOffset(ZoneOffset.UTC);
        return candidates("""
                WITH relevant_matches AS (
                    SELECT home_team_id, away_team_id, kickoff_at
                    FROM lmuml.matches
                    WHERE season_id = :season
                      AND ((provider_status = 'NS' AND kickoff_at > :now AND kickoff_at <= :upcomingUntil)
                           OR (provider_status IN ('FT', 'AET', 'PEN') AND kickoff_at BETWEEN :recentSince AND :now))
                ), clubs AS (
                    SELECT participant.team_id, min(m.kickoff_at) FILTER (WHERE m.kickoff_at > :now) AS next_match
                    FROM relevant_matches m
                    CROSS JOIN LATERAL (VALUES (m.home_team_id), (m.away_team_id)) participant(team_id)
                    GROUP BY participant.team_id
                )
                SELECT team.api_football_id
                FROM clubs
                JOIN lmuml.teams team ON team.id = clubs.team_id
                LEFT JOIN lmuml.football_coach_sync_attempts attempted
                    ON attempted.kind = :kind AND attempted.subject_id = team.api_football_id
                WHERE team.api_football_id IS NOT NULL
                  AND NOT EXISTS (SELECT 1 FROM lmuml.season_team_coaches cached
                        WHERE cached.season_id = :season AND cached.team_id = team.id
                          AND cached.captured_at > :freshAfter)
                  AND (attempted.attempted_at IS NULL OR attempted.attempted_at <= :retryAfter)
                  AND NOT EXISTS (SELECT 1 FROM lmuml.api_football_pro_usage
                        WHERE utc_day = :day AND kind = :kind AND attempts >= :dailyMax)
                ORDER BY clubs.next_match ASC NULLS LAST, team.api_football_id
                LIMIT 1
                """, RequestKind.COACH_PROFILES, season, now, PROFILE_FRESHNESS)
                .param("now", at).param("upcomingUntil", at.plusDays(7)).param("recentSince", at.minusDays(2))
                .query(Long.class).optional();
    }

    Optional<Long> nextCoach(UUID season, Instant now) {
        return candidates("""
                SELECT observed.coach_provider_id
                FROM lmuml.season_team_coaches observed
                LEFT JOIN lmuml.coach_trophies cached ON cached.coach_provider_id = observed.coach_provider_id
                LEFT JOIN lmuml.football_coach_sync_attempts attempted
                    ON attempted.kind = :kind AND attempted.subject_id = observed.coach_provider_id
                WHERE observed.season_id = :season
                  AND (cached.captured_at IS NULL OR cached.captured_at <= :freshAfter)
                  AND (attempted.attempted_at IS NULL OR attempted.attempted_at <= :retryAfter)
                  AND NOT EXISTS (SELECT 1 FROM lmuml.api_football_pro_usage
                        WHERE utc_day = :day AND kind = :kind AND attempts >= :dailyMax)
                GROUP BY observed.coach_provider_id
                ORDER BY max(observed.captured_at) DESC, observed.coach_provider_id
                LIMIT 1
                """, RequestKind.COACH_TROPHIES, season, now, TROPHY_FRESHNESS).query(Long.class).optional();
    }

    boolean claim(RequestKind kind, long subjectId, Instant now) {
        var at = now.atOffset(ZoneOffset.UTC);
        return jdbc.sql("""
                INSERT INTO lmuml.football_coach_sync_attempts AS stored (kind, subject_id, attempted_at)
                VALUES (:kind, :subject, :at)
                ON CONFLICT (kind, subject_id) DO UPDATE SET attempted_at = EXCLUDED.attempted_at
                WHERE stored.attempted_at <= :retryAfter
                """).param("kind", kind.name()).param("subject", subjectId).param("at", at)
                .param("retryAfter", at.minus(RETRY_DELAY)).update() == 1;
    }

    private JdbcClient.StatementSpec candidates(String sql, RequestKind kind, UUID season, Instant now,
                                                Duration freshness) {
        var at = now.atOffset(ZoneOffset.UTC);
        return jdbc.sql(sql).param("season", season).param("kind", kind.name()).param("day", at.toLocalDate())
                .param("dailyMax", kind.dailyMax()).param("freshAfter", at.minus(freshness))
                .param("retryAfter", at.minus(RETRY_DELAY));
    }
}

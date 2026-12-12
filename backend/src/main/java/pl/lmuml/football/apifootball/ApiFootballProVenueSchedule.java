package pl.lmuml.football.apifootball;

import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.UUID;
import javax.sql.DataSource;

import org.springframework.jdbc.core.simple.JdbcClient;

import static pl.lmuml.football.apifootball.ApiFootballProRefreshStore.RequestKind.VENUES;

final class ApiFootballProVenueSchedule {
    private static final Duration FRESHNESS = Duration.ofDays(30);
    private static final Duration RETRY_DELAY = Duration.ofDays(1);
    private final JdbcClient jdbc;

    ApiFootballProVenueSchedule(DataSource source) {
        jdbc = JdbcClient.create(source);
    }

    Optional<Long> next(UUID season, Instant now) {
        var at = now.atOffset(ZoneOffset.UTC);
        return jdbc.sql("""
                WITH observed AS (
                    SELECT venue_api_football_id AS venue_id,
                           min(kickoff_at) FILTER (WHERE kickoff_at >= :now) AS next_match,
                           max(kickoff_at) FILTER (WHERE kickoff_at < :now) AS last_match
                    FROM lmuml.matches
                    WHERE season_id = :season AND venue_api_football_id > 0
                    GROUP BY venue_api_football_id
                    UNION ALL
                    SELECT stadium_api_football_id, NULL, NULL
                    FROM lmuml.season_team_profiles
                    WHERE season_id = :season AND stadium_api_football_id > 0
                ), venues AS (
                    SELECT venue_id, min(next_match) AS next_match, max(last_match) AS last_match
                    FROM observed GROUP BY venue_id
                )
                SELECT venue.venue_id
                FROM venues venue
                LEFT JOIN lmuml.football_venues cached ON cached.api_football_id = venue.venue_id
                LEFT JOIN lmuml.football_venue_sync_attempts attempted
                    ON attempted.venue_api_football_id = venue.venue_id
                WHERE (cached.captured_at IS NULL OR cached.captured_at <= :freshAfter)
                  AND (attempted.attempted_at IS NULL OR attempted.attempted_at <= :retryAfter)
                  AND NOT EXISTS (SELECT 1 FROM lmuml.api_football_pro_usage usage
                      WHERE usage.utc_day = :day AND usage.kind = :kind AND usage.attempts >= :dailyMax)
                ORDER BY venue.next_match ASC NULLS LAST, venue.last_match DESC NULLS LAST, venue.venue_id
                LIMIT 1
                """).param("season", season).param("now", at)
                .param("day", at.toLocalDate()).param("kind", VENUES.name()).param("dailyMax", VENUES.dailyMax())
                .param("freshAfter", at.minus(FRESHNESS)).param("retryAfter", at.minus(RETRY_DELAY))
                .query(Long.class).optional();
    }

    boolean claim(long venueId, Instant now) {
        var at = now.atOffset(ZoneOffset.UTC);
        return jdbc.sql("""
                INSERT INTO lmuml.football_venue_sync_attempts AS stored (venue_api_football_id, attempted_at)
                VALUES (:venue, :at)
                ON CONFLICT (venue_api_football_id) DO UPDATE SET attempted_at = EXCLUDED.attempted_at
                WHERE stored.attempted_at <= :retryAfter
                """).param("venue", venueId).param("at", at).param("retryAfter", at.minus(RETRY_DELAY))
                .update() == 1;
    }
}

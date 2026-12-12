package pl.lmuml.football.apifootball;

import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.UUID;
import javax.sql.DataSource;

import org.springframework.jdbc.core.simple.JdbcClient;
import pl.lmuml.football.apifootball.ApiFootballProRefreshStore.Season;

import static pl.lmuml.football.apifootball.ApiFootballProRefreshStore.RequestKind.PLAYER_HISTORICAL_STATISTICS;
import static pl.lmuml.football.apifootball.ApiFootballProRefreshStore.RequestKind.PLAYER_STATISTICS_SEASONS;

final class ApiFootballPlayerPerformanceSchedule {
    private static final Duration INDEX_FRESHNESS = Duration.ofDays(30);
    private static final Duration RETRY_DELAY = Duration.ofDays(1);
    private static final int HISTORICAL_SEASONS = 3;

    private final JdbcClient jdbc;

    ApiFootballPlayerPerformanceSchedule(DataSource source) {
        jdbc = JdbcClient.create(source);
    }

    Optional<Long> nextSeasons(Season season, Instant now) {
        if (!season.playersAvailable()) return Optional.empty();

        var at = now.atOffset(ZoneOffset.UTC);
        return jdbc.sql("""
                SELECT member.player_provider_id
                FROM lmuml.season_team_player_entries member
                LEFT JOIN lmuml.football_player_statistics_seasons cached
                    ON cached.player_provider_id = member.player_provider_id
                LEFT JOIN lmuml.football_player_career_sync_attempts tried
                    ON tried.player_provider_id = member.player_provider_id AND tried.kind = :kind
                WHERE member.season_id = :season
                  AND (cached.captured_at IS NULL OR cached.captured_at <= :freshAfter)
                  AND (tried.attempted_at IS NULL OR tried.attempted_at <= :retryAfter)
                  AND NOT EXISTS (SELECT 1 FROM lmuml.api_football_pro_usage
                    WHERE utc_day = :day AND kind = :kind AND attempts >= :dailyMax)
                GROUP BY member.player_provider_id
                ORDER BY max(member.minutes) DESC NULLS LAST, member.player_provider_id
                LIMIT 1
                """).param("season", season.id()).param("kind", PLAYER_STATISTICS_SEASONS.name())
                .param("freshAfter", at.minus(INDEX_FRESHNESS)).param("retryAfter", at.minus(RETRY_DELAY))
                .param("day", at.toLocalDate()).param("dailyMax", PLAYER_STATISTICS_SEASONS.dailyMax())
                .query(Long.class).optional();
    }

    Optional<PlayerSeason> nextPerformance(Season season, Instant now) {
        if (!season.playersAvailable()) return Optional.empty();

        var at = now.atOffset(ZoneOffset.UTC);
        return jdbc.sql("""
                WITH roster AS (
                    SELECT player_provider_id, max(minutes) AS minutes
                    FROM lmuml.season_team_player_entries WHERE season_id = :season
                    GROUP BY player_provider_id
                )
                SELECT roster.player_provider_id, source.competition_id, years.year
                FROM roster
                JOIN lmuml.seasons source ON source.id = :season
                JOIN lmuml.football_player_statistics_seasons catalogue
                    ON catalogue.player_provider_id = roster.player_provider_id
                CROSS JOIN LATERAL (
                    SELECT value::integer AS year FROM jsonb_array_elements_text(catalogue.years)
                    WHERE value::integer < source.start_year
                    ORDER BY year DESC LIMIT :yearLimit
                ) years
                LEFT JOIN lmuml.football_player_season_statistics cached
                    ON cached.player_provider_id = roster.player_provider_id
                    AND cached.competition_id = source.competition_id AND cached.season_year = years.year
                WHERE cached.captured_at IS NULL
                  AND (cached.attempted_at IS NULL OR cached.attempted_at <= :retryAfter)
                  AND NOT EXISTS (SELECT 1
                    FROM lmuml.season_team_player_entries previous
                    JOIN lmuml.seasons season ON season.id = previous.season_id
                    WHERE previous.player_provider_id = roster.player_provider_id
                      AND season.competition_id = source.competition_id AND season.start_year = years.year)
                  AND NOT EXISTS (SELECT 1 FROM lmuml.api_football_pro_usage
                    WHERE utc_day = :day AND kind = :kind AND attempts >= :dailyMax)
                ORDER BY roster.minutes DESC NULLS LAST, roster.player_provider_id, years.year DESC
                LIMIT 1
                """).param("season", season.id()).param("yearLimit", HISTORICAL_SEASONS)
                .param("retryAfter", at.minus(RETRY_DELAY)).param("day", at.toLocalDate())
                .param("kind", PLAYER_HISTORICAL_STATISTICS.name())
                .param("dailyMax", PLAYER_HISTORICAL_STATISTICS.dailyMax())
                .query((row, index) -> new PlayerSeason(row.getLong("player_provider_id"),
                        row.getObject("competition_id", UUID.class), row.getInt("year"))).optional();
    }

    boolean claimPerformance(PlayerSeason playerSeason, Instant now) {
        var at = now.atOffset(ZoneOffset.UTC);
        return jdbc.sql("""
                INSERT INTO lmuml.football_player_season_statistics AS stored
                    (player_provider_id, competition_id, season_year, attempted_at)
                VALUES (:player, :competition, :year, :at)
                ON CONFLICT (player_provider_id, competition_id, season_year)
                DO UPDATE SET attempted_at = EXCLUDED.attempted_at
                WHERE stored.captured_at IS NULL
                  AND (stored.attempted_at IS NULL OR stored.attempted_at <= :retryAfter)
                """).param("player", playerSeason.playerId()).param("competition", playerSeason.competitionId())
                .param("year", playerSeason.year()).param("at", at).param("retryAfter", at.minus(RETRY_DELAY))
                .update() == 1;
    }

    record PlayerSeason(long playerId, UUID competitionId, int year) {}
}

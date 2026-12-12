package pl.lmuml.football.apifootball;

import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.UUID;
import javax.sql.DataSource;

import org.springframework.jdbc.core.simple.JdbcClient;
import pl.lmuml.football.apifootball.ApiFootballProRefreshStore.RequestKind;

final class ApiFootballProPlayerCareerSchedule {
    private static final Duration CAREER_FRESHNESS = Duration.ofDays(14);
    private static final Duration PROFILE_FRESHNESS = Duration.ofDays(90);
    private static final Duration RETRY_DELAY = Duration.ofDays(1);
    private final JdbcClient jdbc;

    ApiFootballProPlayerCareerSchedule(DataSource source) {
        jdbc = JdbcClient.create(source);
    }

    Optional<Player> next(UUID seasonId, Instant now) {
        var at = now.atOffset(ZoneOffset.UTC);
        return jdbc.sql("""
                WITH players AS (
                    SELECT member.player_provider_id AS id, max(member.minutes) AS minutes
                    FROM lmuml.season_team_player_entries member
                    WHERE member.season_id = :season
                    GROUP BY member.player_provider_id
                ), available_kinds AS (
                    SELECT requested.kind, requested.fresh_after
                    FROM (VALUES
                        (:profile, :profileLimit, :profileFreshAfter),
                        (:teams, :teamsLimit, :careerFreshAfter),
                        (:transfers, :transfersLimit, :careerFreshAfter)
                    ) requested(kind, daily_max, fresh_after)
                    WHERE NOT EXISTS (SELECT 1 FROM lmuml.api_football_pro_usage usage
                                      WHERE usage.utc_day = :day AND usage.kind = requested.kind
                                        AND usage.attempts >= requested.daily_max)
                ), due AS (
                    SELECT player.id, player.minutes,
                           bool_or(requested.kind = :profile) AS profile,
                           bool_or(requested.kind = :teams) AS teams,
                           bool_or(requested.kind = :transfers) AS transfers
                    FROM players player CROSS JOIN available_kinds requested
                    LEFT JOIN lmuml.football_player_profiles profile ON profile.player_provider_id = player.id
                    LEFT JOIN lmuml.football_player_career cached ON cached.player_provider_id = player.id
                    LEFT JOIN lmuml.football_player_career_sync_attempts attempted
                        ON attempted.player_provider_id = player.id AND attempted.kind = requested.kind
                    WHERE (attempted.attempted_at IS NULL OR attempted.attempted_at <= :retryAfter)
                      AND coalesce((CASE requested.kind
                          WHEN :profile THEN profile.captured_at
                          WHEN :teams THEN cached.teams_captured_at
                          ELSE cached.transfers_captured_at END) <= requested.fresh_after, true)
                    GROUP BY player.id, player.minutes
                )
                SELECT id, profile, teams, transfers FROM due
                ORDER BY (teams AND transfers) DESC, minutes DESC NULLS LAST, id
                LIMIT 1
                """).param("season", seasonId).param("day", at.toLocalDate())
                .param("profile", RequestKind.PLAYER_PROFILES.name())
                .param("profileLimit", RequestKind.PLAYER_PROFILES.dailyMax())
                .param("teams", RequestKind.PLAYER_CAREER_TEAMS.name())
                .param("teamsLimit", RequestKind.PLAYER_CAREER_TEAMS.dailyMax())
                .param("transfers", RequestKind.PLAYER_TRANSFERS.name())
                .param("transfersLimit", RequestKind.PLAYER_TRANSFERS.dailyMax())
                .param("profileFreshAfter", at.minus(PROFILE_FRESHNESS))
                .param("careerFreshAfter", at.minus(CAREER_FRESHNESS)).param("retryAfter", at.minus(RETRY_DELAY))
                .query((row, index) -> new Player(row.getLong("id"), row.getBoolean("profile"),
                        row.getBoolean("teams"), row.getBoolean("transfers"))).optional();
    }

    boolean claim(RequestKind kind, long playerId, Instant now) {
        var at = now.atOffset(ZoneOffset.UTC);
        return jdbc.sql("""
                INSERT INTO lmuml.football_player_career_sync_attempts AS stored
                    (kind, player_provider_id, attempted_at)
                VALUES (:kind, :player, :at)
                ON CONFLICT (kind, player_provider_id) DO UPDATE SET attempted_at = EXCLUDED.attempted_at
                WHERE stored.attempted_at <= :retryAfter
                """).param("kind", kind.name()).param("player", playerId).param("at", at)
                .param("retryAfter", at.minus(RETRY_DELAY)).update() == 1;
    }

    record Player(long id, boolean profile, boolean teams, boolean transfers) {}
}

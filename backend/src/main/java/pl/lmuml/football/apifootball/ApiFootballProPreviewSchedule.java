package pl.lmuml.football.apifootball;

import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import javax.sql.DataSource;

import org.springframework.jdbc.core.simple.JdbcClient;
import pl.lmuml.football.apifootball.ApiFootballProRefreshStore.RequestKind;
import pl.lmuml.football.apifootball.ApiFootballProRefreshStore.Season;

final class ApiFootballProPreviewSchedule {
    private static final Duration PREVIEW_WINDOW = Duration.ofDays(7);
    private static final Duration INJURIES_WINDOW = Duration.ofDays(2);
    private static final Duration FORECAST_WINDOW = Duration.ofDays(1);
    private static final Duration RETRY_DELAY = Duration.ofHours(2);
    private static final Duration TEAM_RECENT_MATCHES_FRESHNESS = Duration.ofDays(1);
    private static final Duration TEAM_LEAGUE_POSITION_FRESHNESS = Duration.ofDays(1);
    private static final String UPCOMING = """
            WITH upcoming AS (
                SELECT m.id, m.api_football_id AS fixture, m.kickoff_at, m.home_team_id, m.away_team_id,
                       home.api_football_id AS home, away.api_football_id AS away
                FROM lmuml.matches m
                JOIN lmuml.teams home ON home.id = m.home_team_id
                JOIN lmuml.teams away ON away.id = m.away_team_id
                WHERE m.season_id = :season AND m.provider_status = 'NS'
                  AND m.kickoff_at > :now AND m.kickoff_at <= :deadline
                  AND m.api_football_id IS NOT NULL
                  AND home.api_football_id IS NOT NULL AND away.api_football_id IS NOT NULL
                  AND NOT EXISTS (SELECT 1 FROM lmuml.api_football_pro_usage budget
                      WHERE budget.utc_day = :utcDay AND budget.kind = :kind AND budget.attempts >= :dailyMax)
            )
            """;
    private static final String UPCOMING_CLUB = UPCOMING + """
            , clubs AS (
                SELECT team, min(kickoff) AS kickoff
                FROM (SELECT home AS team, kickoff_at AS kickoff FROM upcoming
                      UNION ALL SELECT away, kickoff_at FROM upcoming) upcoming_teams
                GROUP BY team
            )
            SELECT clubs.team FROM clubs
            LEFT JOIN lmuml.%s cached
                ON cached.season_id = :season AND cached.team_provider_id = clubs.team
            LEFT JOIN lmuml.match_preview_sync_attempts attempted
                ON attempted.season_id = :season AND attempted.kind = :kind
               AND attempted.subject = clubs.team::text
            WHERE (cached.captured_at IS NULL OR cached.captured_at <= :freshAfter)
              AND (attempted.attempted_at IS NULL OR attempted.attempted_at <= :retryAfter)
            ORDER BY clubs.kickoff, clubs.team LIMIT 1
            """;

    private final JdbcClient jdbc;

    ApiFootballProPreviewSchedule(DataSource source) {
        jdbc = JdbcClient.create(source);
    }

    Optional<Work> next(Season season, Instant now) {
        var forecast = modelForecast(season.id(), now);
        if (forecast.isPresent()) return forecast;
        if (season.injuriesAvailable()) {
            var fixtures = injuries(season.id(), now);
            if (!fixtures.isEmpty()) return Optional.of(new Injuries(fixtures));
        }
        return recentTeamMatches(season.id(), now)
                .or(() -> teamLeaguePosition(season.id(), now))
                .or(() -> headToHead(season.id(), now))
                .or(() -> teamForm(season.id(), now));
    }

    private Optional<Work> modelForecast(UUID season, Instant now) {
        return upcoming(UPCOMING + """
                , candidates AS (
                    SELECT upcoming.*, concat(fixture, ':', home, ':', away, ':', extract(epoch FROM kickoff_at)) AS subject
                    FROM upcoming
                    WHERE EXISTS (
                        SELECT 1 FROM lmuml.betting_round_matches member
                        JOIN lmuml.betting_round_groups assigned
                            ON (assigned.season_id, assigned.group_key) = (member.season_id, member.group_key)
                        JOIN lmuml.betting_rounds round ON round.id = assigned.betting_round_id
                        JOIN lmuml.seasons season ON season.id = member.season_id
                        WHERE member.match_id = upcoming.id AND round.published_at <= :now
                          AND season.coverage ->> 'predictions' = 'true'
                    )
                )
                SELECT fixture, home, away, candidates.kickoff_at, candidates.subject
                FROM candidates
                LEFT JOIN lmuml.match_model_forecasts cached
                    ON cached.match_id = candidates.id AND cached.kickoff_at = candidates.kickoff_at
                   AND (cached.home_team_id, cached.away_team_id) =
                       (candidates.home_team_id, candidates.away_team_id)
                LEFT JOIN lmuml.match_preview_sync_attempts attempted
                    ON attempted.season_id = :season AND attempted.kind = :kind
                   AND attempted.subject = candidates.subject
                WHERE cached.match_id IS NULL
                  AND (attempted.attempted_at IS NULL OR attempted.attempted_at <= :retryAfter)
                ORDER BY candidates.kickoff_at, candidates.fixture LIMIT 1
                """, season, now, FORECAST_WINDOW, Duration.ZERO, RequestKind.MODEL_FORECASTS)
                .<Work>query((row, index) -> new ModelForecast(row.getLong("fixture"), row.getLong("home"),
                        row.getLong("away"), row.getObject("kickoff_at", OffsetDateTime.class).toInstant(),
                        row.getString("subject"))).optional();
    }

    private List<Long> injuries(UUID season, Instant now) {
        return upcoming(UPCOMING + """
                SELECT upcoming.fixture FROM upcoming
                LEFT JOIN lmuml.match_preview_absences cached
                    ON cached.match_id = upcoming.id
                   AND cached.home_team_provider_id = upcoming.home
                   AND cached.away_team_provider_id = upcoming.away
                LEFT JOIN lmuml.match_preview_sync_attempts attempted
                    ON attempted.season_id = :season AND attempted.kind = :kind
                   AND attempted.subject = upcoming.fixture::text
                WHERE (cached.captured_at IS NULL OR cached.captured_at <= :freshAfter)
                  AND (attempted.attempted_at IS NULL OR attempted.attempted_at <= :retryAfter)
                ORDER BY upcoming.kickoff_at, upcoming.fixture LIMIT 20
                """, season, now, INJURIES_WINDOW, Duration.ofHours(8), RequestKind.INJURIES)
                .query(Long.class).list();
    }

    private Optional<Work> headToHead(UUID season, Instant now) {
        return upcoming(UPCOMING + """
                , pairs AS (
                    SELECT LEAST(home, away) AS first, GREATEST(home, away) AS second, min(kickoff_at) AS kickoff
                    FROM upcoming GROUP BY 1, 2
                )
                SELECT pairs.first, pairs.second FROM pairs
                LEFT JOIN lmuml.match_preview_head_to_head cached
                    ON cached.first_team_provider_id = pairs.first AND cached.second_team_provider_id = pairs.second
                LEFT JOIN lmuml.match_preview_sync_attempts attempted
                    ON attempted.season_id = :season AND attempted.kind = :kind
                   AND attempted.subject = concat(pairs.first, '-', pairs.second)
                WHERE (cached.captured_at IS NULL OR cached.captured_at <= :freshAfter)
                  AND (attempted.attempted_at IS NULL OR attempted.attempted_at <= :retryAfter)
                ORDER BY pairs.kickoff, pairs.first, pairs.second LIMIT 1
                """, season, now, PREVIEW_WINDOW, Duration.ofDays(2), RequestKind.HEAD_TO_HEAD)
                .<Work>query((row, index) -> new HeadToHead(row.getLong(1), row.getLong(2))).optional();
    }

    private Optional<Work> teamForm(UUID season, Instant now) {
        return upcoming(UPCOMING_CLUB.formatted("match_preview_team_form"),
                season, now, PREVIEW_WINDOW, Duration.ofDays(1), RequestKind.TEAM_FORM)
                .<Work>query((row, index) -> new TeamForm(row.getLong(1))).optional();
    }

    private Optional<Work> recentTeamMatches(UUID season, Instant now) {
        return upcoming(UPCOMING_CLUB.formatted("match_preview_team_recent_matches"),
                season, now, PREVIEW_WINDOW, TEAM_RECENT_MATCHES_FRESHNESS, RequestKind.TEAM_RECENT_MATCHES)
                .<Work>query((row, index) -> new RecentTeamMatches(row.getLong(1))).optional();
    }

    private Optional<Work> teamLeaguePosition(UUID season, Instant now) {
        return upcoming(UPCOMING_CLUB.formatted("match_preview_team_league_positions"),
                season, now, PREVIEW_WINDOW, TEAM_LEAGUE_POSITION_FRESHNESS, RequestKind.TEAM_LEAGUE_POSITIONS)
                .<Work>query((row, index) -> new TeamLeaguePosition(row.getLong(1))).optional();
    }

    private JdbcClient.StatementSpec upcoming(String sql, UUID season, Instant now, Duration horizon,
            Duration freshness, RequestKind kind) {
        var at = now.atOffset(ZoneOffset.UTC);
        return jdbc.sql(sql).param("season", season).param("now", at).param("deadline", at.plus(horizon))
                .param("freshAfter", at.minus(freshness)).param("retryAfter", at.minus(retryDelay(kind)))
                .param("kind", kind.name()).param("utcDay", at.toLocalDate()).param("dailyMax", kind.dailyMax());
    }

    boolean noteAttempt(UUID season, Work work, Instant now) {
        var at = now.atOffset(ZoneOffset.UTC);
        return jdbc.sql("""
                INSERT INTO lmuml.match_preview_sync_attempts AS stored (season_id, kind, subject, attempted_at)
                SELECT :season, :kind, subject, :at FROM unnest(ARRAY[:subjects]::text[]) subjects(subject)
                ON CONFLICT (season_id, kind, subject) DO UPDATE SET attempted_at = EXCLUDED.attempted_at
                WHERE stored.attempted_at <= :retryAfter
                """).param("season", season).param("kind", work.kind().name())
                .param("subjects", work.subjects()).param("at", at)
                .param("retryAfter", at.minus(retryDelay(work.kind()))).update() > 0;
    }

    private static Duration retryDelay(RequestKind kind) {
        return switch (kind) {
            case TEAM_RECENT_MATCHES -> TEAM_RECENT_MATCHES_FRESHNESS;
            case TEAM_LEAGUE_POSITIONS -> TEAM_LEAGUE_POSITION_FRESHNESS;
            default -> RETRY_DELAY;
        };
    }

    sealed interface Work permits HeadToHead, TeamForm, Injuries, RecentTeamMatches, TeamLeaguePosition, ModelForecast {
        RequestKind kind();
        List<String> subjects();
    }

    record ModelForecast(long fixture, long home, long away, Instant kickoffAt, String subject) implements Work {
        @Override public RequestKind kind() { return RequestKind.MODEL_FORECASTS; }
        @Override public List<String> subjects() { return List.of(subject); }
    }

    record HeadToHead(long first, long second) implements Work {
        @Override public RequestKind kind() { return RequestKind.HEAD_TO_HEAD; }
        @Override public List<String> subjects() { return List.of(first + "-" + second); }
    }

    record TeamForm(long team) implements Work {
        @Override public RequestKind kind() { return RequestKind.TEAM_FORM; }
        @Override public List<String> subjects() { return List.of(Long.toString(team)); }
    }

    record RecentTeamMatches(long team) implements Work {
        @Override public RequestKind kind() { return RequestKind.TEAM_RECENT_MATCHES; }
        @Override public List<String> subjects() { return List.of(Long.toString(team)); }
    }

    record TeamLeaguePosition(long team) implements Work {
        @Override public RequestKind kind() { return RequestKind.TEAM_LEAGUE_POSITIONS; }
        @Override public List<String> subjects() { return List.of(Long.toString(team)); }
    }

    record Injuries(List<Long> fixtures) implements Work {
        Injuries {
            fixtures = List.copyOf(fixtures);
        }

        @Override public RequestKind kind() { return RequestKind.INJURIES; }
        @Override public List<String> subjects() { return fixtures.stream().map(Object::toString).toList(); }
    }
}

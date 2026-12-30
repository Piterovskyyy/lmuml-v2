package pl.lmuml.football.apifootball;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.Arrays;
import java.util.List;
import javax.sql.DataSource;

import org.springframework.jdbc.core.simple.JdbcClient;
import pl.lmuml.football.apifootball.ApiFootballProRefreshStore.RequestKind;
import pl.lmuml.football.seasons.ManualSeasonSyncStore;

/** Read-only projections. Account usage is shared, fixture coverage belongs to the selected season. */
public final class FootballMonitor {
    private static final String TODAY = "date_trunc('day', statement_timestamp(), 'UTC')";
    private static final String LATEST_ACCOUNT = """
            SELECT daily_limit, daily_remaining, observed_at FROM lmuml.football_request_log
            WHERE daily_limit IS NOT NULL AND observed_at >= %s
            ORDER BY observed_at DESC, id DESC LIMIT 1
            """.formatted(TODAY);
    // Only a full import saves a match and its teams with the same time.
    private static final String LAST_SCHEDULE_IMPORT = """
            SELECT max(m.provider_observed_at) FROM lmuml.matches m
            JOIN lmuml.seasons s ON s.id = m.season_id
            JOIN lmuml.teams home ON home.id = m.home_team_id AND home.source_captured_at = m.provider_observed_at
            WHERE s.code = :code
            """;
    private final JdbcClient jdbc;

    public FootballMonitor(DataSource source) {
        jdbc = JdbcClient.create(source);
    }

    static int batchSize(JdbcClient jdbc) {
        return jdbc.sql(LATEST_ACCOUNT).query((r, i) -> batchSize(r.getInt(1))).optional().orElse(1);
    }

    private static int batchSize(int limit) {
        return limit >= ApiFootballProRefreshWorker.MINIMUM_PLAN_QUOTA ? 20 : 1;
    }

    public Report read(String code) {
        var account = jdbc.sql(LATEST_ACCOUNT).query((r, i) -> new Account(r.getInt(1), r.getInt(2),
                r.getObject(3, OffsetDateTime.class).toInstant())).optional().orElse(null);
        int manual = jdbc.sql("""
                SELECT CASE WHEN utc_day = (statement_timestamp() AT TIME ZONE 'UTC')::date
                    THEN requests_used ELSE 0 END FROM lmuml.manual_season_sync_budget WHERE singleton
                """).query(Integer.class).single();
        int reserved = jdbc.sql("SELECT coalesce(sum(attempts),0) FROM lmuml.football_reservations_today")
                .query(Integer.class).single();
        int cap = Arrays.stream(RequestKind.values()).mapToInt(RequestKind::dailyMax).sum();
        return new Report(account, reserved, cap, manual, ManualSeasonSyncStore.DAILY_REQUEST_LIMIT,
                account == null ? 1 : batchSize(account.limit()), coverage(code), forecast(code),
                history(), endpoints(), incidents());
    }

    /** What the season's last full schedule import left out. The log counts the fixtures, but does not name them. */
    public SkippedFixtures skippedFixtures(String code) {
        int count = jdbc.sql("""
                SELECT count(*) FROM lmuml.football_request_log WHERE endpoint = :incident AND observed_at >= (%s)
                """.formatted(LAST_SCHEDULE_IMPORT)).param("incident", ApiFootballCatalogImporter.SKIPPED_FIXTURES)
                .param("code", code).query(Integer.class).single();
        if (count == 0) return new SkippedFixtures(0, List.of());
        var outdated = jdbc.sql("""
                SELECT concat(home.name, ' – ', away.name)
                FROM lmuml.matches m
                JOIN lmuml.seasons s ON s.id = m.season_id
                JOIN lmuml.teams home ON home.id = m.home_team_id
                JOIN lmuml.teams away ON away.id = m.away_team_id
                WHERE s.code = :code AND m.provider_observed_at < (%s)
                ORDER BY m.kickoff_at, m.id
                """.formatted(LAST_SCHEDULE_IMPORT)).param("code", code).query(String.class).list();
        // With more matches than incidents, some are simply gone from the provider's schedule.
        return new SkippedFixtures(count, outdated.size() > count ? List.of() : outdated);
    }

    private Coverage coverage(String code) {
        return jdbc.sql("""
                SELECT count(*), count(*) FILTER (WHERE events), count(*) FILTER (WHERE lineups),
                       count(*) FILTER (WHERE statistics), count(*) FILTER (WHERE players),
                       (SELECT count(*) FROM lmuml.fixture_backfill_candidates b
                           JOIN lmuml.seasons s ON b.season_id = s.id WHERE s.code = :code)
                FROM lmuml.finished_fixture_coverage f
                JOIN lmuml.seasons s ON f.season_id = s.id WHERE s.code = :code
                """).param("code", code).query((r, i) -> new Coverage(r.getInt(1), r.getInt(2),
                        r.getInt(3), r.getInt(4), r.getInt(5), r.getInt(6))).single();
    }

    private Forecast forecast(String code) {
        var starts = jdbc.sql("""
                WITH upcoming AS (
                    SELECT m.kickoff_at, (m.kickoff_at AT TIME ZONE 'Europe/Warsaw')::date AS match_day
                    FROM lmuml.matches m JOIN lmuml.seasons s ON s.id = m.season_id
                    WHERE s.code = :code AND m.kickoff_at > statement_timestamp() AND m.provider_status = 'NS'
                )
                SELECT match_day, kickoff_at FROM upcoming WHERE match_day = (SELECT min(match_day) FROM upcoming)
                ORDER BY kickoff_at
                """).param("code", code).query((r, i) -> new Start(r.getObject(1, LocalDate.class),
                        r.getObject(2, OffsetDateTime.class).toInstant())).list();
        if (starts.isEmpty()) return null;
        return new Forecast(starts.getFirst().day(), starts.size(), liveRequests(starts.stream().map(Start::at).toList()));
    }

    // Detail refreshes use batches of 20, so simultaneous games share a request.
    static int liveRequests(List<Instant> starts) {
        var minutes = new java.util.HashMap<Long, Integer>();
        for (var kickoff : starts) {
            long minute = kickoff.getEpochSecond() / 60;
            for (int i = 0; i < 120; i++) minutes.merge(minute + i, 1, Integer::sum);
        }
        int refreshesPerMinute = (int) Duration.ofMinutes(1).dividedBy(RequestKind.FIXTURE_DETAILS.interval());
        return minutes.values().stream().mapToInt(count -> (count + 19) / 20).sum() * refreshesPerMinute;
    }

    private List<Day> history() {
        return jdbc.sql("""
                SELECT (observed_at AT TIME ZONE 'UTC')::date AS day, count(*)
                FROM lmuml.football_request_log
                WHERE observed_at >= %s - interval '6 days' AND outcome <> 'IMPORT_ERROR' AND endpoint <> 'status'
                GROUP BY day ORDER BY day
                """.formatted(TODAY)).query((r, i) -> new Day(r.getObject(1, LocalDate.class), r.getInt(2))).list();
    }

    private List<Endpoint> endpoints() {
        return jdbc.sql("""
                SELECT endpoint, count(*), count(*) FILTER (WHERE outcome <> 'OK'), count(*) FILTER (WHERE retry)
                FROM lmuml.football_request_log
                WHERE observed_at >= %s AND outcome <> 'IMPORT_ERROR'
                GROUP BY endpoint ORDER BY count(*) DESC, endpoint
                """.formatted(TODAY)).query((r, i) -> new Endpoint(r.getString(1), r.getInt(2), r.getInt(3),
                        r.getInt(4))).list();
    }

    private List<Incident> incidents() {
        return jdbc.sql("""
                SELECT observed_at, source, endpoint, outcome, http_status, retry FROM lmuml.football_request_log
                WHERE outcome <> 'OK' OR retry ORDER BY observed_at DESC, id DESC LIMIT 15
                """).query((r, i) -> new Incident(r.getObject(1, OffsetDateTime.class).toInstant(),
                        r.getString(2), r.getString(3), r.getString(4), r.getObject(5, Integer.class),
                        r.getBoolean(6))).list();
    }

    public record Report(Account account, int proReserved, int proCap, int manualReserved, int manualCap,
                         int batchSize, Coverage coverage, Forecast forecast, List<Day> days,
                         List<Endpoint> endpoints, List<Incident> incidents) {}
    public record SkippedFixtures(int count, List<String> matches) {}
    public record Account(int limit, int remaining, Instant observedAt) {}
    public record Coverage(int finished, int events, int lineups, int statistics, int players, int eligible) {}
    private record Start(LocalDate day, Instant at) {}
    public record Forecast(LocalDate day, int fixtures, int liveRequests) {}
    public record Day(LocalDate day, int calls) {}
    public record Endpoint(String path, int calls, int errors, int retries) {}
    public record Incident(Instant at, String source, String endpoint, String outcome, Integer httpStatus, boolean retry) {}
}

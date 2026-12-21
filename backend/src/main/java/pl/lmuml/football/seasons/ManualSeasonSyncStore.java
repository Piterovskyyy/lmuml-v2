package pl.lmuml.football.seasons;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import javax.sql.DataSource;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

public final class ManualSeasonSyncStore {

    // Only seasons actually imported under their API-Football identity may trigger live requests.
    private static final String SUPPORTED_SEASON = """
            s.code = concat('api-football-', c.api_football_id, '-', s.start_year)
            AND s.start_year BETWEEN 1000 AND 9999
            """;
    private static final String WORKER_AVAILABLE =
            "b.worker_seen_at >= statement_timestamp() - interval '2 minutes'";
    private static final String CLAIM_STILL_ACTIVE =
            "started_at >= statement_timestamp() - interval '10 minutes'";
    private static final String UTC_DAY = "(statement_timestamp() AT TIME ZONE 'UTC')::date";
    public static final int DAILY_REQUEST_LIMIT = 4;

    private final JdbcClient jdbc;
    private final TransactionTemplate transaction;

    public ManualSeasonSyncStore(DataSource source, PlatformTransactionManager transactions) {
        jdbc = JdbcClient.create(source);
        transaction = new TransactionTemplate(transactions);
    }

    Status status(String code) {
        boolean available = jdbc.sql("""
                SELECT COALESCE((%s AND %s), FALSE)
                FROM lmuml.seasons s JOIN lmuml.competitions c ON c.id = s.competition_id
                CROSS JOIN lmuml.manual_season_sync_budget b
                WHERE s.code = :code AND b.singleton
                """.formatted(SUPPORTED_SEASON, WORKER_AVAILABLE))
                .param("code", code).query(Boolean.class).optional().orElse(false);
        var requests = jdbc.sql("""
                SELECT q.kind, q.state, COALESCE(q.finished_at, q.started_at, q.requested_at) AS changed_at
                FROM lmuml.manual_season_sync_requests q JOIN lmuml.seasons s ON s.id = q.season_id
                WHERE s.code = :code ORDER BY q.kind
                """).param("code", code).query((row, index) -> new Request(
                Kind.valueOf(row.getString("kind")), State.valueOf(row.getString("state")),
                row.getObject("changed_at", OffsetDateTime.class).toInstant())).list();
        return new Status(available, requests);
    }

    boolean enqueue(String code, Kind kind) {
        return jdbc.sql("""
                INSERT INTO lmuml.manual_season_sync_requests AS q
                    (season_id, kind, request_id, requested_at, state)
                SELECT s.id, :kind, :id, statement_timestamp(), 'QUEUED'
                FROM lmuml.seasons s JOIN lmuml.competitions c ON c.id = s.competition_id
                CROSS JOIN lmuml.manual_season_sync_budget b
                WHERE s.code = :code AND b.singleton AND %s AND %s
                  AND (:kind <> 'DETAILS' OR EXISTS (
                      SELECT 1 FROM lmuml.fixture_backfill_candidates f WHERE f.season_id = s.id))
                ON CONFLICT (season_id, kind) DO UPDATE SET request_id = EXCLUDED.request_id,
                    requested_at = EXCLUDED.requested_at, started_at = NULL, finished_at = NULL, state = 'QUEUED'
                WHERE q.state NOT IN ('QUEUED', 'RUNNING')
                """.formatted(SUPPORTED_SEASON, WORKER_AVAILABLE))
                .param("code", code).param("kind", kind.name()).param("id", UUID.randomUUID()).update() == 1;
    }

    public Optional<Job> claim() {
        return transaction.execute(status -> {
            // This update serializes all workers before they inspect the shared budget and queue.
            jdbc.sql("""
                    UPDATE lmuml.manual_season_sync_budget SET worker_seen_at = statement_timestamp() WHERE singleton
                    """).update();
            expireAbandonedRequests();
            var next = jdbc.sql("""
                    SELECT q.request_id, q.kind, c.api_football_id, s.start_year,
                           CASE WHEN b.utc_day = %s THEN b.requests_used ELSE 0 END AS used
                    FROM lmuml.manual_season_sync_requests q
                    JOIN lmuml.seasons s ON s.id = q.season_id
                    JOIN lmuml.competitions c ON c.id = s.competition_id
                    CROSS JOIN lmuml.manual_season_sync_budget b
                    WHERE b.singleton AND q.state = 'QUEUED' AND %s
                      AND (b.last_started_at IS NULL OR b.last_started_at < statement_timestamp() - interval '20 seconds')
                      AND NOT EXISTS (SELECT 1 FROM lmuml.manual_season_sync_requests WHERE state = 'RUNNING')
                    ORDER BY q.requested_at, q.request_id LIMIT 1
                    """.formatted(UTC_DAY, SUPPORTED_SEASON))
                    .query((row, index) -> new Candidate(new Job(row.getObject("request_id", UUID.class),
                            Kind.valueOf(row.getString("kind")), row.getLong("api_football_id"),
                            row.getInt("start_year")), row.getInt("used"))).optional();
            return next.flatMap(this::reserve);
        });
    }

    private void expireAbandonedRequests() {
        jdbc.sql("""
                UPDATE lmuml.manual_season_sync_requests SET state = 'FAILED', finished_at = statement_timestamp()
                WHERE (state = 'RUNNING' AND NOT (%s))
                   OR (state = 'QUEUED' AND requested_at < statement_timestamp() - interval '5 minutes')
                """.formatted(CLAIM_STILL_ACTIVE)).update();
    }

    private Optional<Job> reserve(Candidate candidate) {
        var job = candidate.job();
        int used = candidate.used() + job.kind().requestCount;
        if (used > DAILY_REQUEST_LIMIT) {
            jdbc.sql("""
                    UPDATE lmuml.manual_season_sync_requests SET state = 'LIMITED', finished_at = statement_timestamp()
                    WHERE request_id = :id AND state = 'QUEUED'
                    """).param("id", job.id()).update();
            return Optional.empty();
        }
        int claimed = jdbc.sql("""
                UPDATE lmuml.manual_season_sync_requests SET state = 'RUNNING', started_at = statement_timestamp()
                WHERE request_id = :id AND state = 'QUEUED'
                """).param("id", job.id()).update();
        if (claimed == 0) return Optional.empty();
        jdbc.sql("""
                UPDATE lmuml.manual_season_sync_budget
                SET last_started_at = statement_timestamp(), utc_day = %s, requests_used = :used
                WHERE singleton
                """.formatted(UTC_DAY)).param("used", used).update();
        return Optional.of(job);
    }

    public boolean completeImport(Job job, Runnable writeImport) {
        return Boolean.TRUE.equals(transaction.execute(status -> {
            var claim = jdbc.sql("""
                    SELECT request_id FROM lmuml.manual_season_sync_requests
                    WHERE request_id = :id AND state = 'RUNNING' AND %s
                    FOR NO KEY UPDATE
                    """.formatted(CLAIM_STILL_ACTIVE))
                    .param("id", job.id()).query(UUID.class).optional();
            if (claim.isEmpty()) return false;

            // Hold the claim until the importer and its success status commit together.
            writeImport.run();
            if (finish(job, State.SUCCEEDED) != 1) {
                throw new IllegalStateException("The manual synchronization claim expired during its import.");
            }
            return true;
        }));
    }

    public void completeWithoutImport(Job job, State state) {
        if (state != State.FAILED && state != State.LIMITED) {
            throw new IllegalArgumentException("Only failure and quota outcomes may finish without an import.");
        }
        finish(job, state);
    }

    private int finish(Job job, State state) {
        return jdbc.sql("""
                UPDATE lmuml.manual_season_sync_requests SET state = :state, finished_at = statement_timestamp()
                WHERE request_id = :id AND state = 'RUNNING'
                  AND (:state <> 'SUCCEEDED' OR %s)
                """.formatted(CLAIM_STILL_ACTIVE)).param("state", state.name()).param("id", job.id()).update();
    }

    public enum Kind {
        RESULTS(2), STANDINGS(1), DETAILS(1);

        private final int requestCount;

        Kind(int requestCount) {
            this.requestCount = requestCount;
        }
    }

    public enum State { QUEUED, RUNNING, SUCCEEDED, FAILED, LIMITED }
    public record Job(UUID id, Kind kind, long leagueId, int season) {}
    record Request(Kind kind, State state, Instant changedAt) {}
    record Status(boolean available, List<Request> requests) {}
    private record Candidate(Job job, int used) {}
}

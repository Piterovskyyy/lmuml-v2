package pl.lmuml.football.apifootball;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.function.Consumer;
import javax.sql.DataSource;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.PlatformTransactionManager;
import pl.lmuml.football.seasons.ManualSeasonSyncStore;
import pl.lmuml.football.seasons.ManualSeasonSyncStore.Job;
import tools.jackson.databind.json.JsonMapper;

/** One budgeted call per job. Results and prediction settlements are never rewritten. */
final class FixtureBackfill {
    private final JdbcClient jdbc;
    private final ApiFootballFixtureDetailsImporter importer;

    FixtureBackfill(DataSource source, PlatformTransactionManager transactions) {
        jdbc = JdbcClient.create(source);
        importer = new ApiFootballFixtureDetailsImporter(source, transactions);
    }

    void run(Job job, ManualSeasonSyncStore queue, ApiFootballClient client, JsonMapper json) {
        var candidates = jdbc.sql("""
                SELECT f.api_football_id, f.events, f.lineups, f.statistics, f.players
                FROM lmuml.fixture_backfill_candidates f
                JOIN lmuml.manual_season_sync_requests q ON q.season_id = f.season_id
                WHERE q.request_id = :id AND q.state = 'RUNNING'
                ORDER BY f.attempted_at NULLS FIRST, f.kickoff_at DESC, f.api_football_id
                LIMIT :batch
                """).param("id", job.id()).param("batch", FootballMonitor.batchSize(jdbc))
                .query((row, i) -> new Candidate(row.getLong(1), row.getBoolean(2), row.getBoolean(3),
                        row.getBoolean(4), row.getBoolean(5))).list();
        if (candidates.isEmpty()) {
            queue.completeImport(job, () -> {});
            return;
        }
        fetch(candidates, job.leagueId(), job.season(), client, json, write -> queue.completeImport(job, write));
    }

    ApiFootballResponse.Quota fetch(List<Candidate> candidates, long leagueId, int year, ApiFootballClient client,
                                    JsonMapper json, Consumer<Runnable> commit) {
        var ids = candidates.stream().map(Candidate::id).toList();
        var captured = Instant.now();
        var payload = ids.size() == 1 ? client.fetchFixtureDetails(ids.getFirst()) : client.fetchFixtureDetails(ids);
        var root = json.readTree(payload.json());
        var samples = ids.size() == 1
                ? List.of(ApiFootballFixtureDetailsSample.decode(ids.getFirst(), captured, root, json))
                : ApiFootballFixtureDetailsSample.decodeBatch(ids, captured, root, json);
        if (samples.size() != ids.size()) throw new IllegalArgumentException("Incomplete fixture response.");
        for (var fixture : root.path("response")) {
            var league = fixture.path("league");
            if (league.path("id").asLong() != leagueId || league.path("season").asInt() != year
                    || !List.of("FT", "PEN", "AET").contains(fixture.path("fixture").path("status").path("short").asString())) {
                throw new IllegalArgumentException("Expected a finished fixture from the requested season.");
            }
        }
        var requested = candidates.stream().collect(java.util.stream.Collectors.toMap(Candidate::id, row -> row));
        commit.accept(() -> {
            importer.importBatch(samples.stream().map(sample -> requested.get(sample.fixtureId()).missing(sample)).toList());
            jdbc.sql("""
                    INSERT INTO lmuml.fixture_backfill_attempts (match_id, attempted_at)
                    SELECT id, statement_timestamp() FROM lmuml.matches WHERE api_football_id IN (:ids)
                    ON CONFLICT (match_id) DO UPDATE SET attempted_at = excluded.attempted_at
                    """).param("ids", ids).update();
        });
        return payload.quota();
    }

    record Candidate(long id, boolean events, boolean lineups, boolean statistics, boolean players) {
        ApiFootballFixtureDetailsSample missing(ApiFootballFixtureDetailsSample sample) {
            return new ApiFootballFixtureDetailsSample(id, sample.homeTeamId(), sample.awayTeamId(),
                    events ? Optional.empty() : sample.events(), lineups ? Optional.empty() : sample.lineups(),
                    statistics ? Optional.empty() : sample.statistics(), players ? Optional.empty() : sample.players());
        }
    }
}

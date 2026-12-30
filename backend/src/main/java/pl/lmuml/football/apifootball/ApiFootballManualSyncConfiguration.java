package pl.lmuml.football.apifootball;

import java.time.Instant;
import java.util.concurrent.atomic.AtomicInteger;
import javax.sql.DataSource;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnNotWebApplication;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.transaction.PlatformTransactionManager;
import pl.lmuml.errors.FailureSummary;
import pl.lmuml.football.apifootball.ApiFootballSnapshot.Endpoint;
import pl.lmuml.football.seasons.ManualSeasonSyncStore;
import pl.lmuml.football.seasons.ManualSeasonSyncStore.Job;
import pl.lmuml.football.seasons.ManualSeasonSyncStore.Kind;
import pl.lmuml.football.seasons.ManualSeasonSyncStore.State;
import tools.jackson.databind.json.JsonMapper;

@Configuration(proxyBeanMethods = false)
@Profile("api-football-manual-sync & !migration")
@ConditionalOnNotWebApplication
@EnableScheduling
class ApiFootballManualSyncConfiguration {

    @Bean
    Worker manualSeasonSyncWorker(DataSource dataSource, PlatformTransactionManager transactions,
            ApiFootballClient client, JsonMapper json) {
        return new Worker(new ManualSeasonSyncStore(dataSource, transactions), client, json,
                new ApiFootballCatalogImporter(dataSource, transactions, json),
                new ApiFootballStandingsImporter(dataSource, transactions, json),
                new FixtureBackfill(dataSource, transactions));
    }

    record Worker(ManualSeasonSyncStore queue, ApiFootballClient client, JsonMapper json,
            ApiFootballCatalogImporter catalog, ApiFootballStandingsImporter standings, FixtureBackfill backfill) {

        private static final Logger LOG = LoggerFactory.getLogger(Worker.class);

        @Scheduled(fixedDelay = 5000)
        void process() {
            queue.claim().ifPresent(job -> {
                try {
                    synchronize(job);
                } catch (ApiFootballException failure) {
                    var outcome = Integer.valueOf(429).equals(failure.httpStatus()) || exhausted(failure.quota())
                            ? State.LIMITED : State.FAILED;
                    queue.completeWithoutImport(job, outcome);
                } catch (RuntimeException failure) {
                    client.recordImportError(job.kind().name().toLowerCase(java.util.Locale.ROOT));
                    LOG.warn("Could not import manual API-Football request {} ({})", job.id(),
                            FailureSummary.of(failure));
                    queue.completeWithoutImport(job, State.FAILED);
                }
            });
        }

        private void synchronize(Job job) {
            // The time before a request, as in the automatic sync: a late response never replaces newer data.
            var capturedAt = Instant.now();
            if (job.kind() == Kind.DETAILS) {
                backfill.run(job, queue, client, json);
            } else if (job.kind() == Kind.STANDINGS) {
                var payload = client.fetchStandings(job.leagueId(), job.season());
                var prepared = standings.prepare(snapshot(job, Endpoint.STANDINGS, capturedAt, payload));
                queue.completeImport(job, () -> standings.importPrepared(prepared));
            } else {
                var metadata = client.fetchLeagues(job.leagueId(), job.season());
                if (exhausted(metadata.quota())) {
                    queue.completeWithoutImport(job, State.LIMITED);
                    return;
                }
                var leagues = snapshot(job, Endpoint.LEAGUES, capturedAt, metadata);
                var fixtures = client.fetchFixtures(job.leagueId(), job.season());
                var prepared = catalog.prepare(leagues, snapshot(job, Endpoint.FIXTURES, capturedAt, fixtures));
                var skipped = new AtomicInteger();
                if (queue.completeImport(job, () -> skipped.set(catalog.importPrepared(prepared).skipped()))) {
                    for (int i = 0; i < skipped.get(); i++) {
                        client.recordImportError(ApiFootballCatalogImporter.SKIPPED_FIXTURES);
                    }
                }
            }
        }

        private ApiFootballSnapshot snapshot(Job job, Endpoint endpoint, Instant capturedAt, ApiFootballPayload payload) {
            return new ApiFootballSnapshot(endpoint, job.leagueId(), job.season(), capturedAt,
                    json.readTree(payload.json()));
        }

        private static boolean exhausted(ApiFootballResponse.Quota quota) {
            return quota != null && (Integer.valueOf(0).equals(quota.dailyRemaining())
                    || Integer.valueOf(0).equals(quota.minuteRemaining()));
        }
    }
}

package pl.lmuml.football.apifootball;

import java.time.Duration;
import java.util.List;
import java.util.Set;
import javax.sql.DataSource;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnNotWebApplication;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import pl.lmuml.football.apifootball.FixtureBackfill.Candidate;
import tools.jackson.databind.json.JsonMapper;

@Configuration(proxyBeanMethods = false)
@Profile("api-football-archive & !migration")
@ConditionalOnNotWebApplication
class ApiFootballArchiveConfiguration {
    static final int RESERVE = 20;

    @Bean
    ApplicationRunner archiveDetails(DataSource source, PlatformTransactionManager transactions,
            ApiFootballClient client, JsonMapper json, @Value("${lmuml.archive.league}") long league,
            @Value("${lmuml.archive.year}") int year, @Value("${lmuml.archive.scope}") String scope,
            @Value("${lmuml.archive.limit}") int limit) {
        return args -> {
            if (limit < 1 || limit > 100 || league <= 0 || year < 1000 || year > 9999
                    || !Set.of("league", "knockout", "all").contains(scope)) {
                throw new IllegalArgumentException("Invalid archive parameters.");
            }
            var candidates = missing(JdbcClient.create(source), league, year, scope);
            if (candidates.isEmpty()) {
                System.out.println("No eligible missing fixture details.");
                return;
            }
            var account = client.accountUsage();
            int calls = allowedCalls(account, limit);
            int batch = account.dailyLimit() >= ApiFootballProRefreshWorker.MINIMUM_PLAN_QUOTA ? 20 : 1;
            var backfill = new FixtureBackfill(source, transactions);
            var transaction = new TransactionTemplate(transactions);
            System.out.printf("Archive: %d eligible fixtures, %d calls available, batch size %d.%n",
                    candidates.size(), calls, batch);
            for (int i = 0; i < calls && i * batch < candidates.size(); i++) {
                var chunk = candidates.subList(i * batch, Math.min(candidates.size(), (i + 1) * batch));
                if (i > 0) Thread.sleep(Duration.ofSeconds(batch == 1 ? 7 : 1));
                FixtureBackfill.BatchResult result;
                try {
                    result = backfill.fetch(chunk, league, year, client, json,
                            write -> transaction.executeWithoutResult(status -> write.run()));
                } catch (IllegalArgumentException invalid) {
                    client.recordImportError("details");
                    throw invalid;
                }
                var quota = result.quota();
                System.out.printf("Archive: call %d, checked %d fixtures, skipped %d in this batch, remaining quota %s.%n",
                        i + 1, i * batch + chunk.size(), result.skipped(), quota == null ? null : quota.dailyRemaining());
                if (quota == null || quota.dailyRemaining() == null || quota.dailyRemaining() <= RESERVE) break;
                if (Integer.valueOf(0).equals(quota.minuteRemaining())) Thread.sleep(Duration.ofMinutes(1));
            }
        };
    }

    static int allowedCalls(ApiFootballClient.AccountUsage account, int limit) {
        // Allow for the status request even if the returned counter hasn't caught up yet.
        return account.active() ? Math.max(0, Math.min(limit, account.dailyLimit() - account.used() - RESERVE - 1)) : 0;
    }

    static List<Candidate> missing(JdbcClient jdbc, long league, int year, String scope) {
        return jdbc.sql("""
                SELECT f.api_football_id, f.events, f.lineups, f.statistics, f.players
                FROM lmuml.fixture_backfill_candidates f
                JOIN lmuml.matches m ON m.id = f.id
                JOIN lmuml.seasons s ON s.id = f.season_id
                WHERE s.code = :code AND s.ends_on < (statement_timestamp() AT TIME ZONE 'UTC')::date
                  AND (:scope = 'all'
                      OR (:scope = 'league' AND m.api_round LIKE 'League Stage%')
                      OR (:scope = 'knockout' AND m.api_round IN
                          ('Knockout Round Play-offs', 'Round of 16', 'Quarter-finals', 'Semi-finals', 'Final')))
                ORDER BY f.attempted_at NULLS FIRST,
                    CASE WHEN :scope = 'league' THEN f.kickoff_at END ASC,
                    f.kickoff_at DESC, f.api_football_id
                """).param("code", "api-football-" + league + "-" + year).param("scope", scope)
                .query((r, i) -> new Candidate(r.getLong(1), r.getBoolean(2), r.getBoolean(3),
                        r.getBoolean(4), r.getBoolean(5))).list();
    }
}

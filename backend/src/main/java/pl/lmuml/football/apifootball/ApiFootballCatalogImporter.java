package pl.lmuml.football.apifootball;

import javax.sql.DataSource;

import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.json.JsonMapper;

final class ApiFootballCatalogImporter {

    /** Name of the incident recorded for every fixture that an import left out. The organiser's panel counts them. */
    static final String SKIPPED_FIXTURES = "skipped_fixtures";

    private final ApiFootballImportMapper mapper;
    private final ApiFootballSnapshotStore snapshots;
    private final ApiFootballCatalogWriter catalog;
    private final TransactionTemplate transaction;

    ApiFootballCatalogImporter(DataSource dataSource, PlatformTransactionManager transactions, JsonMapper json) {
        mapper = new ApiFootballImportMapper(json);
        snapshots = new ApiFootballSnapshotStore(dataSource, transactions, json);
        catalog = new ApiFootballCatalogWriter(dataSource, json);
        transaction = new TransactionTemplate(transactions);
    }

    ImportResult importSnapshots(ApiFootballSnapshot leagues, ApiFootballSnapshot fixtures) {
        return importPrepared(prepare(leagues, fixtures));
    }

    PreparedCatalog prepare(ApiFootballSnapshot leagues, ApiFootballSnapshot fixtures) {
        return new PreparedCatalog(leagues, fixtures, mapper.map(leagues, fixtures));
    }

    ImportResult importPrepared(PreparedCatalog prepared) {
        return transaction.execute(status -> {
            // Consistent lock order and rejection of stale input before catalog writes.
            snapshots.save(prepared.leagues());
            snapshots.save(prepared.fixtures());
            var batch = prepared.batch();
            var plan = catalog.write(batch);
            return new ImportResult(1, 1, batch.teams().size(),
                    batch.matches().size() - plan.postponed().size() - plan.superseded().size(),
                    batch.skippedFixtures().size() + plan.postponed().size());
        });
    }

    record PreparedCatalog(ApiFootballSnapshot leagues, ApiFootballSnapshot fixtures, ApiFootballImportBatch batch) {}

    record ImportResult(int competitions, int seasons, int teams, int matches, int skipped) {}
}

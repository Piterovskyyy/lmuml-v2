package pl.lmuml.football.apifootball;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.TreeMap;
import java.util.UUID;
import javax.sql.DataSource;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import pl.lmuml.errors.FailureSummary;
import pl.lmuml.football.apifootball.ApiFootballImportBatch.Match;
import pl.lmuml.football.apifootball.ApiFootballProRefreshStore.Season;
import pl.lmuml.football.seasons.SeasonFixturesLock;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

final class ApiFootballProFixtureImporter {
    private static final Logger LOG = LoggerFactory.getLogger(ApiFootballProFixtureImporter.class);
    private final JdbcClient jdbc;
    private final TransactionTemplate transaction;
    private final ApiFootballCatalogWriter catalog;
    private final ApiFootballFixtureDetailsImporter details;
    private final JsonMapper json;

    ApiFootballProFixtureImporter(DataSource source, PlatformTransactionManager transactions, JsonMapper json) {
        jdbc = JdbcClient.create(source);
        transaction = new TransactionTemplate(transactions);
        catalog = new ApiFootballCatalogWriter(source, json);
        details = new ApiFootballFixtureDetailsImporter(source, transactions);
        this.json = json;
    }

    int refresh(Season season, List<Long> ids, Instant requestedAt, ApiFootballPayload payload,
                ApiFootballClient client) {
        // The database rounds to microseconds, which would date the result after its own timeline.
        var capturedAt = requestedAt.truncatedTo(ChronoUnit.MICROS);
        var raw = json.readTree(payload.json());
        var response = ApiFootballFixturePayload.fixtureResponse(ids, raw);
        var incoming = usableResults(season, ids, response, client);
        var skipped = ids.stream().filter(id -> !incoming.containsKey(id)).toList();
        if (!skipped.isEmpty()) LOG.warn("Skipped API-Football results for fixtures {}", skipped);
        if (incoming.isEmpty()) throw new IllegalArgumentException("The response has no usable fixture results.");
        skipped.forEach(id -> client.recordImportError("fixture_details"));

        var affected = transaction.execute(status -> {
            SeasonFixturesLock.acquire(jdbc, season.id());
            var updated = new HashSet<Long>();
            for (var match : incoming.values()) {
                var existing = storedFixture(season.id(), match.providerId());
                // A full schedule import may have renumbered the fixture since these IDs were selected.
                if (existing.isEmpty() || !existing.get().canRefresh(match, capturedAt)) continue;
                catalog.writeMatch(season.id(), match, existing.get().home(), existing.get().away(), capturedAt);
                updated.add(match.providerId());
            }
            if (!updated.isEmpty()) catalog.publishRevision(season.id(), capturedAt);
            return updated;
        });
        if (!affected.isEmpty()) refreshDetails(affected, capturedAt, response, client);
        return affected.size();
    }

    // One missing or invalid fixture must not hold back the other scores. A foreign or repeated ID
    // means the response cannot be trusted at all.
    private static TreeMap<Long, Match> usableResults(Season season, List<Long> ids, JsonNode response,
            ApiFootballClient client) {
        var unverified = new HashSet<>(ids);
        var results = new TreeMap<Long, Match>();
        for (var item : response) {
            long id = fixtureId(item);
            if (id == 0) continue;
            if (!unverified.remove(id)) {
                throw new IllegalArgumentException("The response includes an unexpected or duplicate fixture.");
            }
            try {
                var fixture = client.decodeFixtureResult(item);
                if (fixture.league() == null || !Long.valueOf(season.leagueId()).equals(fixture.league().id())
                        || !Integer.valueOf(season.year()).equals(fixture.league().season())) {
                    throw new IllegalArgumentException("The fixture belongs to a different league or season.");
                }
                results.put(id, ApiFootballImportMapper.match(fixture));
            } catch (JacksonException | IllegalArgumentException invalid) {
                // The caller reports every requested fixture without a result.
                LOG.warn("Unusable API-Football result for fixture {} ({})", id, FailureSummary.of(invalid));
            }
        }
        return results;
    }

    private static long fixtureId(JsonNode item) {
        return item.path("fixture").path("id").asLong(0);
    }

    private void refreshDetails(Set<Long> affected, Instant capturedAt, JsonNode response,
            ApiFootballClient client) {
        var samples = new ArrayList<ApiFootballFixtureDetailsSample>(affected.size());
        for (var fixture : response) {
            long id = fixtureId(fixture);
            if (!affected.contains(id)) continue;
            var skipped = new ArrayList<String>();
            try {
                samples.add(ApiFootballFixtureDetailsSample.decodeFixture(id, capturedAt, fixture, json,
                        (section, failure) -> skipped.add(section + ": " + FailureSummary.of(failure))));
            } catch (IllegalArgumentException incomplete) {
                skipped.add("fixture: " + FailureSummary.of(incomplete));
            }
            if (!skipped.isEmpty()) {
                LOG.warn("Skipped API-Football details for fixture {}: {}", id, skipped);
                client.recordImportError("fixture_details");
            }
        }
        if (!samples.isEmpty()) details.importBatch(samples);
    }

    private Optional<StoredFixture> storedFixture(UUID season, long fixture) {
        return jdbc.sql("""
                SELECT m.home_team_id, m.away_team_id, home.api_football_id, away.api_football_id,
                       m.provider_observed_at
                FROM lmuml.matches m
                JOIN lmuml.teams home ON home.id = m.home_team_id
                JOIN lmuml.teams away ON away.id = m.away_team_id
                WHERE m.season_id = :season AND m.api_football_id = :fixture
                FOR UPDATE OF m
                """).param("season", season).param("fixture", fixture)
                .query((row, index) -> new StoredFixture(row.getObject(1, UUID.class), row.getObject(2, UUID.class),
                        row.getLong(3), row.getLong(4), row.getObject(5, OffsetDateTime.class))).optional();
    }

    private record StoredFixture(UUID home, UUID away, long homeProvider, long awayProvider,
                                 OffsetDateTime observedAt) {
        boolean canRefresh(Match match, Instant capturedAt) {
            // Participant corrections go through the full catalog, which can resolve a new team.
            return homeProvider == match.homeTeamId() && awayProvider == match.awayTeamId()
                    && (observedAt == null || observedAt.toInstant().isBefore(capturedAt));
        }
    }
}

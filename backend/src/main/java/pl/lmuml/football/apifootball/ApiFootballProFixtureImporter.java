package pl.lmuml.football.apifootball;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import javax.sql.DataSource;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import pl.lmuml.football.apifootball.ApiFootballImportBatch.Match;
import pl.lmuml.football.apifootball.ApiFootballProRefreshStore.Season;
import pl.lmuml.football.seasons.SeasonFixturesLock;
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

    int refresh(Season season, List<Long> ids, Instant capturedAt, ApiFootballPayload payload,
                ApiFootballClient client) {
        var raw = json.readTree(payload.json());
        if (ids.size() == 1) {
            ApiFootballFixturePayload.response(ids.getFirst(), ApiFootballClient.FIXTURES_ENDPOINT, "id", raw);
        } else {
            ApiFootballFixturePayload.batchResponse(ids, raw);
        }
        var unverified = new HashSet<>(ids);
        var incoming = client.decodeFixtures(payload).items().stream().map(fixture -> {
            if (fixture.league() == null || !Long.valueOf(season.leagueId()).equals(fixture.league().id())
                    || !Integer.valueOf(season.year()).equals(fixture.league().season())) {
                throw new IllegalArgumentException("The fixture belongs to a different league or season.");
            }
            var match = ApiFootballImportMapper.match(fixture);
            if (!unverified.remove(match.providerId())) {
                throw new IllegalArgumentException("The response includes an unexpected or duplicate fixture.");
            }
            return match;
        }).sorted(Comparator.comparingLong(Match::providerId)).toList();
        if (!unverified.isEmpty()) throw new IllegalArgumentException("The response omitted a requested fixture.");

        var affected = transaction.execute(status -> {
            SeasonFixturesLock.acquire(jdbc, season.id());
            var updated = new HashSet<Long>();
            for (var match : incoming) {
                var existing = storedFixture(season.id(), match.providerId());
                if (!existing.canRefresh(match, capturedAt)) continue;
                catalog.writeMatch(season.id(), match, existing.home(), existing.away(), capturedAt);
                updated.add(match.providerId());
            }
            if (!updated.isEmpty()) publishRevision(season.id(), capturedAt);
            return updated;
        });
        if (!affected.isEmpty()) refreshDetails(affected, capturedAt, raw.path("response"));
        return affected.size();
    }

    private void refreshDetails(Set<Long> affected, Instant capturedAt, tools.jackson.databind.JsonNode response) {
        var samples = new ArrayList<ApiFootballFixtureDetailsSample>(affected.size());
        for (var fixture : response) {
            long id = fixture.path("fixture").path("id").asLong();
            if (!affected.contains(id)) continue;
            try {
                samples.add(ApiFootballFixtureDetailsSample.decodeFixture(id, capturedAt, fixture, json));
            } catch (IllegalArgumentException incomplete) {
                // In-play payloads can be incomplete. The already committed score stays visible.
                LOG.debug("API-Football details for fixture {} are not ready to import", id);
            }
        }
        if (!samples.isEmpty()) details.importBatch(samples);
    }

    private StoredFixture storedFixture(UUID season, long fixture) {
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
                        row.getLong(3), row.getLong(4), row.getObject(5, OffsetDateTime.class))).single();
    }

    private void publishRevision(UUID season, Instant capturedAt) {
        jdbc.sql("""
                INSERT INTO lmuml.season_fixture_refresh_times AS stored (season_id, captured_at)
                VALUES (:season, :capturedAt)
                ON CONFLICT (season_id) DO UPDATE SET captured_at = EXCLUDED.captured_at
                WHERE stored.captured_at < EXCLUDED.captured_at
                """).param("season", season).param("capturedAt", capturedAt.atOffset(ZoneOffset.UTC)).update();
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

package pl.lmuml.football.apifootball;

import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

import org.springframework.jdbc.core.simple.JdbcClient;
import pl.lmuml.football.apifootball.ApiFootballImportBatch.Match;

/**
 * Recognises a stored match that the provider now lists under a new fixture ID, so that the match keeps its betting
 * round and predictions. The snapshot has already proved that the response covers the whole season.
 */
final class ApiFootballRenumberedFixtures {
    private static final Set<String> FINISHED_STATUSES = Set.of("FT", "AET", "PEN", "AWD", "WO");
    private static final Duration LONGEST_WAIT = Duration.ofDays(2);

    private final JdbcClient jdbc;

    ApiFootballRenumberedFixtures(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /** Call with the season's fixture lock held. */
    Plan find(UUID seasonId, ApiFootballImportBatch batch) {
        var listed = batch.matches().stream().map(Match::providerId).collect(Collectors.toSet());
        if (listed.isEmpty()) return new Plan(Map.of(), Set.of());
        var known = new HashSet<>(jdbc.sql("SELECT api_football_id FROM lmuml.matches WHERE api_football_id IN (:ids)")
                .param("ids", listed).query(Long.class).list());
        var added = batch.matches().stream()
                .filter(match -> match.apiRound() != null && !known.contains(match.providerId()))
                .collect(Collectors.groupingBy(match ->
                        new Pairing(match.apiRound(), match.homeTeamId(), match.awayTeamId())));
        if (added.isEmpty()) return new Plan(Map.of(), Set.of());

        Map<Pairing, List<StoredFixture>> unlisted = storedFixtures(seasonId).stream()
                .filter(stored -> !listed.contains(stored.providerId()))
                .collect(Collectors.groupingBy(StoredFixture::pairing));
        var renumbered = new HashMap<Long, StoredFixture>();
        var postponed = new HashSet<Long>();
        added.forEach((pairing, fixtures) -> {
            var candidates = unlisted.getOrDefault(pairing, List.of());
            // Never guess between several matches, and never replace a result that players were scored on.
            if (fixtures.size() != 1 || candidates.size() != 1
                    || FINISHED_STATUSES.contains(candidates.getFirst().status())) return;
            long fixture = fixtures.getFirst().providerId();
            var stored = candidates.getFirst();
            if (mayStillBeListed(stored, batch)) postponed.add(fixture);
            else renumbered.put(fixture, stored);
        });
        return new Plan(renumbered, postponed);
    }

    // A skipped fixture still has its ID at the provider, and so has one that was refreshed after this response.
    // An ID that no valid response has confirmed for two days no longer holds back the new one.
    private static boolean mayStillBeListed(StoredFixture stored, ApiFootballImportBatch batch) {
        var skipped = batch.skippedFixtures();
        var capturedAt = batch.fixtureSnapshot().capturedAt();
        if (stored.observedAt() == null || !stored.observedAt().isAfter(capturedAt.minus(LONGEST_WAIT))) return false;
        return skipped.contains(stored.providerId()) || skipped.contains(ApiFootballImportBatch.UNREADABLE_ID)
                || stored.observedAt().isAfter(capturedAt);
    }

    private List<StoredFixture> storedFixtures(UUID seasonId) {
        return jdbc.sql("""
                SELECT m.id, m.api_football_id, m.api_round, home.api_football_id AS home, away.api_football_id AS away,
                       m.provider_status, m.provider_observed_at
                FROM lmuml.matches m
                JOIN lmuml.teams home ON home.id = m.home_team_id
                JOIN lmuml.teams away ON away.id = m.away_team_id
                WHERE m.season_id = :season AND m.api_round IS NOT NULL
                """).param("season", seasonId).query((row, index) -> {
            var observedAt = row.getObject("provider_observed_at", OffsetDateTime.class);
            // Matches missing from the response keep the spelling from the import that last listed them.
            var round = ApiFootballRoundName.normalize(row.getString("api_round"));
            return new StoredFixture(row.getObject("id", UUID.class), row.getLong("api_football_id"),
                    new Pairing(round, row.getLong("home"), row.getLong("away")), row.getString("provider_status"),
                    observedAt == null ? null : observedAt.toInstant());
        }).list();
    }

    private record Pairing(String round, long homeTeam, long awayTeam) {}

    record StoredFixture(UUID id, long providerId, Pairing pairing, String status, Instant observedAt) {}

    /**
     * {@code renumbered} maps new provider IDs to stored matches. {@code postponed} holds new IDs that look like a
     * stored match whose old ID may still be in use. Saving them now would leave the same match in the catalog twice.
     */
    record Plan(Map<Long, StoredFixture> renumbered, Set<Long> postponed) {
        long storedProviderId(Match match) {
            var stored = renumbered.get(match.providerId());
            return stored == null ? match.providerId() : stored.providerId();
        }
    }
}

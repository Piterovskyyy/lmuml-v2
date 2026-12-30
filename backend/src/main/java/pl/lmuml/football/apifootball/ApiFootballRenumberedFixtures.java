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
    private static final Plan NOTHING_NEW = new Plan(Map.of(), Set.of(), Set.of());

    private final JdbcClient jdbc;

    ApiFootballRenumberedFixtures(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /** Call with the season's fixture lock held. */
    Plan find(UUID seasonId, ApiFootballImportBatch batch) {
        var listed = batch.matches().stream().map(Match::providerId).collect(Collectors.toSet());
        if (listed.isEmpty()) return NOTHING_NEW;
        var known = new HashSet<>(jdbc.sql("SELECT api_football_id FROM lmuml.matches WHERE api_football_id IN (:ids)")
                .param("ids", listed).query(Long.class).list());
        var added = batch.matches().stream()
                .filter(match -> match.apiRound() != null && !known.contains(match.providerId())).toList();
        if (added.isEmpty()) return NOTHING_NEW;

        var stored = storedFixtures(seasonId).stream().collect(Collectors.groupingBy(StoredFixture::pairing));
        var cancelled = batch.matches().stream().filter(ApiFootballRenumberedFixtures::isCancelled)
                .map(Match::providerId).collect(Collectors.toSet());
        var active = batch.matches().stream().filter(match -> !isCancelled(match))
                .map(Pairing::of).collect(Collectors.toSet());
        var renumbered = new HashMap<Long, StoredFixture>();
        var postponed = new HashSet<Long>();
        // A cancelled ID never adds a second match, and never competes with an ID of the same match that is not cancelled.
        var superseded = added.stream().filter(ApiFootballRenumberedFixtures::isCancelled)
                .filter(match -> active.contains(Pairing.of(match)) || stored.containsKey(Pairing.of(match)))
                .map(Match::providerId).collect(Collectors.toCollection(HashSet::new));
        var replacements = added.stream().filter(match -> !isCancelled(match) || !active.contains(Pairing.of(match)))
                .collect(Collectors.groupingBy(Pairing::of));
        replacements.forEach((pairing, fixtures) -> {
            var matches = stored.getOrDefault(pairing, List.of());
            var candidates = matches.stream().filter(match -> !listed.contains(match.providerId())).toList();
            // A match whose ID is gone comes before one that the response lists as cancelled.
            if (candidates.isEmpty() && active.contains(pairing)) {
                candidates = matches.stream().filter(match -> cancelled.contains(match.providerId())).toList();
            }
            // Never guess between several matches, and never replace a result that players were scored on.
            if (fixtures.size() != 1 || candidates.size() != 1
                    || FINISHED_STATUSES.contains(candidates.getFirst().status())) return;
            long fixture = fixtures.getFirst().providerId();
            var match = candidates.getFirst();
            superseded.remove(fixture);
            if (mustWait(match, listed.contains(match.providerId()), cancelled.contains(fixture), batch)) {
                postponed.add(fixture);
            } else {
                renumbered.put(fixture, match);
                if (listed.contains(match.providerId())) superseded.add(match.providerId());
            }
        });
        return new Plan(renumbered, postponed, superseded);
    }

    private static boolean isCancelled(Match match) {
        return "CANC".equals(match.providerStatus());
    }

    // A skipped fixture still has its ID at the provider, and so has one that was refreshed after this response.
    // An ID that no valid response has confirmed for two days no longer holds back the new one.
    private static boolean mustWait(StoredFixture stored, boolean listedAsCancelled, boolean replacementCancelled,
                                    ApiFootballImportBatch batch) {
        var skipped = batch.skippedFixtures();
        var capturedAt = batch.fixtureSnapshot().capturedAt();
        // The match is still listed under its own ID, only with invalid data.
        if (replacementCancelled && skipped.contains(stored.providerId())) return true;
        if (stored.observedAt() == null || !stored.observedAt().isAfter(capturedAt.minus(LONGEST_WAIT))) return false;
        if (stored.observedAt().isAfter(capturedAt)) return true;
        if (listedAsCancelled) return false;
        // The match may have already left this cancelled ID, and its present one is only missing from the response.
        return replacementCancelled || skipped.contains(stored.providerId())
                || skipped.contains(ApiFootballImportBatch.UNREADABLE_ID);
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

    private record Pairing(String round, long homeTeam, long awayTeam) {
        static Pairing of(Match match) {
            return new Pairing(match.apiRound(), match.homeTeamId(), match.awayTeamId());
        }
    }

    record StoredFixture(UUID id, long providerId, Pairing pairing, String status, Instant observedAt) {}

    /**
     * {@code renumbered} maps new provider IDs to stored matches. {@code postponed} holds new IDs that look like a
     * stored match whose old ID may still be in use. Saving them now would leave the same match in the catalog twice.
     * {@code superseded} holds cancelled IDs of matches that are in the catalog under another ID.
     */
    record Plan(Map<Long, StoredFixture> renumbered, Set<Long> postponed, Set<Long> superseded) {
        boolean saves(Match match) {
            return !postponed.contains(match.providerId()) && !superseded.contains(match.providerId());
        }

        long storedProviderId(Match match) {
            var stored = renumbered.get(match.providerId());
            return stored == null ? match.providerId() : stored.providerId();
        }
    }
}

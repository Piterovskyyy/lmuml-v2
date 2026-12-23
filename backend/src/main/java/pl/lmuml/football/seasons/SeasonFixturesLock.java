package pl.lmuml.football.seasons;

import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;

public final class SeasonFixturesLock {

    private SeasonFixturesLock() {}

    // Take this in a separate statement so the next READ COMMITTED snapshot includes
    // a reschedule that was in flight at kickoff. Other players can read concurrently.
    public static void shareForRound(JdbcClient jdbc, UUID roundId) {
        jdbc.sql("""
                SELECT 1 FROM lmuml.betting_rounds r
                CROSS JOIN LATERAL pg_advisory_xact_lock_shared(
                    hashtextextended('lmuml:season-fixtures:' || CAST(r.season_id AS text), 0))
                WHERE r.id = :roundId AND r.published_at IS NOT NULL
                """)
                .param("roundId", roundId)
                .query(Integer.class)
                .optional();
    }

    // Both import and first publication hold this lock in their database transactions.
    public static void acquire(JdbcClient jdbc, UUID seasonId) {
        jdbc.sql("""
                SELECT 1 FROM pg_advisory_xact_lock(hashtextextended('lmuml:season-fixtures:' || CAST(:seasonId AS text), 0))
                """)
                .param("seasonId", seasonId)
                .query(Integer.class)
                .single();
    }
}

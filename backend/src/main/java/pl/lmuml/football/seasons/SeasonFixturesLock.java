package pl.lmuml.football.seasons;

import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;

public final class SeasonFixturesLock {

    private SeasonFixturesLock() {}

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

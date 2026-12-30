package pl.lmuml.player;

import java.sql.SQLException;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;
import java.util.stream.Stream;

import com.zaxxer.hikari.HikariDataSource;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;
import org.springframework.jdbc.support.JdbcTransactionManager;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import pl.lmuml.player.PredictionLeaderboard.Sort;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

/** One read serves many people, so each of them must still see only their own marks and places. */
@Testcontainers
@Timeout(60)
class SharedStandingsIT {

    private static final String SEASON = "ranking-2026";

    @Container
    static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer(
            DockerImageName.parse("postgres:18.7-trixie@sha256:6ffe8a1f493d046f17c6ba72238347d9b9c63bf90d1dd385ecee394942eaf8bc")
                    .asCompatibleSubstituteFor("postgres"))
            .withDatabaseName("lmuml_test").withUsername("test_admin")
            .withPassword("test-only-admin-password").withInitScript("db/test-app-role.sql");

    private HikariDataSource source;
    private HikariDataSource ownerSource;
    private JdbcTemplate owner;
    private PlayerRankingQuery ranking;
    private RoundRecapQuery recap;

    @BeforeEach
    void prepareLeague() {
        ownerSource = pool("lmuml_migrator_test", "test-only-migrator-password");
        Flyway.configure().dataSource(ownerSource).schemas("lmuml").defaultSchema("lmuml").createSchemas(false)
                .cleanDisabled(true).locations("classpath:db/migration")
                .placeholders(Map.of("runtime", "lmuml_app_test", "importer", "lmuml_importer_test")).load().migrate();
        owner = new JdbcTemplate(ownerSource);
        owner.update("""
                INSERT INTO lmuml.players (id, email, display_name, password_hash)
                VALUES (gen_random_uuid(), 'ada.ranking@example.test', 'Ada', repeat('0', 96))
                """);
        new ResourceDatabasePopulator(new ClassPathResource("db/fixtures/player-ranking.sql")).execute(ownerSource);
        source = pool("lmuml_app_test", "test-only-app-password");
        var transactions = new JdbcTransactionManager(source);
        ranking = new PlayerRankingQuery(source, transactions);
        recap = new RoundRecapQuery(source, transactions);
    }

    @AfterEach
    void close() {
        source.close();
        ownerSource.close();
    }

    @Test
    void playersWaitingForTheSameReadGetTheirOwnView() throws SQLException {
        UUID ada = player("ada.ranking@example.test");
        UUID cezary = player("cezary.ranking@example.test");
        var separate = List.of(currentPlayers(ada), currentPlayers(cezary), currentPlayers(null));
        assertThat(separate).containsExactly(List.of("Ada"), List.of("Cezary"), List.of());
        var separateRecaps = List.of(ownRecap(ada), ownRecap(cezary));
        assertThat(separateRecaps.get(0)).isNotEqualTo(separateRecaps.get(1));

        var together = whileReadsAreBlocked(List.of(() -> currentPlayers(ada), () -> currentPlayers(cezary),
                () -> currentPlayers(null), () -> ownRecap(ada), () -> ownRecap(cezary)));

        assertThat(together).isEqualTo(Stream.concat(separate.stream(), separateRecaps.stream()).toList());
    }

    /** The first two questions hold their reads on a locked table, so all the others share the next ones. */
    private List<Object> whileReadsAreBlocked(List<Callable<Object>> questions) throws SQLException {
        try (var lock = ownerSource.getConnection(); var statement = lock.createStatement()) {
            lock.setAutoCommit(false);
            statement.execute("LOCK TABLE lmuml.player_predictions IN ACCESS EXCLUSIVE MODE");
            var first = List.of(start(() -> currentPlayers(null)), start(() -> ownRecap(null)));
            await().until(() -> blockedReads() == 2);
            var waiting = questions.stream().map(SharedStandingsIT::start).toList();
            await().until(() -> waiting.stream()
                    .allMatch(reader -> reader.thread().getState() == Thread.State.TIMED_WAITING));
            lock.rollback();
            first.forEach(Reader::answer);
            return waiting.stream().map(Reader::answer).toList();
        }
    }

    private int blockedReads() {
        return owner.queryForObject("SELECT count(*) FROM pg_locks WHERE NOT granted", Integer.class);
    }

    private List<String> currentPlayers(UUID viewer) {
        return ranking.find(SEASON, null, null, viewer, Sort.POINTS).orElseThrow().entries().stream()
                .filter(PlayerRankingQuery.Entry::isCurrentPlayer).map(PlayerRankingQuery.Entry::displayName).toList();
    }

    private Object ownRecap(UUID viewer) {
        return recap.find(SEASON, viewer).orElseThrow();
    }

    private UUID player(String email) {
        return owner.queryForObject("SELECT id FROM lmuml.players WHERE email = ?", UUID.class, email);
    }

    private static Reader start(Callable<Object> question) {
        var answer = new FutureTask<>(question);
        return new Reader(Thread.ofPlatform().daemon().start(answer), answer);
    }

    private static HikariDataSource pool(String user, String password) {
        var pool = new HikariDataSource();
        pool.setJdbcUrl(POSTGRES.getJdbcUrl());
        pool.setUsername(user);
        pool.setPassword(password);
        pool.setSchema("lmuml");
        pool.setMaximumPoolSize(5);
        return pool;
    }

    private record Reader(Thread thread, FutureTask<Object> task) {
        Object answer() {
            try {
                return task.get(20, TimeUnit.SECONDS);
            } catch (Exception failure) {
                throw new AssertionError(failure);
            }
        }
    }
}

package pl.lmuml.football.apifootball;

import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.UUID;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.support.JdbcTransactionManager;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.client.RestClient;
import org.springframework.web.context.WebApplicationContext;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import static java.nio.charset.StandardCharsets.UTF_8;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@Testcontainers
@ExtendWith(OutputCaptureExtension.class)
@SpringBootTest(properties = "lmuml.player.enabled=true")
class ApiFootballRenumberedFixturesIT {

    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final int YEAR = 2026;
    private static final long OLD = 7001;
    private static final long NEW = 9001;
    private static final Instant NOW = Instant.now().truncatedTo(ChronoUnit.SECONDS);
    private static final Instant YESTERDAY = NOW.minus(Duration.ofDays(1));
    private static final Instant TODAY = NOW.minus(Duration.ofMinutes(5));
    private static final Instant LATER = NOW.minus(Duration.ofMinutes(1));
    private static final Fixture OTHER = new Fixture(7050, 203, 204);

    @Container
    static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer(
            DockerImageName.parse("postgres:18.6-trixie@sha256:edb0c08dc33befd0262ab3b5cf1c4f3f8cfd8b09e88c05b45adee29d6761ddb6")
                    .asCompatibleSubstituteFor("postgres"))
            .withDatabaseName("lmuml_test").withUsername("test_admin")
            .withPassword("test-only-admin-password").withInitScript("db/test-app-role.sql");

    private final JdbcTemplate owner = new JdbcTemplate(connection("lmuml_migrator_test", "test-only-migrator-password"));
    private final DriverManagerDataSource source = connection("lmuml_importer_test", "test-only-importer-password");
    private final JdbcTransactionManager transactions = new JdbcTransactionManager(source);
    private final ApiFootballCatalogImporter importer = new ApiFootballCatalogImporter(source, transactions, JSON);

    @Autowired
    private WebApplicationContext context;

    @DynamicPropertySource
    static void databaseProperties(DynamicPropertyRegistry properties) {
        Flyway.configure().dataSource(connection("lmuml_migrator_test", "test-only-migrator-password"))
                .defaultSchema("lmuml").schemas("lmuml").createSchemas(false).locations("classpath:db/migration")
                .placeholders(Map.of("runtime", "lmuml_app_test", "importer", "lmuml_importer_test")).load().migrate();
        properties.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        properties.add("spring.datasource.username", () -> "lmuml_app_test");
        properties.add("spring.datasource.password", () -> "test-only-app-password");
    }

    @BeforeEach
    void emptyCatalog() {
        for (var table : List.of("api_football_snapshots", "player_predictions", "players", "betting_round_matches",
                "betting_round_groups", "betting_rounds", "matches", "seasons", "teams", "competitions",
                "football_request_log")) {
            owner.update("DELETE FROM lmuml." + table);
        }
    }

    // The old kickoff was still ahead when the match had really started, so both picks were accepted after the whistle.
    @Test
    void aPublishedMatchKeepsItsRoundAndPicksAndIsScoredUnderTheNewNumber(CapturedOutput output) throws Exception {
        importSchedule(YESTERDAY, fixture(OLD).startsAt(NOW.plus(Duration.ofHours(1))), OTHER);
        publishRoundWithEveryMatch();
        savePick("Ada", OLD, 2, 1);
        savePick("Borys", OLD, 1, 1);
        savePick("Ada", OTHER.id(), 0, 0);
        var match = matches().get(OLD);
        var membership = owner.queryForList("SELECT * FROM lmuml.betting_round_matches ORDER BY match_id");
        var picks = owner.queryForList("SELECT * FROM lmuml.player_predictions ORDER BY player_id, match_id");
        var started = fixture(NEW).startsAt(NOW.minus(Duration.ofHours(2)));

        var result = importSchedule(TODAY, started.withStatus("2H", 1, 0), OTHER);

        assertThat(result.matches()).isEqualTo(2);
        assertThat(result.skipped()).isZero();
        assertThat(matches()).containsOnlyKeys(OTHER.id(), NEW).containsEntry(NEW, match);
        assertThat(owner.queryForList("SELECT * FROM lmuml.betting_round_matches ORDER BY match_id")).isEqualTo(membership);
        assertThat(owner.queryForList("SELECT * FROM lmuml.player_predictions ORDER BY player_id, match_id")).isEqualTo(picks);
        assertThat(owner.queryForObject("SELECT revision FROM lmuml.season_fixture_refresh_times", Long.class)).isEqualTo(2);
        assertThat(output).contains("fixture 7001 is now fixture 9001. Match " + match);

        assertThat(refreshResults(started.withStatus("FT", 2, 1))).isEqualTo(1);

        var body = MockMvcBuilders.webAppContextSetup(context).build()
                .perform(get("/api/v1/player/seasons/api-football-2-2026/ranking")).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        assertThat(JSON.readTree(body).path("entries").valueStream().toList())
                .extracting(entry -> entry.path("displayName").asString(), entry -> entry.path("points").asInt(),
                        entry -> entry.path("exactScores").asInt(), entry -> entry.path("settledPredictions").asInt())
                .containsExactly(tuple("Ada", 10, 1, 1), tuple("Borys", 4, 0, 1));
    }

    @Test
    void followsRepeatedChangesAndAnOlderSpellingOfTheRound() {
        importSchedule(YESTERDAY, fixture(OLD), OTHER);
        var match = matches().get(OLD);
        owner.update("UPDATE lmuml.matches SET api_round = 'League stage - 1 ' WHERE api_football_id = ?", OLD);

        importSchedule(TODAY, fixture(NEW), OTHER);
        importSchedule(LATER, fixture(9101), OTHER);

        assertThat(matches()).containsOnlyKeys(OTHER.id(), 9101L).containsEntry(9101L, match);
        assertThat(owner.queryForList("SELECT DISTINCT api_round FROM lmuml.matches", String.class))
                .containsExactly("League Stage - 1");
    }

    @Test
    void keepsBothLegsOfATieApart() {
        var firstLeg = fixture(7001).inRound("Round of 16");
        var secondLeg = new Fixture(7002, 202, 201).inRound("Round of 16");
        importSchedule(YESTERDAY, firstLeg, secondLeg);
        var before = matches();

        importSchedule(TODAY, firstLeg.numbered(9002), secondLeg.numbered(9001));

        assertThat(matches()).containsOnly(Map.entry(9002L, before.get(7001L)), Map.entry(9001L, before.get(7002L)));
    }

    @ParameterizedTest
    @ValueSource(strings = {"PST", "CANC", "ABD", "TBD", "1H"})
    void renumbersAMatchWithoutAFinalResult(String status) {
        importSchedule(YESTERDAY, fixture(OLD).withStatus(status), OTHER);
        var match = matches().get(OLD);

        importSchedule(TODAY, fixture(NEW), OTHER);

        assertThat(matches()).containsOnlyKeys(OTHER.id(), NEW).containsEntry(NEW, match);
    }

    @ParameterizedTest
    @ValueSource(strings = {"FT", "AET", "PEN", "AWD", "WO"})
    void neverRenumbersAFinishedMatch(String status) {
        importSchedule(YESTERDAY, fixture(OLD).withStatus(status, 1, 0), OTHER);

        assertAddsASeparateMatch(fixture(NEW), OTHER);
    }

    @Test
    void neverRenumbersAMatchThatTheProviderStillLists() {
        importSchedule(YESTERDAY, fixture(OLD), OTHER);

        assertAddsASeparateMatch(fixture(OLD).withStatus("PST"), fixture(NEW), OTHER);
    }

    @Test
    void aNewNumberTakesOverFromTheCancelledOneListedNextToIt() {
        importSchedule(YESTERDAY, fixture(OLD), OTHER);
        publishRoundWithEveryMatch();
        savePick("Ada", OLD, 2, 1);
        var match = matches().get(OLD);
        var membership = owner.queryForList("SELECT * FROM lmuml.betting_round_matches ORDER BY match_id");
        var picks = owner.queryForList("SELECT * FROM lmuml.player_predictions");
        var cancelled = fixture(OLD).withStatus("CANC");

        for (var time : List.of(TODAY, LATER)) {
            var result = importSchedule(time, cancelled, fixture(NEW), OTHER);

            assertThat(result.matches()).isEqualTo(2);
            assertThat(result.skipped()).isZero();
            assertThat(matches()).containsOnlyKeys(OTHER.id(), NEW).containsEntry(NEW, match);
            assertThat(statusOf(NEW)).isEqualTo("NS");
        }
        importSchedule(NOW, fixture(NEW).withStatus("FT", 2, 1), cancelled, OTHER);

        assertThat(matches()).containsOnlyKeys(OTHER.id(), NEW).containsEntry(NEW, match);
        assertThat(statusOf(NEW)).isEqualTo("FT");
        assertThat(owner.queryForList("SELECT * FROM lmuml.betting_round_matches ORDER BY match_id")).isEqualTo(membership);
        assertThat(owner.queryForList("SELECT * FROM lmuml.player_predictions")).isEqualTo(picks);
    }

    @Test
    void aMatchCancelledEarlierContinuesUnderTheNewNumber() {
        importSchedule(YESTERDAY, fixture(OLD), OTHER);
        var match = matches().get(OLD);
        var cancelled = fixture(OLD).withStatus("CANC");
        importSchedule(TODAY, cancelled, OTHER);
        assertThat(statusOf(OLD)).isEqualTo("CANC");

        // An unreadable record cannot be the old number, because the response lists it.
        importer.importSnapshots(leagues(YEAR, LATER), schedule(YEAR, LATER, 1, cancelled.json(), fixture(NEW).json(),
                OTHER.json(), OTHER.json().replace("\"id\":7050", "\"id\":null")));

        assertThat(matches()).containsOnlyKeys(OTHER.id(), NEW).containsEntry(NEW, match);
        assertThat(statusOf(NEW)).isEqualTo("NS");
    }

    @Test
    void aCancelledNumberTakesTheMatchBackOnlyWhenTheOtherOneIsMissingForTwoDays() {
        var start = TODAY.minus(Duration.ofDays(2));
        var cancelled = fixture(OLD).withStatus("CANC");
        importSchedule(start, fixture(NEW), OTHER);
        var match = matches().get(NEW);

        assertThat(importSchedule(YESTERDAY, cancelled, OTHER).skipped()).isEqualTo(1);
        assertThat(matches()).containsOnlyKeys(OTHER.id(), NEW);
        assertThat(statusOf(NEW)).isEqualTo("NS");

        assertThat(importSchedule(TODAY, cancelled, OTHER).skipped()).isZero();
        assertThat(matches()).containsOnlyKeys(OTHER.id(), OLD).containsEntry(OLD, match);
        assertThat(statusOf(OLD)).isEqualTo("CANC");

        importSchedule(LATER, cancelled, fixture(NEW), OTHER);
        assertThat(matches()).containsOnlyKeys(OTHER.id(), NEW).containsEntry(NEW, match);
    }

    @Test
    void aCancelledNumberNeverTakesAMatchWhosePresentNumberIsListedWithInvalidData() {
        importSchedule(TODAY.minus(Duration.ofDays(3)), fixture(NEW), OTHER);
        var before = matches();
        var cancelled = fixture(OLD).withStatus("CANC");
        var invalid = fixture(NEW).json().replace("\"id\":5", "\"id\":0");

        var result = importer.importSnapshots(leagues(YEAR, TODAY),
                schedule(YEAR, TODAY, 1, cancelled.json(), OTHER.json(), invalid));

        assertThat(result.skipped()).isEqualTo(2);
        assertThat(matches()).isEqualTo(before);
        assertThat(statusOf(NEW)).isEqualTo("NS");
        assertThat(importSchedule(LATER, cancelled, fixture(NEW), OTHER).skipped()).isZero();
        assertThat(matches()).isEqualTo(before);
    }

    @Test
    void aThirdNumberContinuesTheMatchThatIsGoneRatherThanTheCancelledOne() {
        importSchedule(YESTERDAY, fixture(OLD).withStatus("PST"), OTHER);
        importSchedule(YESTERDAY.plusSeconds(60), fixture(OLD).withStatus("PST"), fixture(NEW), OTHER);
        var before = matches();
        assertThat(before).containsOnlyKeys(OLD, NEW, OTHER.id());

        importSchedule(TODAY, fixture(OLD).withStatus("CANC"), fixture(9101), OTHER);

        assertThat(matches()).containsOnly(Map.entry(OLD, before.get(OLD)), Map.entry(9101L, before.get(NEW)),
                Map.entry(OTHER.id(), before.get(OTHER.id())));
        assertThat(statusOf(OLD)).isEqualTo("CANC");
    }

    @Test
    void aCancelledNumberNeverAddsASecondMatch() {
        var cancelled = fixture(OLD).withStatus("CANC");
        importSchedule(YESTERDAY, cancelled, fixture(NEW), OTHER);
        assertThat(matches()).containsOnlyKeys(OTHER.id(), NEW);

        importSchedule(TODAY, cancelled, fixture(NEW).withStatus("FT", 1, 0), OTHER);
        importSchedule(LATER, cancelled, OTHER);

        assertThat(matches()).containsOnlyKeys(OTHER.id(), NEW);
        assertThat(statusOf(NEW)).isEqualTo("FT");
    }

    @Test
    void aCancelledMatchWithoutAnotherNumberIsStoredAsBefore() {
        importSchedule(YESTERDAY, fixture(OLD).withStatus("CANC"), OTHER);

        assertThat(matches()).containsOnlyKeys(OLD, OTHER.id());
        assertThat(statusOf(OLD)).isEqualTo("CANC");
    }

    @Test
    void neverGuessesWhichOfTwoNewNumbersReplacesACancelledMatch() {
        importSchedule(YESTERDAY, fixture(OLD), OTHER);

        assertAddsASeparateMatch(fixture(OLD).withStatus("CANC"), fixture(NEW), fixture(9002), OTHER);
    }

    @ParameterizedTest
    @ValueSource(strings = {"FT", "AET", "PEN", "AWD", "WO"})
    void neverReplacesAFinishedMatchThatIsNowCancelled(String status) {
        importSchedule(YESTERDAY, fixture(OLD).withStatus(status, 1, 0), OTHER);

        assertAddsASeparateMatch(fixture(OLD).withStatus("CANC"), fixture(NEW), OTHER);
    }

    @Test
    void aCancellationFromBeforeTheLatestRefreshDoesNotMoveTheMatch() {
        importSchedule(YESTERDAY, fixture(OLD), OTHER);
        var before = matches();
        owner.update("UPDATE lmuml.matches SET provider_observed_at = ? WHERE api_football_id = ?",
                java.sql.Timestamp.from(TODAY.plusSeconds(1)), OLD);

        assertThat(importSchedule(TODAY, fixture(OLD).withStatus("CANC"), fixture(NEW), OTHER).skipped()).isEqualTo(1);

        assertThat(matches()).isEqualTo(before);
        assertThat(statusOf(OLD)).isEqualTo("NS");
    }

    @Test
    void neverGuessesBetweenTwoStoredMatches() {
        importSchedule(YESTERDAY, fixture(OLD), fixture(7002), OTHER);

        assertAddsASeparateMatch(fixture(NEW), OTHER);
    }

    @Test
    void neverGuessesBetweenTwoNewNumbers() {
        importSchedule(YESTERDAY, fixture(OLD), OTHER);

        assertAddsASeparateMatch(fixture(NEW), fixture(9002), OTHER);
    }

    @Test
    void neverRenumbersAcrossRoundsTeamsOrSeasons() {
        importSchedule(2025, YESTERDAY, fixture(7100).inRound("League Stage - 5"));
        importSchedule(YESTERDAY, fixture(OLD), fixture(7002).inRound(null), OTHER);

        assertAddsASeparateMatch(fixture(NEW).inRound("League Stage - 2"), new Fixture(9002, 202, 201),
                new Fixture(9003, 201, 203), fixture(9004).inRound(null), fixture(9005).inRound("League Stage - 5"), OTHER);
    }

    @Test
    void leavesTwoStoredMatchesApartWhenOnlyOneIsStillListed() {
        importSchedule(YESTERDAY, fixture(OLD), fixture(NEW), OTHER);
        var before = matches();

        importSchedule(TODAY, fixture(NEW), OTHER);

        assertThat(matches()).isEqualTo(before);
    }

    @Test
    void waitsWhileTheOldNumberIsAmongSkippedFixtures() {
        importSchedule(YESTERDAY, fixture(OLD), OTHER);

        assertRenumbersOnlyInTheNextImport(fixture(OLD).json().replace("\"id\":5", "\"id\":0"));
    }

    @Test
    void waitsWhileASkippedFixtureHasNoReadableNumber() {
        importSchedule(YESTERDAY, fixture(OLD), OTHER);

        assertRenumbersOnlyInTheNextImport(fixture(OLD).json().replace("\"id\":7001", "\"id\":null"));
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', textBlock = """
            "id":5    | "id":0
            "id":7001 | "id":null
            """)
    void stopsWaitingForAnOldNumberThatWasNotConfirmedForTwoDays(String field, String invalid) {
        var lastConfirmed = TODAY.minus(Duration.ofDays(2));
        importSchedule(lastConfirmed, fixture(OLD), OTHER);
        var match = matches().get(OLD);
        var skipped = fixture(OLD).json().replace(field, invalid);

        importer.importSnapshots(leagues(YEAR, TODAY.minusSeconds(1)),
                schedule(YEAR, TODAY.minusSeconds(1), 1, fixture(NEW).json(), OTHER.json(), skipped));
        assertThat(matches()).containsOnlyKeys(OLD, OTHER.id());

        var result = importer.importSnapshots(leagues(YEAR, TODAY),
                schedule(YEAR, TODAY, 1, fixture(NEW).json(), OTHER.json(), skipped));
        assertThat(result.skipped()).isEqualTo(1);
        assertThat(matches()).containsOnlyKeys(OTHER.id(), NEW).containsEntry(NEW, match);
    }

    private void assertRenumbersOnlyInTheNextImport(String skipped) {
        var before = matches();

        var partial = importer.importSnapshots(leagues(YEAR, TODAY),
                schedule(YEAR, TODAY, 1, fixture(NEW).json(), OTHER.json(), skipped));

        assertThat(partial.matches()).isEqualTo(1);
        assertThat(partial.skipped()).isEqualTo(2);
        assertThat(matches()).isEqualTo(before);

        assertThat(importSchedule(LATER, fixture(NEW), OTHER).skipped()).isZero();
        assertThat(matches()).containsOnlyKeys(OTHER.id(), NEW).containsEntry(NEW, before.get(OLD));
    }

    @Test
    void waitsWhenTheOldNumberWasRefreshedAfterThisResponse() {
        importSchedule(YESTERDAY, fixture(OLD), OTHER);
        var before = matches();
        owner.update("UPDATE lmuml.matches SET provider_observed_at = ? WHERE api_football_id = ?",
                java.sql.Timestamp.from(TODAY.plusSeconds(1)), OLD);

        assertThat(importSchedule(TODAY, fixture(NEW), OTHER).skipped()).isEqualTo(1);

        assertThat(matches()).isEqualTo(before);
        importSchedule(LATER, fixture(NEW), OTHER);
        assertThat(matches()).containsOnlyKeys(OTHER.id(), NEW).containsEntry(NEW, before.get(OLD));
    }

    @Test
    void tellsTheOrganiserWhichMatchesTheLastImportLeftOut() throws Exception {
        var journal = new FootballRequestJournal(source, true);
        var invalid = fixture(OLD).json().replace("\"id\":5", "\"id\":0");
        var later = new Fixture(7060, 205, 206);
        importSchedule(YESTERDAY, fixture(OLD), OTHER, later);
        assertThat(skippedFixtures()).isEqualTo(JSON.readTree("{\"count\":0,\"matches\":[]}"));

        importer.importSnapshots(leagues(YEAR, TODAY), schedule(YEAR, TODAY, 1, OTHER.json(), later.json(), invalid));
        journal.importError("skipped_fixtures");
        // Results refreshed between two imports of the schedule do not bring the skipped match back.
        refreshResults(OTHER.withStatus("1H", 1, 0));
        assertThat(skippedFixtures()).isEqualTo(JSON.readTree("{\"count\":1,\"matches\":[\"Team 201 – Team 202\"]}"));

        var tomorrow = NOW.plus(Duration.ofDays(1));
        importSchedule(tomorrow, fixture(OLD), OTHER, later);
        assertThat(skippedFixtures()).isEqualTo(JSON.readTree("{\"count\":0,\"matches\":[]}"));
    }

    @Test
    void doesNotNameMatchesWhenSomeOfThemMayBeGoneFromTheProvider() throws Exception {
        importSchedule(YESTERDAY, fixture(OLD), new Fixture(7060, 205, 206), OTHER);
        importer.importSnapshots(leagues(YEAR, TODAY), schedule(YEAR, TODAY, 1, OTHER.json(),
                new Fixture(7070, 207, 208).json().replace("\"id\":5", "\"id\":0")));
        new FootballRequestJournal(source, true).importError("skipped_fixtures");

        assertThat(skippedFixtures()).isEqualTo(JSON.readTree("{\"count\":1,\"matches\":[]}"));
    }

    private JsonNode skippedFixtures() throws Exception {
        var body = MockMvcBuilders.webAppContextSetup(context).build()
                .perform(get("/api/admin/seasons/api-football-2-2026/sync-status")).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(UTF_8);
        return JSON.readTree(body).path("skippedFixtures");
    }

    @Test
    void anIncompleteOrMostlyInvalidResponseChangesNothing() {
        importSchedule(YESTERDAY, fixture(OLD), OTHER);
        var before = matches();
        var invalid = OTHER.json().replace("\"id\":5", "\"id\":0");

        assertThatThrownBy(() -> schedule(YEAR, TODAY, 2, fixture(NEW).json(), OTHER.json()))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> importer.importSnapshots(leagues(YEAR, TODAY), schedule(YEAR, TODAY, 1,
                fixture(NEW).json(), invalid, invalid.replace("7050", "7051")))).isInstanceOf(IllegalArgumentException.class);

        assertThat(matches()).isEqualTo(before);
    }

    @Test
    void aRolledBackImportKeepsTheOldNumberAndLeavesNoTrace(CapturedOutput output) {
        importSchedule(YESTERDAY, fixture(OLD), OTHER);
        var before = matches();

        new TransactionTemplate(transactions).executeWithoutResult(manualSync -> {
            importSchedule(TODAY, fixture(NEW), OTHER);
            manualSync.setRollbackOnly();
        });

        assertThat(matches()).isEqualTo(before);
        assertThat(output).doesNotContain("is now fixture");
    }

    @Test
    void aResultRequestedUnderTheOldNumberDoesNotHoldBackTheOthers() {
        importSchedule(YESTERDAY, fixture(OLD), OTHER);
        importSchedule(TODAY, fixture(NEW), OTHER);

        assertThat(refreshResults(fixture(OLD).withStatus("1H", 0, 0), OTHER.withStatus("1H", 3, 0))).isEqualTo(1);

        assertThat(matches()).containsOnlyKeys(OTHER.id(), NEW);
        assertThat(owner.queryForObject("SELECT home_goals FROM lmuml.matches WHERE api_football_id = ?", Integer.class,
                OTHER.id())).isEqualTo(3);
    }

    private void assertAddsASeparateMatch(Fixture... fixtures) {
        var before = matches();

        assertThat(importSchedule(TODAY, fixtures).skipped()).isZero();

        assertThat(matches()).containsAllEntriesOf(before);
        assertThat(matches().keySet()).containsAll(Arrays.stream(fixtures).map(Fixture::id).toList());
    }

    private String statusOf(long fixture) {
        return owner.queryForObject("SELECT provider_status FROM lmuml.matches WHERE api_football_id = ?", String.class,
                fixture);
    }

    private Map<Long, UUID> matches() {
        var matches = new TreeMap<Long, UUID>();
        owner.query("SELECT api_football_id, id FROM lmuml.matches",
                row -> { matches.put(row.getLong(1), row.getObject(2, UUID.class)); });
        return matches;
    }

    private void publishRoundWithEveryMatch() {
        var round = UUID.randomUUID();
        owner.update("""
                INSERT INTO lmuml.betting_rounds (id, season_id, number, published_at)
                SELECT ?, id, 1, now() - interval '20 hours' FROM lmuml.seasons
                """, round);
        owner.update("""
                INSERT INTO lmuml.betting_round_groups (season_id, group_key, tournament_round, betting_round_id)
                SELECT id, 'league:1', 'League Stage - 1', ? FROM lmuml.seasons
                """, round);
        owner.update("""
                INSERT INTO lmuml.betting_round_matches (match_id, season_id, group_key)
                SELECT id, season_id, 'league:1' FROM lmuml.matches
                """);
    }

    private void savePick(String player, long fixture, int home, int away) {
        owner.update("""
                INSERT INTO lmuml.players (id, email, display_name, password_hash)
                VALUES (gen_random_uuid(), lower(?) || '@example.test', ?, repeat('0', 96)) ON CONFLICT DO NOTHING
                """, player, player);
        owner.update("""
                INSERT INTO lmuml.player_predictions (player_id, match_id, home_team_id, away_team_id, home_goals, away_goals)
                SELECT player.id, match.id, match.home_team_id, match.away_team_id, ?, ?
                FROM lmuml.players player, lmuml.matches match
                WHERE player.display_name = ? AND match.api_football_id = ?
                """, home, away, player, fixture);
    }

    private int refreshResults(Fixture... fixtures) {
        var season = new ApiFootballProRefreshStore.Season(owner.queryForObject("SELECT id FROM lmuml.seasons", UUID.class),
                2, YEAR, false, false, false, false, false, false);
        var ids = Arrays.stream(fixtures).map(Fixture::id).toList();
        var body = """
                {"get":"fixtures","parameters":{"%s":"%s"},"errors":[],"results":%d,
                 "paging":{"current":1,"total":1},"response":[%s]}
                """.formatted(ids.size() == 1 ? "id" : "ids", String.join("-", ids.stream().map(Object::toString).toList()),
                fixtures.length, String.join(",", Arrays.stream(fixtures).map(Fixture::json).toList()));
        return new ApiFootballProFixtureImporter(source, transactions, JSON).refresh(season, ids, LATER,
                new ApiFootballPayload(body.getBytes(UTF_8), null, null), new ApiFootballClient(RestClient.create(), JSON));
    }

    private ApiFootballCatalogImporter.ImportResult importSchedule(Instant time, Fixture... fixtures) {
        return importSchedule(YEAR, time, fixtures);
    }

    private ApiFootballCatalogImporter.ImportResult importSchedule(int year, Instant time, Fixture... fixtures) {
        return importer.importSnapshots(leagues(year, time), schedule(year, time, 1,
                Arrays.stream(fixtures).map(fixture -> fixture.json().replace("\"season\":2026", "\"season\":" + year))
                        .toArray(String[]::new)));
    }

    private static ApiFootballSnapshot leagues(int year, Instant time) {
        return new ApiFootballSnapshot(ApiFootballSnapshot.Endpoint.LEAGUES, 2, year, time, JSON.readTree("""
                {"get":"leagues","parameters":{"id":"2","season":"%d"},"errors":[],"results":1,
                 "paging":{"current":1,"total":1},"response":[{"league":{"id":2,"name":"Example cup"},
                 "seasons":[{"year":%d}]}]}
                """.formatted(year, year)));
    }

    private static ApiFootballSnapshot schedule(int year, Instant time, int pages, String... fixtures) {
        return new ApiFootballSnapshot(ApiFootballSnapshot.Endpoint.FIXTURES, 2, year, time, JSON.readTree("""
                {"get":"fixtures","parameters":{"league":"2","season":"%d"},"errors":[],"results":%d,
                 "paging":{"current":1,"total":%d},"response":[%s]}
                """.formatted(year, fixtures.length, pages, String.join(",", fixtures))));
    }

    private static Fixture fixture(long id) {
        return new Fixture(id, 201, 202);
    }

    private static DriverManagerDataSource connection(String username, String password) {
        return new DriverManagerDataSource(POSTGRES.getJdbcUrl(), username, password);
    }

    private record Fixture(long id, int home, int away, String round, Instant kickoff, String status,
                           Integer homeGoals, Integer awayGoals) {
        Fixture(long id, int home, int away) {
            this(id, home, away, "League Stage - 1", NOW.plus(Duration.ofDays(2)), "NS", null, null);
        }

        Fixture numbered(long number) {
            return new Fixture(number, home, away, round, kickoff, status, homeGoals, awayGoals);
        }

        Fixture inRound(String name) {
            return new Fixture(id, home, away, name, kickoff, status, homeGoals, awayGoals);
        }

        Fixture startsAt(Instant time) {
            return new Fixture(id, home, away, round, time, status, homeGoals, awayGoals);
        }

        Fixture withStatus(String code) {
            return withStatus(code, null, null);
        }

        Fixture withStatus(String code, Integer homeScore, Integer awayScore) {
            return new Fixture(id, home, away, round, kickoff, code, homeScore, awayScore);
        }

        String json() {
            return """
                    {"fixture":{"id":%d,"date":"%s","status":{"short":"%s"},"venue":{"id":5}},
                     "league":{"id":2,"season":2026,"round":%s},
                     "teams":{"home":{"id":%d,"name":"Team %d"},"away":{"id":%d,"name":"Team %d"}},
                     "goals":{"home":%s,"away":%s},"score":{"fulltime":{"home":%s,"away":%s}}}
                    """.formatted(id, kickoff, status, round == null ? null : '"' + round + '"', home, home, away, away,
                    homeGoals, awayGoals, homeGoals, awayGoals);
        }
    }
}

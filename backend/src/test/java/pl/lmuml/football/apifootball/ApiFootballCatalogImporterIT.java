package pl.lmuml.football.apifootball;

import java.math.BigDecimal;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Properties;
import java.util.UUID;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.dao.DataAccessException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.support.JdbcTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.client.RestClient;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import pl.lmuml.football.apifootball.ApiFootballFixtureEventsSample.Event;
import pl.lmuml.football.apifootball.ApiFootballFixtureLineupsSample.Player;
import pl.lmuml.football.apifootball.ApiFootballFixtureLineupsSample.TeamLineup;
import pl.lmuml.football.apifootball.ApiFootballFixturePlayersSample.TeamPlayers;
import pl.lmuml.football.apifootball.ApiFootballFixtureStatisticsSample.Statistics;
import pl.lmuml.football.apifootball.ApiFootballFixtureStatisticsSample.TeamStatistics;
import pl.lmuml.football.apifootball.dto.ApiFootballEnvelope;
import pl.lmuml.football.seasons.ManualSeasonSyncStore;
import tools.jackson.databind.json.JsonMapper;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static pl.lmuml.football.apifootball.ApiFootballSnapshot.Endpoint.*;
import static pl.lmuml.football.matches.MatchEventKind.*;
import static pl.lmuml.football.matches.MatchLineupPosition.GOALKEEPER;
import static pl.lmuml.football.matches.MatchLineupPosition.MIDFIELDER;

@Testcontainers
class ApiFootballCatalogImporterIT {

    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final Instant EARLY = Instant.parse("2026-11-02T10:00:00Z");
    private static final Instant LATE = EARLY.plusSeconds(120);

    @Container
    static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer(
            DockerImageName.parse("postgres:18.7-trixie@sha256:6ffe8a1f493d046f17c6ba72238347d9b9c63bf90d1dd385ecee394942eaf8bc")
                    .asCompatibleSubstituteFor("postgres"))
            .withDatabaseName("lmuml_test").withUsername("test_admin")
            .withPassword("test-only-admin-password").withInitScript("db/test-app-role.sql");

    private JdbcTemplate owner;
    private JdbcTemplate importerSql;
    private ApiFootballCatalogImporter importer;
    private ApiFootballStandingsImporter standings;
    private ApiFootballFixtureStatisticsImporter fixtureStatistics;
    private ApiFootballFixtureEventsImporter fixtureEvents;
    private ApiFootballFixtureLineupsImporter fixtureLineups;
    private ApiFootballFixturePlayersImporter fixturePlayers;
    private ApiFootballFixtureDetailsImporter fixtureDetails;
    private ApiFootballAutomaticDetailClaims automaticDetails;
    private ManualSeasonSyncStore manualSync;
    private ApiFootballProFixtureImporter proFixtures;
    private ApiFootballProRefreshStore proStore;
    private ApiFootballProPreviewSchedule previewSchedule;
    private ApiFootballMatchPreviewImporter previews;
    private ApiFootballCoachImporter coaches;
    private ApiFootballProCoachSchedule coachSchedule;
    private ApiFootballPlayerCareerImporter careers;
    private ApiFootballProPlayerCareerSchedule careerSchedule;

    @Test
    void archiveOnlySelectsMissingDetailsFromTheRequestedStageOfAnEndedSeason() {
        run(2024, 7001, EARLY, "Catalog");
        var jdbc = org.springframework.jdbc.core.simple.JdbcClient.create(importerSql);
        owner.update("""
                UPDATE lmuml.seasons SET ends_on = (now() AT TIME ZONE 'UTC')::date + 1,
                    coverage = '{"fixtures":{"events":true}}'
                """);
        owner.update("""
                UPDATE lmuml.matches SET kickoff_at = now() - interval '1 day',
                    api_round = 'League Stage - 1', provider_status = 'FT'
                """);
        assertThat(ApiFootballArchiveConfiguration.missing(jdbc, 2, 2024, "all")).isEmpty();
        owner.update("UPDATE lmuml.seasons SET ends_on = (now() AT TIME ZONE 'UTC')::date - 1");
        assertThat(ApiFootballArchiveConfiguration.missing(jdbc, 2, 2024, "knockout")).isEmpty();
        assertThat(ApiFootballArchiveConfiguration.missing(jdbc, 2, 2024, "league")).hasSize(1);
        assertThat(ApiFootballArchiveConfiguration.missing(jdbc, 2, 2024, "all")).hasSize(1);
    }

    @BeforeEach
    void preparePrivateDatabase() {
        var migration = new DriverManagerDataSource(POSTGRES.getJdbcUrl(), "lmuml_migrator_test", "test-only-migrator-password");
        Flyway.configure().dataSource(migration).schemas("lmuml").defaultSchema("lmuml").createSchemas(false)
                .cleanDisabled(true).locations("classpath:db/migration")
                .placeholders(Map.of("runtime", "lmuml_app_test", "importer", "lmuml_importer_test")).load().migrate();
        owner = new JdbcTemplate(migration);
        var tables = List.of("match_preview_head_to_head", "api_football_pro_usage", "active_season", "api_football_snapshots",
                "betting_round_matches", "betting_round_groups", "betting_rounds",
                "football_coach_sync_attempts", "coach_trophies",
                "football_player_career_sync_attempts", "football_player_career", "football_player_profiles",
                "football_player_trophies", "football_player_absences", "football_player_statistics_seasons",
                "season_standings", "matches", "seasons", "teams", "competitions", "football_players",
                "football_coaches");
        owner.batchUpdate(tables.stream().map(table -> "DELETE FROM lmuml." + table).toArray(String[]::new));
        var source = new DriverManagerDataSource(POSTGRES.getJdbcUrl(), "lmuml_importer_test", "test-only-importer-password");
        importerSql = new JdbcTemplate(source);
        var transactions = new JdbcTransactionManager(source);
        importer = new ApiFootballCatalogImporter(source, transactions, JSON);
        standings = new ApiFootballStandingsImporter(source, transactions, JSON);
        fixtureStatistics = new ApiFootballFixtureStatisticsImporter(source, transactions);
        fixtureEvents = new ApiFootballFixtureEventsImporter(source, transactions);
        fixtureLineups = new ApiFootballFixtureLineupsImporter(source, transactions);
        fixturePlayers = new ApiFootballFixturePlayersImporter(source, transactions);
        fixtureDetails = new ApiFootballFixtureDetailsImporter(source, transactions);
        automaticDetails = new ApiFootballAutomaticDetailClaims(source);
        manualSync = new ManualSeasonSyncStore(source, transactions);
        proFixtures = new ApiFootballProFixtureImporter(source, transactions, JSON);
        proStore = new ApiFootballProRefreshStore(source);
        previewSchedule = new ApiFootballProPreviewSchedule(source);
        previews = new ApiFootballMatchPreviewImporter(source, transactions, JSON);
        coaches = new ApiFootballCoachImporter(source, JSON);
        coachSchedule = new ApiFootballProCoachSchedule(source);
        careers = new ApiFootballPlayerCareerImporter(source, JSON);
        careerSchedule = new ApiFootballProPlayerCareerSchedule(source);
    }

    @Test
    void importsIndependentPlayerCareerSnapshotsForCatalogMembers() {
        var season = seasonWithCareerPlayer();
        var teams = careerPayload("players/teams", 278,
                """
                {"team":{"id":85,"name":"Paris"},"seasons":[2021,2023,2023]}
                """,
                """
                {"team":{"id":541,"name":"Madrid","logo":"https://unrelated.test/crest"},"seasons":[2025,2024]}
                """,
                """
                {"team":{"id":85,"name":"Paris"},"seasons":[2022]}
                """,
                """
                {"team":{"id":91,"name":"Monaco II"},"seasons":[]}
                """);
        var transfers = careerPayload("transfers", 278, """
                {"player":{"id":278},"transfers":[
                    {"date":"2017-08-31","type":"Loan","teams":{"in":{"id":85,"name":"Paris"},"out":null}},
                    {"date":"2024-07-01","type":"Free","teams":{"in":{"id":541,"name":"Madrid"},
                                                               "out":{"id":85,"name":"Paris"}}},
                    {"date":"2017-08-31","type":"Loan","teams":{"in":{"id":85,"name":"Paris"},"out":null}}
                ]}
                """);

        assertThat(careers.importTeams(UUID.randomUUID(), 278, EARLY, teams)).isZero();
        assertThat(careers.importTeams(season, 278, EARLY, teams)).isEqualTo(1);
        assertThat(careers.importTransfers(season, 278, EARLY, careerPayload("transfers", 278))).isEqualTo(1);
        assertThat(careers.importTransfers(season, 278, LATE, transfers)).isEqualTo(1);
        assertThat(careers.importTeams(season, 278, LATE, careerPayload("players/teams", 278))).isZero();
        assertThat(careers.importTransfers(season, 278, LATE.plusSeconds(5), careerPayload("transfers", 278))).isZero();
        assertThat(careers.importTransfers(season, 278, EARLY, transfers)).isZero();
        assertThatThrownBy(() -> careers.importTransfers(season, 278, LATE, careerPayload("transfers", 278,
                "{\"player\":{\"id\":279},\"transfers\":[]}"))).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> careers.importTeams(season, 278, LATE, careerPayload("players/teams", 279)))
                .isInstanceOf(IllegalArgumentException.class);

        var savedTeams = JSON.readTree(owner.queryForObject("""
                SELECT teams_items::text FROM lmuml.football_player_career WHERE player_provider_id = 278
                """, String.class));
        var savedTransfers = JSON.readTree(owner.queryForObject("""
                SELECT transfers_items::text FROM lmuml.football_player_career WHERE player_provider_id = 278
                """, String.class));
        assertThat(savedTeams).isEqualTo(JSON.readTree("""
                [{"id":541,"name":"Madrid","logoUrl":null,"seasons":[2025,2024]},
                 {"id":85,"name":"Paris","logoUrl":null,"seasons":[2023,2022,2021]},
                 {"id":91,"name":"Monaco II","logoUrl":null,"seasons":[]}]
                """));
        assertThat(savedTransfers).isEqualTo(JSON.readTree("""
                [{"date":"2024-07-01","type":"Free","from":{"id":85,"name":"Paris","logoUrl":null},
                    "to":{"id":541,"name":"Madrid","logoUrl":null}},
                 {"date":"2017-08-31","type":"Loan","from":null,"to":{"id":85,"name":"Paris","logoUrl":null}}]
                """));
    }

    @Test
    void separatelySchedulesFreshCareerSectionsAndLimitsRetries() {
        var season = seasonWithCareerPlayer();
        var profile = ApiFootballProRefreshStore.RequestKind.PLAYER_PROFILES;
        var teams = ApiFootballProRefreshStore.RequestKind.PLAYER_CAREER_TEAMS;
        var transfers = ApiFootballProRefreshStore.RequestKind.PLAYER_TRANSFERS;
        assertThat(careerSchedule.next(UUID.randomUUID(), EARLY)).isEmpty();
        assertThat(careerSchedule.next(season, EARLY))
                .contains(new ApiFootballProPlayerCareerSchedule.Player(278, true, true, true));

        assertThat(careerSchedule.claim(teams, 278, EARLY)).isTrue();
        assertThat(careerSchedule.claim(teams, 278, EARLY.plusSeconds(86_399))).isFalse();
        assertThat(careerSchedule.next(season, EARLY))
                .contains(new ApiFootballProPlayerCareerSchedule.Player(278, true, false, true));
        assertThat(profile.dailyMax()).isEqualTo(60);
        assertThat(teams.dailyMax()).isEqualTo(120);
        assertThat(transfers.dailyMax()).isEqualTo(120);
        var at = EARLY.atOffset(ZoneOffset.UTC);
        owner.update("""
                INSERT INTO lmuml.api_football_pro_usage (utc_day, kind, attempts, last_reserved_at)
                VALUES (?, ?, ?, ?)
                """, at.toLocalDate(), transfers.name(), transfers.dailyMax(), at);
        assertThat(careerSchedule.next(season, EARLY))
                .contains(new ApiFootballProPlayerCareerSchedule.Player(278, true, false, false));
        var profiles = new ApiFootballPlayerProfileImporter(importerSql.getDataSource(), JSON);
        assertThat(profiles.importProfile(season, 278, EARLY,
                careerPayload("players/profiles", 278, """
                        {"player":{"id":278,"firstname":"Kylian"}}
                        """))).isOne();
        assertThat(careerSchedule.next(season, EARLY)).isEmpty();
        assertThat(careers.importTeams(season, 278, EARLY, careerPayload("players/teams", 278))).isEqualTo(1);
        assertThat(careerSchedule.next(season, EARLY.plusSeconds(13 * 86_400L)))
                .contains(new ApiFootballProPlayerCareerSchedule.Player(278, false, false, true));
        assertThat(careerSchedule.next(season, EARLY.plusSeconds(14 * 86_400L)))
                .contains(new ApiFootballProPlayerCareerSchedule.Player(278, false, true, true));
        assertThat(careerSchedule.next(season, EARLY.plusSeconds(90 * 86_400L)))
                .contains(new ApiFootballProPlayerCareerSchedule.Player(278, true, true, true));
    }

    @Test
    void importsOnlyKnownPlayerProfilesAndKeepsExistingFactsWhenRefreshIsPartial() {
        var season = seasonWithCareerPlayer();
        var profiles = new ApiFootballPlayerProfileImporter(importerSql.getDataSource(), JSON);
        var sample = careerPayload("players/profiles", 278, """
                {"player":{"id":278,"firstname":"Kylian","lastname":"Mbappé",
                   "birth":{"date":"1998-12-20","place":"Paris","country":"France"},
                   "height":"178","weight":"75 kg"}}
                """);
        var update = careerPayload("players/profiles", 278, """
                {"player":{"id":278,"birth":{"date":"unknown"},"height":"179cm","weight":null}}
                """);
        assertThat(profiles.importProfile(UUID.randomUUID(), 278, EARLY, sample)).isZero();
        assertThat(profiles.importProfile(season, 278, EARLY, sample)).isOne();
        assertThat(profiles.importProfile(season, 278, LATE, update)).isOne();
        assertThat(profiles.importProfile(season, 278, EARLY, sample)).isZero();
        assertThat(profiles.importProfile(season, 278, LATE.plusSeconds(5),
                careerPayload("players/profiles", 278))).isZero();
        assertThatThrownBy(() -> profiles.importProfile(season, 278, LATE,
                careerPayload("players/profiles", 278, """
                        {"player":{"id":279,"firstname":"Wrong player"}}
                        """))).isInstanceOf(IllegalArgumentException.class);
        var saved = owner.queryForMap("""
                SELECT first_name, last_name, birth_place, birth_country, height_cm, weight_kg
                FROM lmuml.football_player_profiles WHERE player_provider_id = 278
                """);
        assertThat(saved).containsEntry("first_name", "Kylian").containsEntry("last_name", "Mbappé")
                .containsEntry("birth_place", "Paris").containsEntry("birth_country", "France")
                .containsEntry("height_cm", 179).containsEntry("weight_kg", 75);
        assertThat(owner.queryForObject("""
                SELECT birth_date FROM lmuml.football_player_profiles WHERE player_provider_id = 278
                """, LocalDate.class)).isEqualTo(LocalDate.of(1998, 12, 20));
    }

    @Test
    void importsPlayerTrophyBatchesWithoutGuessingMissingPlayersOrUndatedWins() {
        var client = mock(ApiFootballClient.class);
        var season = seasonWithCareerPlayer();
        addCareerRosterPlayer(season);
        var trophies = new ApiFootballPlayerTrophyImporter(importerSql.getDataSource(), JSON);
        var players = List.of(278L, 153L);
        var winner = """
                {"league":"Cup","country":"France","season":"2024","place":"Winner"}
                """;
        var runnerUp = """
                {"league":"Other Cup","season":"2025","place":"2nd Place"}
                """;
        var undated = """
                {"league":"Cup","country":"France","season":null,"place":"Winner"}
                """;
        var snapshot = playerTrophyBatch(trophyGroup(153, runnerUp), trophyGroup(278, winner, undated, winner));

        assertThat(trophies.importTrophies(UUID.randomUUID(), players, EARLY, snapshot, client)).isZero();
        assertThat(trophies.importTrophies(season, players, EARLY, snapshot, client)).isEqualTo(2);
        assertThat(trophies.importTrophies(season, players, LATE, playerTrophyBatch(trophyGroup(153)), client)).isOne();
        assertThat(trophies.importTrophies(season, List.of(278L), LATE, careerPayload("trophies", 278), client)).isZero();
        assertThat(trophies.importTrophies(season, players, EARLY, snapshot, client)).isZero();
        assertThatThrownBy(() -> trophies.importTrophies(season, players, LATE,
                playerTrophyBatch(trophyGroup(153), trophyGroup(153)), client))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> trophies.importTrophies(season, players, LATE,
                playerTrophyBatch(trophyGroup(153), trophyGroup(279, winner)), client))
                .isInstanceOf(IllegalArgumentException.class);
        verify(client, never()).recordImportError(anyString());

        // One unusable player keeps the last good sample and does not hold back the others.
        var later = LATE.plusSeconds(60);
        assertThat(trophies.importTrophies(season, players, later,
                playerTrophyBatch("{\"id\":278,\"trophies\":null}", trophyGroup(153)), client)).isOne();
        assertThat(trophies.importTrophies(season, players, later.plusSeconds(60),
                playerTrophyBatch("{\"id\":278,\"trophies\":[{\"place\":{}}]}", trophyGroup(153)), client)).isOne();
        verify(client, times(2)).recordImportError("player_trophies");
        assertThat(JSON.readTree(owner.queryForObject("""
                SELECT items::text FROM lmuml.football_player_trophies WHERE player_provider_id = 278
                """, String.class))).isEqualTo(JSON.readTree("""
                [{"competition":"Cup","country":"France","season":"2024"}]
                """));
        assertThat(owner.queryForObject("""
                SELECT captured_at FROM lmuml.football_player_trophies WHERE player_provider_id = 278
                """, OffsetDateTime.class).toInstant()).isEqualTo(EARLY);
        assertThat(owner.queryForObject("""
                SELECT items::text FROM lmuml.football_player_trophies WHERE player_provider_id = 153
                """, String.class)).isEqualTo("[]");
    }

    @Test
    void groupsPlayerTrophyRequestsAndRespectsFreshnessAndPartialClaims() {
        var client = mock(ApiFootballClient.class);
        var season = seasonWithCareerPlayer();
        addCareerRosterPlayer(season);
        var schedule = new ApiFootballProPlayerBatchSchedule(importerSql.getDataSource());
        var dataset = ApiFootballProPlayerBatchSchedule.Dataset.TROPHIES;
        var trophies = new ApiFootballPlayerTrophyImporter(importerSql.getDataSource(), JSON);
        var players = List.of(278L, 153L);
        assertThat(schedule.next(dataset, season, EARLY)).contains(players);
        assertThat(schedule.claim(dataset, season, List.of(153L), EARLY)).containsExactly(153L);
        assertThat(schedule.claim(dataset, season, players, EARLY)).containsExactly(278L);
        assertThat(schedule.next(dataset, season, EARLY.plusSeconds(86_399))).isEmpty();
        assertThat(trophies.importTrophies(season, List.of(153L), EARLY,
                careerPayload("trophies", 153), client)).isOne();
        assertThat(schedule.next(dataset, season, EARLY.plusSeconds(86_400))).contains(List.of(278L));
        assertThat(schedule.next(dataset, season, EARLY.plusSeconds(30 * 86_400L))).contains(players);

        var kind = ApiFootballProRefreshStore.RequestKind.PLAYER_TROPHIES;
        var at = EARLY.plusSeconds(86_400).atOffset(ZoneOffset.UTC);
        owner.update("""
                INSERT INTO lmuml.api_football_pro_usage (utc_day, kind, attempts, last_reserved_at)
                VALUES (?, ?, ?, ?)
                """, at.toLocalDate(), kind.name(), kind.dailyMax(), at);
        assertThat(schedule.next(dataset, season, at.toInstant())).isEmpty();
        assertThat(kind.dailyMax()).isEqualTo(12);
    }

    @Test
    void importsSidelinedBatchesByRosterIdWithoutErasingMissingOrOlderHistory() {
        var client = mock(ApiFootballClient.class);
        var season = seasonWithCareerPlayer();
        addCareerRosterPlayer(season);
        var importer = new ApiFootballPlayerAbsenceImporter(importerSql.getDataSource(), JSON);
        var schedule = new ApiFootballProPlayerBatchSchedule(importerSql.getDataSource());
        var dataset = ApiFootballProPlayerBatchSchedule.Dataset.ABSENCES;
        var ids = List.of(278L, 153L);
        var initial = providerPayload("""
                {"get":"sidelined","parameters":{"players":"278-153"},"errors":[],"results":2,
                 "paging":{"current":1,"total":1},"response":[
                    {"id":153,"sidelined":[]},
                    {"id":278,"sidelined":[
                        {"type":"Suspended","start":"2024-10-11","end":"2024-10-14"},
                        {"type":"Ankle Injury","start":"2024-12-01","end":"Unknown"},
                        {"type":"Ankle Injury","start":"2024-12-01","end":null}]}]}
                """);
        var partial = providerPayload("""
                {"get":"sidelined","parameters":{"players":"278-153"},"errors":[],"results":1,
                 "paging":{"current":1,"total":1},"response":[{"id":153,"sidelined":[]}]}
                """);

        assertThat(schedule.next(dataset, season, EARLY)).contains(ids);
        assertThat(schedule.claim(dataset, season, ids, EARLY)).containsExactlyInAnyOrderElementsOf(ids);
        assertThat(schedule.claim(dataset, season, ids, EARLY)).isEmpty();
        assertThat(importer.importAbsences(UUID.randomUUID(), ids, EARLY, initial, client)).isZero();
        assertThat(importer.importAbsences(season, ids, EARLY, initial, client)).isEqualTo(2);
        assertThat(importer.importAbsences(season, ids, LATE, partial, client)).isOne();
        assertThat(importer.importAbsences(season, ids, EARLY, initial, client)).isZero();
        assertThat(schedule.next(dataset, season, EARLY.plusSeconds(2 * 86_400L))).isEmpty();
        assertThat(schedule.next(dataset, season, EARLY.plusSeconds(7 * 86_400L))).contains(List.of(278L));
        assertThat(JSON.readTree(owner.queryForObject("""
                SELECT items::text FROM lmuml.football_player_absences WHERE player_provider_id = 278
                """, String.class))).isEqualTo(JSON.readTree("""
                [
                    {"reason":"Ankle Injury","startDate":"2024-12-01","endDate":null},
                    {"reason":"Suspended","startDate":"2024-10-11","endDate":"2024-10-14"}
                ]
                """));
    }

    @Test
    void savesSidelinedPlayersNextToOneWithAnUnusableEntry() {
        var season = seasonWithCareerPlayer();
        addCareerRosterPlayer(season);
        var importer = new ApiFootballPlayerAbsenceImporter(importerSql.getDataSource(), JSON);
        var client = mock(ApiFootballClient.class);
        String response = """
                {"get":"sidelined","parameters":{"players":"278-153"},"errors":[],"results":2,
                 "paging":{"current":1,"total":1},"response":[
                    {"id":278,"sidelined":[{"type":"Knock","start":"%s","end":null}]},
                    {"id":%d,"sidelined":[{"type":"Knock","start":"2024-12-01","end":null}]}]}
                """;

        assertThat(importer.importAbsences(season, List.of(278L, 153L), EARLY,
                providerPayload(response.formatted("soon", 153)), client)).isOne();
        assertThat(owner.queryForList("SELECT player_provider_id FROM lmuml.football_player_absences", Long.class))
                .containsExactly(153L);
        verify(client).recordImportError("player_absences");
        // A player nobody asked for means that the answer belongs to another request.
        assertThatThrownBy(() -> importer.importAbsences(season, List.of(278L, 153L), LATE,
                providerPayload(response.formatted("2024-12-01", 279)), client))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void storesTheRoundCalendarForItsExactSeasonAndLimitsRefreshToOneAttemptPerUtcDay() {
        run(2024, 7001, EARLY, "Catalog");
        var seasonId = owner.queryForObject("SELECT id FROM lmuml.seasons", UUID.class);
        var season = new ApiFootballProRefreshStore.Season(seasonId, 2, 2024,
                false, false, false, false, false, false);
        var calendar = new ApiFootballFixtureRoundCalendarImporter(importerSql.getDataSource(), JSON);
        var kind = ApiFootballProRefreshStore.RequestKind.ROUND_CALENDAR;
        var initial = calendarPayload("""
                {"round":"Round Of 16 ","dates":["2025-03-11","2025-03-04","2025-03-04"]},
                {"round":"Round of 16","dates":["2025-03-05","2025-03-04"]},
                {"round":"Final","dates":[]}
                """, 3);

        assertThat(proStore.roundCalendarDue(season, EARLY)).isTrue();
        assertThat(proStore.reserve(kind, EARLY)).isTrue();
        assertThat(proStore.roundCalendarDue(season, LATE)).isFalse();
        assertThat(proStore.reserve(kind, LATE)).isFalse();

        var wrongSeason = new ApiFootballProRefreshStore.Season(UUID.randomUUID(), 2, 2024,
                false, false, false, false, false, false);
        assertThat(calendar.importCalendar(wrongSeason, EARLY, initial)).isZero();
        assertThat(calendar.importCalendar(season, EARLY, initial)).isOne();
        assertThat(calendar.importCalendar(season, LATE, calendarPayload("", 0))).isZero();
        assertThat(calendar.importCalendar(season, EARLY.minusSeconds(1), calendarPayload("""
                {"round":"Final","dates":["2025-05-31"]}
                """, 1))).isZero();
        assertThatThrownBy(() -> calendar.importCalendar(season, LATE, calendarPayload("""
                {"round":"Final","dates":["2025-02-29"]}
                """, 1))).isInstanceOf(IllegalArgumentException.class);
        assertThat(JSON.readTree(owner.queryForObject("""
                SELECT rounds::text FROM lmuml.season_fixture_round_calendars WHERE season_id = ?
                """, String.class, seasonId))).isEqualTo(JSON.readTree("""
                [{"tournamentRound":"Round of 16","dates":["2025-03-04","2025-03-05","2025-03-11"]}]
                """));
        assertThat(proStore.roundCalendarDue(season, EARLY.plusSeconds(86_400))).isTrue();
    }

    private static ApiFootballPayload calendarPayload(String rows, int count) {
        return providerPayload("""
                {"get":"fixtures/rounds","parameters":{"league":"2","season":"2024","dates":"true","timezone":"Europe/Warsaw"},
                 "errors":[],"results":%d,"paging":{"current":1,"total":1},"response":[%s]}
                """.formatted(count, rows));
    }

    @Test
    void replacesTheCurrentClubSquadWithoutChangingSharedPlayerIdentity() {
        run(2024, 7001, EARLY, "Catalog");
        var seasonId = owner.queryForObject("SELECT id FROM lmuml.seasons", UUID.class);
        var season = new ApiFootballProRefreshStore.Season(seasonId, 2, 2024,
                false, false, false, false, false, false);
        var source = importerSql.getDataSource();
        var squads = new ApiFootballTeamSquadImporter(source, new JdbcTransactionManager(source), JSON);
        var club = proStore.nextTeamSquad(season, EARLY).orElseThrow();
        assertThat(club.providerId()).isEqualTo(201);
        assertThat(proStore.claimTeamSquad(club.id(), EARLY)).isTrue();
        assertThat(proStore.claimTeamSquad(club.id(), LATE)).isFalse();
        assertThat(proStore.nextTeamSquad(season, LATE).orElseThrow().providerId()).isEqualTo(202);

        owner.update("""
                INSERT INTO lmuml.football_players (api_football_id, name, photo_url)
                VALUES (278, 'Kylian Mbappé', 'https://media.api-sports.io/football/players/278.png')
                """);
        var original = squadPayload(201, """
                {"id":278,"name":"K. Mbappé","age":26,"number":9,"position":"Attacker"},
                {"id":999,"name":"New keeper","age":null,"number":null,"position":"Goalkeeper"}
                """);
        assertThat(squads.importSquad(season, 201, EARLY, original)).isOne();
        assertThat(owner.queryForList("""
                SELECT player.name FROM lmuml.football_team_squad_entries roster
                JOIN lmuml.football_players player ON player.api_football_id = roster.player_provider_id
                ORDER BY roster.player_provider_id
                """, String.class)).containsExactly("Kylian Mbappé", "New keeper");

        assertThat(squads.importSquad(season, 201, LATE, squadPayload(201, ""))).isZero();
        assertThatThrownBy(() -> squads.importSquad(season, 201, LATE, squadPayload(202, "")))
                .isInstanceOf(IllegalArgumentException.class);
        assertThat(squads.importSquad(season, 201, LATE, squadPayload(201, """
                {"id":278,"name":"K. Mbappé","age":27,"number":10,"position":"Attacker"}
                """))).isOne();
        assertThat(squads.importSquad(season, 201, EARLY, original)).isZero();
        assertThat(owner.queryForList("SELECT shirt_number FROM lmuml.football_team_squad_entries", Integer.class))
                .containsExactly(10);
        assertThat(proStore.nextTeamSquad(season, EARLY.plusSeconds(7 * 86_400L))
                .orElseThrow().providerId()).isEqualTo(202);
    }

    private static ApiFootballPayload squadPayload(long teamId, String players) {
        return providerPayload("""
                {"get":"players/squads","parameters":{"team":"%d"},"errors":[],"results":1,
                 "paging":{"current":1,"total":1},"response":[{"team":{"id":%d},"players":[%s]}]}
                """.formatted(teamId, teamId, players));
    }

    @Test
    void importsIndependentHalfStatisticsAndStopsFetchingACompleteComparison() {
        run(2024, 7001, EARLY, "Catalog");
        var seasonId = owner.queryForObject("SELECT id FROM lmuml.seasons", UUID.class);
        var matchId = owner.queryForObject("SELECT id FROM lmuml.matches WHERE api_football_id = 7001", UUID.class);
        var season = new ApiFootballProRefreshStore.Season(seasonId, 2, 2024,
                false, false, false, false, false, false);
        owner.update("""
                UPDATE lmuml.seasons SET coverage = '{"fixtures":{"statistics_fixtures":true}}' WHERE id = ?
                """, seasonId);
        owner.update("UPDATE lmuml.matches SET kickoff_at = ?, provider_status = 'FT' WHERE id = ?",
                EARLY.minusSeconds(3 * 3600).atOffset(ZoneOffset.UTC), matchId);

        assertThat(proStore.nextFixtureHalfStatistics(season, EARLY)).isEmpty();
        fixtureStatistics.importSample(statistics(7001, EARLY, 202, 20, 12));
        assertThat(proStore.nextFixtureHalfStatistics(season, EARLY))
                .contains(new ApiFootballProRefreshStore.FixtureReference(matchId, 7001));
        assertThat(proStore.claimFixtureHalfStatistics(seasonId, matchId, EARLY)).isTrue();
        assertThat(proStore.claimFixtureHalfStatistics(seasonId, matchId, LATE)).isFalse();
        assertThat(proStore.nextFixtureHalfStatistics(season, LATE)).isEmpty();

        var firstOnly = halftimePayload("""
                    {"team":{"id":201},"statistics_1h":[{"type":"Total Shots","value":4}]},
                    {"team":{"id":202},"statistics_1h":[{"type":"Total Shots","value":2}]}
                """);
        assertThat(fixtureStatistics.importHalves(7001, EARLY, firstOnly, JSON)).isOne();
        assertThat(proStore.nextFixtureHalfStatistics(season, EARLY.plusSeconds(7200))).isPresent();

        var both = halftimePayload("""
                    {"team":{"id":202},"statistics_1h":[{"type":"Total Shots","value":2}],
                     "statistics_2h":[{"type":"Total Shots","value":3}]},
                    {"team":{"id":201},"statistics_1h":[{"type":"Total Shots","value":5}],
                     "statistics_2h":[{"type":"Total Shots","value":7}]}
                """);
        assertThat(fixtureStatistics.importHalves(7001, LATE, both, JSON)).isEqualTo(2);
        assertThat(fixtureStatistics.importHalves(7001, EARLY, firstOnly, JSON)).isZero();
        assertThat(proStore.nextFixtureHalfStatistics(season, EARLY.plusSeconds(7200))).isEmpty();
        assertThat(owner.queryForList("""
                SELECT shots_total FROM lmuml.match_half_statistics WHERE match_id = ? AND side = 'HOME'
                ORDER BY period
                """, Integer.class, matchId)).containsExactly(5, 7);
        assertThat(owner.queryForObject("""
                SELECT shots_total FROM lmuml.match_statistics WHERE match_id = ? AND side = 'HOME'
                """, Integer.class, matchId)).isEqualTo(20);
    }

    @Test
    void retriesAnIncompleteHalfStatisticsFixtureAtMostThreeTimes() {
        run(2024, 7001, EARLY, "Catalog");
        var season = owner.queryForObject("SELECT id FROM lmuml.seasons", UUID.class);
        var match = owner.queryForObject("SELECT id FROM lmuml.matches WHERE api_football_id = 7001", UUID.class);
        owner.update("UPDATE lmuml.matches SET provider_status = 'FT' WHERE id = ?", match);
        assertThat(proStore.claimFixtureHalfStatistics(season, match, EARLY)).isTrue();
        assertThat(proStore.claimFixtureHalfStatistics(season, match, EARLY.plusSeconds(7199))).isFalse();
        assertThat(proStore.claimFixtureHalfStatistics(season, match, EARLY.plusSeconds(7200))).isTrue();
        assertThat(proStore.claimFixtureHalfStatistics(season, match, EARLY.plusSeconds(14400))).isTrue();
        assertThat(proStore.claimFixtureHalfStatistics(season, match, EARLY.plusSeconds(21600))).isFalse();
    }

    private static ApiFootballPayload halftimePayload(String rows) {
        return providerPayload("""
                {"get":"fixtures/statistics","parameters":{"fixture":"7001","half":"true"},"errors":[],
                 "results":2,"paging":{"current":1,"total":1},"response":[%s]}
                """.formatted(rows));
    }

    @Test
    void discoversRecentPlayerSeasonsAndAvoidsRepeatingCompleteHistory() {
        var seasonId = seasonWithCareerPlayer();
        var season = new ApiFootballProRefreshStore.Season(seasonId, 2, 2024,
                false, false, false, false, false, true);
        var source = importerSql.getDataSource();
        var importer = new ApiFootballPlayerPerformanceImporter(source, JSON);
        var schedule = new ApiFootballPlayerPerformanceSchedule(source);
        var catalogue = careerPayload("players/seasons", 278, "2023", "2024", "2022", "2023", "2021", "2020", "2025");

        assertThat(schedule.nextSeasons(season, EARLY)).contains(278L);
        assertThat(schedule.nextPerformance(season, EARLY)).isEmpty();
        assertThat(importer.importAvailableSeasons(season.id(), 278, EARLY, catalogue)).isOne();
        assertThat(schedule.nextSeasons(season, LATE)).isEmpty();
        var first = schedule.nextPerformance(season, EARLY).orElseThrow();
        assertThat(first.playerId()).isEqualTo(278);
        assertThat(first.year()).isEqualTo(2023);
        assertThat(schedule.claimPerformance(first, EARLY)).isTrue();
        assertThat(schedule.claimPerformance(first, LATE)).isFalse();
        assertThat(schedule.nextPerformance(season, LATE).orElseThrow().year()).isEqualTo(2022);

        var full = historyPayload(2023, """
                {"player":{"id":278},"statistics":[
                    {"team":{"id":85,"name":"Paris"},"league":{"id":2,"season":2023},
                     "games":{"appearences":12,"minutes":1080},"goals":{"total":8,"assists":null}},
                    {"team":{"id":541,"name":"Madrid"},"league":{"id":2,"season":2023},
                     "games":{"appearences":2,"minutes":135},"goals":{"total":0,"assists":1}}
                ]}
                """);
        assertThat(importer.importPerformance(seasonId, 278, 2, 2023, LATE, full)).isOne();
        assertThat(importer.importPerformance(seasonId, 278, 2, 2023, LATE.plusSeconds(1),
                historyPayload(2023, null))).isZero();
        assertThat(importer.importPerformance(seasonId, 278, 2, 2023, EARLY, full)).isZero();
        assertThat(importer.importPerformance(seasonId, 278, 2, 2022, LATE, historyPayload(2022, null))).isOne();
        assertThat(importer.importPerformance(seasonId, 278, 2, 2021, LATE, historyPayload(2021, null))).isOne();
        assertThat(schedule.nextPerformance(season, LATE.plusSeconds(86_400))).isEmpty();
        var stats = JSON.readTree(owner.queryForObject("""
                SELECT items::text FROM lmuml.football_player_season_statistics
                WHERE player_provider_id = 278 AND season_year = 2023
                """, String.class));
        assertThat(stats.size()).isEqualTo(2);
        assertThat(stats.get(0).path("assists").isNull()).isTrue();
        assertThat(stats.get(1).path("goals").asInt()).isZero();
    }

    private static ApiFootballPayload historyPayload(int year, String row) {
        return providerPayload("""
                {"get":"players","parameters":{"id":"278","league":"2","season":"%d"},"errors":[],
                 "results":%d,"paging":{"current":1,"total":1},"response":[%s]}
                """.formatted(year, row == null ? 0 : 1, row == null ? "" : row));
    }

    private void addCareerRosterPlayer(UUID seasonId) {
        owner.update("""
                INSERT INTO lmuml.football_players (api_football_id, name, photo_url)
                VALUES (153, 'Player 153', 'https://media.api-sports.io/football/players/153.png')
                """);
        owner.update("""
                INSERT INTO lmuml.season_team_player_entries (season_id, team_id, player_provider_id, minutes)
                SELECT season_id, team_id, 153, 500 FROM lmuml.season_team_players WHERE season_id = ?
                """, seasonId);
    }

    private static String trophyGroup(long playerId, String... trophies) {
        return "{\"id\":%d,\"trophies\":[%s]}".formatted(playerId, String.join(",", trophies));
    }

    private static ApiFootballPayload playerTrophyBatch(String... rows) {
        return providerPayload("""
                {"get":"trophies","parameters":{"players":"278-153"},"errors":[],"results":%d,
                 "paging":{"current":1,"total":1},"response":[%s]}
                """.formatted(rows.length, String.join(",", rows)));
    }

    private UUID seasonWithCareerPlayer() {
        run(2024, 7001, EARLY, "Catalog");
        var season = owner.queryForObject("SELECT id FROM lmuml.seasons", UUID.class);
        owner.update("""
                INSERT INTO lmuml.football_players (api_football_id, name, photo_url)
                VALUES (278, 'Player 278', 'https://media.api-sports.io/football/players/278.png')
                """);
        owner.update("""
                INSERT INTO lmuml.season_team_players (season_id, team_id, captured_at)
                SELECT ?, t.id, ? FROM lmuml.teams t
                WHERE t.api_football_id IN (201, 202)
                """, season, EARLY.atOffset(ZoneOffset.UTC));
        owner.update("""
                INSERT INTO lmuml.season_team_player_entries (season_id, team_id, player_provider_id, minutes)
                SELECT season_id, team_id, 278, 1200 FROM lmuml.season_team_players WHERE season_id = ?
                """, season);
        return season;
    }

    private static ApiFootballPayload careerPayload(String endpoint, long player, String... rows) {
        return providerPayload("""
                {"get":"%s","parameters":{"player":"%d"},"errors":[],"results":%d,
                 "paging":{"current":1,"total":1},"response":[%s]}
                """.formatted(endpoint, player, rows.length, String.join(",", rows)));
    }

    @Test
    void importsSeasonConfirmedCoachesWithoutLosingPriorManagers() {
        run(2024, 7001, EARLY, "Catalog");
        owner.update("UPDATE lmuml.seasons SET starts_on = '2024-07-01', ends_on = '2025-05-31'");
        var season = owner.queryForObject("SELECT id FROM lmuml.seasons", UUID.class);
        var former = coach(1, "Former", "2021-06-01", "\"2024-12-01\"");
        var replacement = coach(2, "Replacement", "2024-12-02", "\"2025-05-01\"");
        var current = coach(3, "Present", "2026-07-01", "null");

        assertThat(coaches.importCoaches(season, 2, 2024, 201, EARLY, coachPayload(former, current))).isEqualTo(1);
        assertThat(coaches.importCoaches(season, 2, 2024, 201, LATE, coachPayload(replacement))).isEqualTo(1);
        assertThat(coaches.importCoaches(season, 2, 2024, 201, LATE, coachPayload())).isZero();
        assertThat(coaches.importCoaches(season, 2, 2025, 201, LATE, coachPayload(current))).isZero();
        assertThatThrownBy(() -> coaches.importCoaches(season, 2, 2024, 202, LATE, coachPayload(replacement)))
                .isInstanceOf(IllegalArgumentException.class);
        assertThat(owner.queryForList("SELECT name FROM lmuml.football_coaches ORDER BY api_football_id",
                String.class)).containsExactly("Former", "Replacement");
        assertThat(owner.queryForObject("""
                SELECT ended_on FROM lmuml.season_team_coaches WHERE coach_provider_id = 1
                """, LocalDate.class)).isEqualTo(LocalDate.parse("2024-12-01"));
        assertThat(owner.queryForObject("""
                SELECT photo_url FROM lmuml.football_coaches WHERE api_football_id = 1
                """, String.class)).isNull();
    }

    @Test
    void sharesCoachProfilesAcrossClubsAndKeepsNewerIdentityAndKnownFields() {
        run(2024, 7001, EARLY, "Catalog");
        owner.update("UPDATE lmuml.seasons SET starts_on = '2024-07-01', ends_on = '2025-05-31'");
        var season = owner.queryForObject("SELECT id FROM lmuml.seasons", UUID.class);
        var photo = "https://media.api-sports.io/football/coachs/7.png";

        assertThat(coaches.importCoaches(season, 2, 2024, 201, LATE, coachPayload("""
                {"id":7,"name":"Full Name","photo":"%s","nationality":"Poland",
                 "career":[{"team":{"id":201},"start":"2024-07-01","end":"2024-12-01"}]}
                """.formatted(photo)))).isOne();
        assertThat(coaches.importCoaches(season, 2, 2024, 202, EARLY, coachPayload(202, """
                {"id":7,"name":"Outdated Name","nationality":"Spain",
                 "career":[{"team":{"id":202},"start":"2024-12-02","end":"2025-05-01"}]}
                """))).isOne();
        assertThat(owner.queryForObject("SELECT name FROM lmuml.football_coaches WHERE api_football_id = 7",
                String.class)).isEqualTo("Full Name");

        var latest = LATE.plusSeconds(60);
        assertThat(coaches.importCoaches(season, 2, 2024, 202, latest, coachPayload(202, """
                {"id":7,"name":"Corrected Name","career":[{"team":{"id":202},"start":"2024-12-02","end":null}]}
                """))).isOne();
        assertThat(owner.queryForMap("""
                SELECT name, photo_url, nationality
                FROM lmuml.football_coaches WHERE api_football_id = 7
                """)).containsEntry("name", "Corrected Name").containsEntry("photo_url", photo)
                .containsEntry("nationality", "Poland");
        assertThat(owner.queryForObject("""
                SELECT profile_captured_at FROM lmuml.football_coaches WHERE api_football_id = 7
                """, OffsetDateTime.class).toInstant()).isEqualTo(latest);
        assertThat(owner.queryForList("""
                SELECT tenure.ended_on FROM lmuml.season_team_coaches tenure
                JOIN lmuml.teams t ON t.id = tenure.team_id
                WHERE tenure.coach_provider_id = 7 ORDER BY t.api_football_id
                """, LocalDate.class)).containsExactly(LocalDate.parse("2024-12-01"), LocalDate.parse("2025-05-01"));
    }

    @Test
    void storesWinnerTitlesAndPreservesPreviousDataOnIncompleteOrEmptyRefresh() {
        run(2024, 7001, EARLY, "Catalog");
        var season = owner.queryForObject("SELECT id FROM lmuml.seasons", UUID.class);
        var at = EARLY.atOffset(ZoneOffset.UTC);
        owner.update("""
                INSERT INTO lmuml.football_coaches (api_football_id, name) VALUES (7, 'Coach'), (8, 'Coach'), (9, 'Match coach')
                """);
        owner.update("""
                INSERT INTO lmuml.season_team_coaches (season_id, team_id, coach_provider_id, captured_at)
                SELECT ?, t.id, c.id, ? FROM lmuml.teams t CROSS JOIN (VALUES (7), (8)) c(id)
                WHERE t.api_football_id = 201
                """, season, at);
        var newTitle = "{\"league\":\"Super Cup\",\"country\":null,\"season\":\"2024/2025\",\"place\":\"Winner\"}";
        var olderTitle = "{\"league\":\"League\",\"country\":\"Spain\",\"season\":\"2023/2024\",\"place\":\"Winner\"}";
        var runnerUp = "{\"league\":\"Cup\",\"country\":\"Spain\",\"season\":\"2024\",\"place\":\"2nd Place\"}";

        assertThat(coaches.importTrophies(7, EARLY, trophyPayload(7, olderTitle, newTitle, runnerUp, newTitle)))
                .isEqualTo(1);
        assertThat(coaches.importTrophies(7, LATE, trophyPayload(7))).isZero();
        assertThat(coaches.importTrophies(8, LATE, trophyPayload(8, runnerUp))).isEqualTo(1);
        assertThat(coaches.importTrophies(9, LATE, trophyPayload(9, newTitle))).isZero();
        assertThatThrownBy(() -> coaches.importTrophies(7, LATE, trophyPayload(8, runnerUp)))
                .isInstanceOf(IllegalArgumentException.class);
        var saved = JSON.readTree(owner.queryForObject("""
                SELECT items::text FROM lmuml.coach_trophies WHERE coach_provider_id = 7
                """, String.class));
        assertThat(saved.size()).isEqualTo(2);
        assertThat(saved.get(0).path("competition").asString()).isEqualTo("Super Cup");
        assertThat(saved.get(1).path("competition").asString()).isEqualTo("League");
        assertThat(owner.queryForObject("""
                SELECT items::text FROM lmuml.coach_trophies WHERE coach_provider_id = 8
                """, String.class)).isEqualTo("[]");
    }

    @Test
    void schedulesCoachRequestsWithSeparateFreshnessAndSharedRetryClaims() {
        run(2026, 7001, EARLY, "Catalog");
        var season = owner.queryForObject("SELECT id FROM lmuml.seasons", UUID.class);
        owner.update("UPDATE lmuml.matches SET kickoff_at = ?, provider_status = 'NS'",
                EARLY.plusSeconds(5 * 3600).atOffset(ZoneOffset.UTC));
        var profiles = ApiFootballProRefreshStore.RequestKind.COACH_PROFILES;
        var trophies = ApiFootballProRefreshStore.RequestKind.COACH_TROPHIES;
        assertThat(coachSchedule.nextClub(season, EARLY)).contains(201L);
        assertThat(coachSchedule.claim(profiles, 201, EARLY)).isTrue();
        assertThat(coachSchedule.claim(profiles, 201, EARLY.plusSeconds(86_399))).isFalse();
        assertThat(coachSchedule.nextClub(season, EARLY)).contains(202L);
        assertThat(coachSchedule.nextCoach(season, EARLY)).isEmpty();
        assertThat(coaches.importCoaches(season, 2, 2026, 201, EARLY,
                coachPayload(coach(7, "Coach", "2026-07-01", "null")))).isEqualTo(1);
        assertThat(coachSchedule.nextCoach(season, EARLY)).contains(7L);
        assertThat(coachSchedule.claim(trophies, 7, EARLY)).isTrue();
        assertThat(coachSchedule.nextCoach(season, LATE)).isEmpty();
        assertThat(coaches.importTrophies(7, EARLY, trophyPayload(7))).isEqualTo(1);
        assertThat(coachSchedule.nextCoach(season, EARLY.plusSeconds(29 * 86_400L))).isEmpty();
        assertThat(coachSchedule.nextCoach(season, EARLY.plusSeconds(30 * 86_400L))).contains(7L);
        assertThat(profiles.dailyMax()).isEqualTo(36);
        assertThat(trophies.dailyMax()).isEqualTo(36);
    }

    private static String coach(long id, String name, String start, String end) {
        return """
                {"id":%d,"name":"%s","nationality":"Poland","photo":"https://unrelated.test/photo",
                 "team":{"id":970},"career":[{"team":{"id":201},"start":"%s","end":%s}]}
                """.formatted(id, name, start, end);
    }

    private static ApiFootballPayload coachPayload(String... rows) {
        return coachPayload(201, rows);
    }

    private static ApiFootballPayload coachPayload(long providerTeam, String... rows) {
        return providerPayload("""
                {"get":"coachs","parameters":{"team":"%d"},"errors":[],"results":%d,
                 "paging":{"current":1,"total":1},"response":[%s]}
                """.formatted(providerTeam, rows.length, String.join(",", rows)));
    }

    private static ApiFootballPayload trophyPayload(long coach, String... rows) {
        return providerPayload("""
                {"get":"trophies","parameters":{"coach":"%d"},"errors":[],"results":%d,
                 "paging":{"current":1,"total":1},"response":[%s]}
                """.formatted(coach, rows.length, String.join(",", rows)));
    }

    @Test
    void importsProviderPreviewsAndRetainsGoodRowsWhenOlderOrWrongScopeDataArrives() {
        run(2024, 7001, EARLY, "Preview");
        var seasonId = owner.queryForObject("SELECT id FROM lmuml.seasons", UUID.class);
        var matches = providerPayload("""
                {"get":"fixtures/headtohead","parameters":{"h2h":"201-202","last":"10","status":"FT-AET-PEN"},
                 "errors":[],"results":1,"paging":{"current":1,"total":1},"response":[{
                 "fixture":{"id":999,"date":"2024-10-25T02:30:00+02:00","status":{"short":"AET"}},
                 "league":{"name":"Historic Cup"},"teams":{"home":{"id":202,"name":"South"},"away":{"id":201,"name":"North"}},
                 "score":{"fulltime":{"home":1,"away":1}},"goals":{"home":2,"away":1}}]}
                """);
        var form = providerPayload("""
                {"get":"teams/statistics","parameters":{"league":"2","season":"2024","team":"201"},
                 "errors":[],"results":6,"paging":{"current":1,"total":1},
                 "response":{"league":{"id":2,"season":2024},"team":{"id":201},"form":"DDWLWW",
                   "fixtures":{"played":{"total":3},"wins":{"total":2},"draws":{"total":0},"loses":{"total":1}},
                   "goals":{"for":{"total":{"total":4}},"against":{"total":{"total":1}}},
                   "clean_sheet":{"total":2}}}
                """);
        var report = """
                {"get":"injuries","parameters":{"fixture":"7001"},"errors":[],"results":1,
                 "paging":{"current":1,"total":1},"response":[
                 {"fixture":{"id":7001},"team":{"id":202},"player":{"id":17,"name":"A. Nowak",
                  "type":"Questionable","reason":"Knock"}}]}
                """;
        previews.importHeadToHead(202L, 201L, LATE, matches);
        previews.importHeadToHead(201L, 202L, LATE.plusSeconds(60), providerPayload("""
                {"get":"fixtures/headtohead","parameters":{"h2h":"201-202","last":"10","status":"FT-AET-PEN"},
                 "errors":[],"results":0,"paging":{"current":1,"total":1},"response":[]}
                """));
        previews.importTeamStatistics(seasonId, 2L, 2024, 201L, LATE, form);
        previews.importInjuries(List.of(7001L), LATE, providerPayload(report));
        previews.importInjuries(List.of(7001L), EARLY, providerPayload("""
                {"get":"injuries","parameters":{"fixture":7001},"errors":[],"results":0,
                 "paging":{"current":1,"total":1},"response":[]}
                """));
        assertThatThrownBy(() -> previews.importInjuries(List.of(7001L), LATE.plusSeconds(60),
                providerPayload(report.replace("\"id\":202", "\"id\":203"))))
                .isInstanceOf(IllegalArgumentException.class);

        assertThat(owner.queryForObject("SELECT items->0->>'homeGoals' FROM lmuml.match_preview_head_to_head", String.class))
                .isEqualTo("1");
        assertThat(owner.queryForObject("SELECT recent_form FROM lmuml.match_preview_team_form", String.class))
                .isEqualTo("DWLWW");
        assertThat(owner.queryForObject("SELECT goals_for FROM lmuml.match_preview_team_form", Integer.class))
                .isEqualTo(4);
        assertThat(owner.queryForObject("SELECT items->0->>'side' FROM lmuml.match_preview_absences", String.class))
                .isEqualTo("AWAY");
        assertThat(owner.queryForObject("SELECT items->0->>'status' FROM lmuml.match_preview_absences", String.class))
                .isEqualTo("QUESTIONABLE");
        assertThat(owner.queryForObject("""
                SELECT player.photo_url
                FROM lmuml.match_preview_absences absences
                JOIN lmuml.football_players player ON player.api_football_id = (absences.items->0->>'playerId')::bigint
                """, String.class)).isEqualTo("https://media.api-sports.io/football/players/17.png");
    }

    private static ApiFootballPayload providerPayload(String source) {
        var body = JSON.readTree(source);
        var paging = body.get("paging");
        return new ApiFootballPayload(JSON.writeValueAsBytes(body),
                new ApiFootballEnvelope<>(body.get("get").asString(), body.get("parameters"), body.get("errors"),
                        body.get("results").asInt(),
                        new ApiFootballEnvelope.Paging(paging.get("current").asInt(), paging.get("total").asInt()),
                        body.get("response")), null);
    }

    @Test
    void retainsValidRecentTeamMatchesAndStoresScoresInClubPerspective() {
        run(2024, 7001, EARLY, "Preview");
        var seasonId = owner.queryForObject("SELECT id FROM lmuml.seasons", UUID.class);
        var payload = """
                {"get":"fixtures","parameters":{"team":"201","last":"5","status":"FT-AET-PEN"},
                 "errors":[],"results":2,"paging":{"current":1,"total":1},"response":[{
                 "fixture":{"id":900,"date":"2024-10-25T02:30:00+02:00","status":{"short":"PEN"}},
                 "league":{"name":"Historic Cup"},
                 "teams":{"home":{"id":203,"name":"South","logo":"https://media.api-sports.io/football/teams/203.png"},
                          "away":{"id":201,"name":"North"}},
                 "goals":{"home":2,"away":1},
                 "score":{"fulltime":{"home":1,"away":1},"extratime":{"home":1,"away":0},"penalty":{"home":4,"away":5}}
                },{
                 "fixture":{"id":899,"date":"2024-10-20T19:00:00Z","status":{"short":"FT"}},
                 "league":{"name":"Domestic League"},
                 "teams":{"home":{"id":201,"name":"North"},"away":{"id":202,"name":"West","logo":"https://example.test/202.png"}},
                 "goals":{"home":1,"away":1}}]}
                """;
        previews.importRecentTeamMatches(seasonId, 201L, LATE, providerPayload(payload));
        previews.importRecentTeamMatches(seasonId, 201L, EARLY, providerPayload(payload.replace("Domestic League", "Older")));
        previews.importRecentTeamMatches(seasonId, 201L, LATE.plusSeconds(60), providerPayload("""
                {"get":"fixtures","parameters":{"team":"201","last":"5","status":"FT-AET-PEN"},
                 "errors":[],"results":0,"paging":{"current":1,"total":1},"response":[]}
                """));
        assertThatThrownBy(() -> previews.importRecentTeamMatches(seasonId, 201L, LATE.plusSeconds(60),
                providerPayload(payload.replace("\"id\":201", "\"id\":205"))))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> previews.importRecentTeamMatches(seasonId, 201L, LATE.plusSeconds(60),
                providerPayload(payload.replace("2024-10-25", "2027-10-25"))))
                .isInstanceOf(IllegalArgumentException.class);

        var stored = JSON.readTree(owner.queryForObject(
                "SELECT items::text FROM lmuml.match_preview_team_recent_matches", String.class));
        assertThat(stored.get(0).get("competition").asString()).isEqualTo("Domestic League");
        assertThat(stored.get(0).get("result").asString()).isEqualTo("D");
        assertThat(stored.get(0).get("opponentLogoUrl").isNull()).isTrue();
        var shootout = stored.get(1);
        assertThat(shootout.get("kickoffAt").asString()).isEqualTo("2024-10-25T00:30:00Z");
        assertThat(shootout.get("opponentName").asString()).isEqualTo("South");
        assertThat(shootout.get("goalsFor").asInt()).isEqualTo(1);
        assertThat(shootout.get("goalsAgainst").asInt()).isEqualTo(2);
        assertThat(shootout.get("result").asString()).isEqualTo("W");
        assertThat(shootout.get("penaltyGoalsFor").asInt()).isEqualTo(5);
        assertThat(shootout.get("penaltyGoalsAgainst").asInt()).isEqualTo(4);
    }

    @Test
    void checksForNewStagesOnceADayAfterTheProviderEndDate() {
        run(2024, 7001, EARLY, "Catalog");
        owner.update("INSERT INTO lmuml.active_season (singleton, season_id) SELECT true, id FROM lmuml.seasons");
        owner.update("UPDATE lmuml.matches SET kickoff_at = ?", EARLY.minusSeconds(20 * 86400).atOffset(ZoneOffset.UTC));
        owner.update("UPDATE lmuml.seasons SET ends_on = ?", EARLY.atOffset(ZoneOffset.UTC).toLocalDate().minusDays(20));

        assertThat(proStore.activeSeason(LATE)).isEmpty();
        assertThat(proStore.activeSeason(LATE.plusSeconds(86400))).isPresent();
    }

    @Test
    void keepsTheSeasonActiveWhileMatchesRemainAfterTheProviderEndDate() {
        run(2024, 7001, EARLY, "Catalog");
        owner.update("INSERT INTO lmuml.active_season (singleton, season_id) SELECT true, id FROM lmuml.seasons");
        owner.update("UPDATE lmuml.seasons SET ends_on = ?", EARLY.atOffset(ZoneOffset.UTC).toLocalDate().minusDays(20));

        for (int hours : List.of(-47, 0, 20 * 24)) {
            owner.update("UPDATE lmuml.matches SET kickoff_at = ?", LATE.plusSeconds(hours * 3600L).atOffset(ZoneOffset.UTC));
            assertThat(proStore.activeSeason(LATE)).as("kickoff in %d h", hours).isPresent();
        }
        owner.update("UPDATE lmuml.matches SET kickoff_at = ?", LATE.minusSeconds(49 * 3600).atOffset(ZoneOffset.UTC));
        assertThat(proStore.activeSeason(LATE)).isEmpty();
    }

    @Test
    void proFixtureUpdatesResultsAndVersionWithoutReplacingFullCatalogSnapshot() {
        run(2024, 7001, EARLY, "Catalog");
        owner.update("INSERT INTO lmuml.active_season (singleton, season_id) SELECT true, id FROM lmuml.seasons");
        var season = proStore.activeSeason(LATE).orElseThrow();
        assertThat(proStore.dailyCatalogDue(season, LATE)).isFalse();
        assertThat(proStore.dailyCatalogDue(season, LATE.plusSeconds(86400))).isTrue();
        owner.update("UPDATE lmuml.matches SET kickoff_at = ?, api_round = 'League Stage - 3'", EARLY.atOffset(ZoneOffset.UTC));
        assertThat(proStore.fixturesToRefresh(season.id(), LATE)).isEmpty();
        assertThat(proStore.matchdaySettled(season.id(), EARLY.plusSeconds(10801), true)).isTrue();
        assertThat(proStore.matchdaySettled(season.id(), EARLY.plusSeconds(13 * 3600), true)).isTrue();
        assertThat(proStore.matchdaySettled(season.id(), EARLY.plusSeconds(73 * 3600), true)).isFalse();
        assertThat(proStore.refreshedAfterMatchday(season, ApiFootballSnapshot.Endpoint.STANDINGS, LATE)).isFalse();
        var payload = proResult(7001);
        var client = new ApiFootballClient(RestClient.create(), JSON);

        assertThat(proFixtures.refresh(season, List.of(7001L), LATE, payload, client)).isOne();
        assertThat(owner.queryForObject("SELECT home_goals FROM lmuml.matches", Integer.class)).isEqualTo(3);
        assertThat(catalogCapturedAt()).isEqualTo(EARLY);
        assertThat(owner.queryForObject("SELECT captured_at FROM lmuml.fixture_snapshot_times", OffsetDateTime.class)
                .toInstant()).isEqualTo(LATE);
        assertThat(proFixtures.refresh(season, List.of(7001L), EARLY, payload, client)).isZero();
        run(2024, 7001, EARLY.plusSeconds(60), "Older schedule");
        assertThat(owner.queryForObject("SELECT home_goals FROM lmuml.matches", Integer.class)).isEqualTo(3);
    }

    @Test
    void advancesRevisionForAnOlderBatchOfDifferentMatchesWithoutRegressingCaptureTime() {
        run(2024, 7001, EARLY, "Catalog");
        run(2024, 7002, EARLY.plusSeconds(1), "Catalog");
        owner.update("INSERT INTO lmuml.active_season (singleton, season_id) SELECT true, id FROM lmuml.seasons");
        var season = proStore.activeSeason(LATE).orElseThrow();
        var client = new ApiFootballClient(RestClient.create(), JSON);
        var earlier = LATE.minusSeconds(30);
        var baseline = fixturesRevision();

        assertThat(proFixtures.refresh(season, List.of(7001L), LATE, proResult(7001), client)).isOne();
        assertThat(fixturesRevision()).isEqualTo(baseline + 1);
        assertThat(proFixtures.refresh(season, List.of(7002L), earlier, proResult(7002), client)).isOne();
        assertThat(owner.queryForObject("SELECT count(*) FROM lmuml.matches WHERE home_goals = 3", Integer.class))
                .isEqualTo(2);
        assertThat(owner.queryForObject("SELECT captured_at FROM lmuml.fixture_snapshot_times", OffsetDateTime.class)
                .toInstant()).isEqualTo(LATE);
        assertThat(fixturesRevision()).isEqualTo(baseline + 2);

        assertThat(proFixtures.refresh(season, List.of(7002L), earlier, proResult(7002), client)).isZero();
        assertThat(proFixtures.refresh(season, List.of(7001L), earlier, proResult(7001), client)).isZero();
        assertThat(fixturesRevision()).isEqualTo(baseline + 2);
        run(2024, 7002, EARLY.plusSeconds(60), "Older schedule");
        assertThat(fixturesRevision()).isEqualTo(baseline + 3);
    }

    private long fixturesRevision() {
        return owner.queryForObject("SELECT fixtures_revision FROM lmuml.fixture_snapshot_times", Long.class);
    }

    @Test
    void remembersOnlyChangesToSettledRegulationScoresForTheSameTeams() {
        run(2024, 7001, EARLY, "Catalog");
        assertThat(owner.queryForObject("SELECT score_corrected_at IS NULL FROM lmuml.matches", Boolean.class)).isTrue();
        owner.update("UPDATE lmuml.matches SET fulltime_home = 2, fulltime_away = 1");
        owner.update("UPDATE lmuml.matches SET fulltime_home = 2, extratime_home = 1");
        assertThat(owner.queryForMap("SELECT previous_fulltime_home, previous_fulltime_away FROM lmuml.matches"))
                .containsEntry("previous_fulltime_home", 1).containsEntry("previous_fulltime_away", 0);
        owner.update("UPDATE lmuml.matches SET fulltime_away = 2");
        assertThat(owner.queryForMap("SELECT previous_fulltime_home, previous_fulltime_away FROM lmuml.matches"))
                .containsEntry("previous_fulltime_home", 2).containsEntry("previous_fulltime_away", 1);
        owner.update("UPDATE lmuml.matches SET provider_status = 'AWD'");
        assertThat(owner.queryForObject("SELECT score_corrected_at IS NULL FROM lmuml.matches", Boolean.class)).isTrue();
    }

    private ApiFootballPayload proResult(int fixture) {
        var capture = fixtures(2024, fixture, LATE, "Catalog").payload();
        var raw = JSON.readTree(capture.toString().replace("\"league\":\"2\",\"season\":\"2024\"", "\"id\":\"" + fixture + "\"")
                .replace("\"home\":1,\"away\":1", "\"home\":3,\"away\":1"));
        return new ApiFootballPayload(JSON.writeValueAsBytes(raw),
                new ApiFootballEnvelope<>("fixtures", raw.path("parameters"), raw.path("errors"), 1,
                        new ApiFootballEnvelope.Paging(1, 1), raw.path("response")), null);
    }

    @Test
    void teamProfilesOnlyImportCurrentCatalogParticipantsAndKeepLastGoodData() {
        run(2024, 7001, EARLY, "Catalog");
        importer.importSnapshots(leagues(2025, EARLY, "Other"), fixtures(2025, 8001, EARLY, "Other", 203));
        var seasonId = owner.queryForObject("SELECT id FROM lmuml.seasons WHERE start_year = 2024", UUID.class);
        var otherSeason = owner.queryForObject("SELECT id FROM lmuml.seasons WHERE start_year = 2025", UUID.class);
        var profiles = new ApiFootballTeamProfileImporter(importerSql.getDataSource(), JSON);
        var payload = """
                {"get":"teams","parameters":{"league":"2","season":"2024"},"errors":[],"results":3,
                 "paging":{"current":1,"total":1},"response":[
                 {"team":{"id":201,"country":"Poland","founded":1910,"code":"HBR"},
                  "venue":{"id":45,"name":"Harbour Ground","city":"Gdynia","capacity":16000,
                           "image":"https://media.api-sports.io/football/venues/45.png"}},
                 {"team":{"id":202,"country":"Poland","founded":0},
                  "venue":{"capacity":0,"image":"https://other.example.test/45.png"}},
                 {"team":{"id":203,"country":"Spain"}}]}
                """;

        assertThat(profiles.importProfiles(seasonId, 2, 2024, LATE, providerPayload(payload))).isEqualTo(2);
        owner.update("UPDATE lmuml.season_team_profiles SET stadium_api_football_id = NULL");
        assertThat(profiles.importProfiles(seasonId, 2, 2024, LATE,
                providerPayload(payload.replace("Harbour Ground", "Other Ground")))).isZero();
        assertThat(profiles.importProfiles(seasonId, 2, 2024, LATE, providerPayload(payload))).isOne();
        assertThat(owner.queryForList("""
                SELECT stadium_api_football_id FROM lmuml.season_team_profiles
                WHERE stadium_api_football_id IS NOT NULL
                """, Long.class)).containsExactly(45L);
        assertThat(profiles.importProfiles(otherSeason, 2, 2024, LATE, providerPayload(payload))).isZero();
        assertThat(profiles.importProfiles(seasonId, 2, 2024, EARLY,
                providerPayload(payload.replace("Harbour Ground", "Older Ground")))).isZero();
        assertThat(profiles.importProfiles(seasonId, 2, 2024, LATE.plusSeconds(60), providerPayload("""
                {"get":"teams","parameters":{"league":"2","season":"2024"},"errors":[],"results":0,
                 "paging":{"current":1,"total":1},"response":[]}
                """))).isZero();
        assertThatThrownBy(() -> profiles.importProfiles(seasonId, 2, 2024, LATE.plusSeconds(60),
                providerPayload(payload.replace("\"total\":1", "\"total\":2"))))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> profiles.importProfiles(seasonId, 2, 2024, LATE.plusSeconds(60),
                providerPayload(payload.replace("\"season\":\"2024\"", "\"season\":\"2025\""))))
                .isInstanceOf(IllegalArgumentException.class);

        var rows = owner.queryForList("""
                SELECT team.api_football_id, profile.country, profile.founded, profile.stadium_name,
                       profile.stadium_capacity, profile.stadium_image_url
                FROM lmuml.season_team_profiles profile JOIN lmuml.teams team ON team.id = profile.team_id
                ORDER BY team.api_football_id
                """);
        assertThat(rows).hasSize(2);
        assertThat(rows.getFirst()).containsEntry("founded", 1910).containsEntry("stadium_name", "Harbour Ground")
                .containsEntry("stadium_capacity", 16000)
                .containsEntry("stadium_image_url", "https://media.api-sports.io/football/venues/45.png");
        assertThat(rows.getLast()).containsEntry("country", "Poland").containsEntry("founded", null)
                .containsEntry("stadium_capacity", null).containsEntry("stadium_image_url", null);

        var season = new ApiFootballProRefreshStore.Season(seasonId, 2, 2024, false, false, false, false, false, false);
        var weekLater = LATE.plusSeconds(7 * 86400L);
        assertThat(proStore.teamProfilesDue(season, weekLater.minusSeconds(1))).isFalse();
        assertThat(proStore.teamProfilesDue(season, weekLater)).isTrue();
        assertThat(proStore.reserve(ApiFootballProRefreshStore.RequestKind.TEAM_PROFILES, weekLater)).isTrue();
        assertThat(proStore.teamProfilesDue(season, weekLater.plusSeconds(1))).isFalse();
    }

    @Test
    void importsSeasonPlayersOnlyAfterReceivingEveryPageInScope() {
        run(2024, 7001, EARLY, "Catalog");
        var seasonId = owner.queryForObject("SELECT id FROM lmuml.seasons", UUID.class);
        var players = new ApiFootballSeasonTeamPlayersImporter(importerSql.getDataSource(),
                new JdbcTransactionManager(importerSql.getDataSource()), JSON);
        var pageOne = teamPlayersPage(1, 2, List.of(teamPlayer(1, "C. Keeper", 201, 1, 90),
                teamPlayer(2, "Unplayed", 201, 0, 0)));
        var pageTwo = teamPlayersPage(2, 2, List.of(teamPlayer(3, "D. Player", 201, 3, 240)));
        var complete = Map.of(1, pageOne, 2, pageTwo);
        var unavailable = Map.of(1, pageOne);
        var next = LATE.plusSeconds(120);

        assertThat(players.importPlayers(seasonId, 2, 2024, 201, LATE,
                page -> Optional.ofNullable(complete.get(page)))).isOne();
        assertThat(players.importPlayers(seasonId, 2, 2024, 201, next,
                page -> Optional.ofNullable(unavailable.get(page)))).isZero();
        assertThat(players.importPlayers(seasonId, 2, 2024, 201, EARLY,
                page -> Optional.of(teamPlayersPage(1, 1, List.of(teamPlayer(1, "Older", 201, 1, 90))))))
                .isZero();
        assertThat(players.importPlayers(seasonId, 2, 2024, 201, next,
                page -> Optional.of(teamPlayersPage(1, 1, List.of())))).isZero();
        assertThatThrownBy(() -> players.importPlayers(seasonId, 2, 2024, 201, next,
                page -> Optional.of(page == 1 ? pageOne
                        : teamPlayersPage(2, 2, List.of(teamPlayer(3, "Wrong club", 202, 2, 130))))))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> players.importPlayers(seasonId, 2, 2024, 201, next,
                page -> Optional.of(page == 1 ? pageOne
                        : teamPlayersPage(2, 2, List.of(teamPlayer(1, "Duplicate", 201, 4, 190))))))
                .isInstanceOf(IllegalArgumentException.class);

        assertThat(owner.queryForObject("SELECT captured_at FROM lmuml.season_team_players", OffsetDateTime.class)
                .toInstant()).isEqualTo(LATE);
        var items = owner.queryForList("""
                SELECT player.name, entry.position, entry.average_rating, entry.goals, entry.assists
                FROM lmuml.season_team_player_entries entry
                JOIN lmuml.football_players player ON player.api_football_id = entry.player_provider_id
                ORDER BY entry.minutes DESC NULLS LAST
                """);
        assertThat(items).hasSize(2);
        assertThat(items.getFirst()).containsEntry("name", "D. Player").containsEntry("position", "FORWARD")
                .containsEntry("goals", 0).containsEntry("assists", null);
        assertThat((BigDecimal) items.getFirst().get("average_rating")).isEqualByComparingTo("7.5");
        assertThat(items.getLast()).containsEntry("name", "C. Keeper");
        assertThat(owner.queryForList("""
                SELECT name FROM lmuml.football_players ORDER BY api_football_id
                """, String.class)).containsExactly("C. Keeper", "D. Player");

        assertThat(players.importPlayers(seasonId, 2, 2024, 201, next,
                page -> Optional.of(teamPlayersPage(1, 1, List.of(teamPlayer(1, "C. Keeper", 201, 2, 180))))))
                .isOne();
        assertThat(owner.queryForList("SELECT player_provider_id FROM lmuml.season_team_player_entries", Long.class))
                .containsExactly(1L);
        assertThat(owner.queryForObject("SELECT count(*) FROM lmuml.football_players", Integer.class)).isEqualTo(2);
    }

    @Test
    void prioritizesSettledMatchesAndWaitsForDailyClubRetryAndAvailablePageBudget() {
        run(2024, 7001, EARLY, "Catalog");
        owner.update("INSERT INTO lmuml.active_season (singleton, season_id) SELECT true, id FROM lmuml.seasons");
        owner.update("UPDATE lmuml.matches SET kickoff_at = ?, provider_status = 'FT'", EARLY.atOffset(ZoneOffset.UTC));
        var settled = EARLY.plusSeconds(4 * 3600);
        var season = proStore.activeSeason(settled).orElseThrow();
        assertThat(proStore.nextTeamPlayers(season, settled)).isEmpty();
        owner.update("UPDATE lmuml.seasons SET coverage = '{\"players\":true}'");
        season = proStore.activeSeason(settled).orElseThrow();
        assertThat(proStore.nextTeamPlayers(season, settled.minusSeconds(1))).isEmpty();

        owner.update("""
                INSERT INTO lmuml.season_team_players (season_id, team_id, captured_at)
                SELECT ?, id, ? FROM lmuml.teams WHERE api_football_id = 201
                """, season.id(), LATE.atOffset(ZoneOffset.UTC));
        var first = proStore.nextTeamPlayers(season, settled).orElseThrow();
        assertThat(first.providerId()).isEqualTo(201);
        assertThat(proStore.claimTeamPlayers(season.id(), first.id(), settled)).isTrue();
        assertThat(proStore.claimTeamPlayers(season.id(), first.id(), settled.plusSeconds(86399))).isFalse();
        assertThat(proStore.nextTeamPlayers(season, settled).orElseThrow().providerId()).isEqualTo(202);
        assertThat(proStore.claimTeamPlayers(season.id(), first.id(), settled.plusSeconds(86400))).isTrue();

        var at = settled.atOffset(ZoneOffset.UTC);
        owner.update("""
                INSERT INTO lmuml.api_football_pro_usage (utc_day, kind, last_reserved_at, attempts)
                VALUES (?, 'TEAM_PLAYERS', ?, 72)
                """, at.toLocalDate(), at);
        assertThat(proStore.nextTeamPlayers(season, settled.plusSeconds(1))).isEmpty();
        assertThat(proStore.reserve(ApiFootballProRefreshStore.RequestKind.TEAM_PLAYERS, settled.plusSeconds(1))).isFalse();
    }

    private static ApiFootballPayload teamPlayersPage(int page, int total, List<String> entries) {
        return providerPayload("""
                {"get":"players","parameters":{"league":"2","season":"2024","team":"201","page":%d},
                 "errors":[],"results":%d,"paging":{"current":%d,"total":%d},"response":[%s]}
                """.formatted(page, entries.size(), page, total, String.join(",", entries)));
    }

    private static String teamPlayer(long id, String name, long team, int appearances, int minutes) {
        return """
                {"player":{"id":%d,"name":"%s","nationality":"Poland"},
                 "statistics":[{"team":{"id":%d},"league":{"id":2,"season":2024},
                    "games":{"appearences":%d,"lineups":%d,"minutes":%d,"position":"Attacker","rating":"7.50"},
                    "goals":{"total":0,"assists":null},"cards":{"yellow":0,"red":0}}]}
                """.formatted(id, name, team, appearances, appearances, minutes);
    }

    @Test
    void proReservationsPersistAndLimitRepeatedRequestsPerKindAndUtcDay() {
        var kind = ApiFootballProRefreshStore.RequestKind.STANDINGS;
        assertThat(proStore.reserve(kind, EARLY)).isTrue();
        assertThat(proStore.reserve(kind, EARLY.plusSeconds(3599))).isFalse();
        assertThat(proStore.reserve(kind, EARLY.plusSeconds(3600))).isTrue();
        assertThat(proStore.reserve(kind, EARLY.plusSeconds(7200))).isFalse();
        assertThat(proStore.reserve(kind, EARLY.plusSeconds(86400))).isTrue();
    }

    @Test
    void freezesAnAvailableForecastBeforeKickoffAndRevisitsARescheduledFixture() {
        run(2024, 7001, EARLY, "Catalog");
        var seasonId = owner.queryForObject("SELECT id FROM lmuml.seasons", UUID.class);
        var season = new ApiFootballProRefreshStore.Season(seasonId, 2, 2024,
                false, false, false, false, false, false);
        var now = Instant.now().truncatedTo(ChronoUnit.SECONDS);
        var kickoff = now.plusSeconds(10_800);
        owner.update("UPDATE lmuml.matches SET kickoff_at = ?, provider_status = 'NS'",
                kickoff.atOffset(ZoneOffset.UTC));
        owner.update("UPDATE lmuml.seasons SET coverage = '{\"predictions\":true}'");
        UUID roundId = UUID.randomUUID();
        owner.update("INSERT INTO lmuml.betting_rounds (id, season_id, number) VALUES (?, ?, 1)", roundId, seasonId);
        owner.update("""
                INSERT INTO lmuml.betting_round_groups (season_id, group_key, tournament_round, betting_round_id)
                VALUES (?, 'forecast-round', 'League Stage - 1', ?)
                """, seasonId, roundId);
        owner.update("""
                INSERT INTO lmuml.betting_round_matches (match_id, season_id, group_key)
                SELECT id, season_id, 'forecast-round' FROM lmuml.matches
                """);
        assertThat(previewSchedule.next(season, now).orElseThrow())
                .isNotInstanceOf(ApiFootballProPreviewSchedule.ModelForecast.class);
        owner.update("UPDATE lmuml.betting_rounds SET published_at = ? WHERE id = ?",
                now.minusSeconds(60).atOffset(ZoneOffset.UTC), roundId);

        assertThat(previewSchedule.next(season, now).orElseThrow())
                .isInstanceOfSatisfying(ApiFootballProPreviewSchedule.ModelForecast.class, forecast -> {
                    assertThat(forecast.fixture()).isEqualTo(7001);
                    assertThat(forecast.kickoffAt()).isEqualTo(kickoff);
                });
        var forecast = (ApiFootballProPreviewSchedule.ModelForecast) previewSchedule.next(season, now).orElseThrow();
        assertThat(previewSchedule.noteAttempt(seasonId, forecast, now)).isTrue();
        assertThat(previewSchedule.next(season, now).orElseThrow()).isNotEqualTo(forecast);
        var retryAt = now.plusSeconds(7_200);
        assertThat(previewSchedule.next(season, retryAt)).contains(forecast);

        var sample = forecastPayload("55%", "25%", "20%");
        previews.importForecast(seasonId, forecast, retryAt, sample);
        previews.importForecast(seasonId, forecast, retryAt.plusSeconds(1), forecastPayload("25%", "55%", "20%"));
        assertThatThrownBy(() -> previews.importForecast(
                seasonId, forecast, retryAt.plusSeconds(2), forecastPayload("101%", "0%", "0%")))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> new ApiFootballMatchPreviewDecoder(JSON).forecast(7001, 202, 201, sample))
                .isInstanceOf(IllegalArgumentException.class);
        assertThat(owner.queryForList("""
                SELECT home_percent, draw_percent, away_percent FROM lmuml.match_model_forecasts
                """)).containsExactly(Map.of("home_percent", 55, "draw_percent", 25, "away_percent", 20));
        assertThat(previewSchedule.next(season, retryAt).orElseThrow()).isNotEqualTo(forecast);

        var rescheduledKickoff = kickoff.plusSeconds(3_600);
        owner.update("UPDATE lmuml.matches SET kickoff_at = ?", rescheduledKickoff.atOffset(ZoneOffset.UTC));
        var rescheduled = (ApiFootballProPreviewSchedule.ModelForecast) previewSchedule.next(season, retryAt).orElseThrow();
        assertThat(rescheduled.kickoffAt()).isEqualTo(rescheduledKickoff);
        assertThat(rescheduled.subject()).isNotEqualTo(forecast.subject());
        var nextSample = forecastPayload("25%", "55%", "20%");
        previews.importForecast(seasonId, forecast, retryAt.plusSeconds(2), nextSample);
        previews.importForecast(seasonId, rescheduled, rescheduledKickoff, nextSample);
        assertThat(owner.queryForObject("SELECT kickoff_at FROM lmuml.match_model_forecasts", OffsetDateTime.class)
                .toInstant()).isEqualTo(kickoff);
        previews.importForecast(seasonId, rescheduled, retryAt.plusSeconds(3), nextSample);
        assertThat(owner.queryForObject("SELECT kickoff_at FROM lmuml.match_model_forecasts", OffsetDateTime.class)
                .toInstant()).isEqualTo(rescheduledKickoff);
    }

    private static ApiFootballPayload forecastPayload(String home, String draw, String away) {
        return providerPayload("""
                {"get":"predictions","parameters":{"fixture":"7001"},
                 "errors":[],"results":1,"paging":{"current":1,"total":1},
                 "response":[{"teams":{"home":{"id":201},"away":{"id":202}},
                              "predictions":{"percent":{"home":"%s","draw":"%s","away":"%s"}}}]}
                """.formatted(home, draw, away));
    }

    @Test
    void storesTheDomesticLeaguePositionAndIgnoresTablesThatWouldMislead() {
        run(2024, 7001, EARLY, "Catalog");
        var seasonId = owner.queryForObject("SELECT id FROM lmuml.seasons", UUID.class);
        var champions = standing(2, "UEFA Champions League", "World", tableRow(201, 9, 20));
        var cup = standing(97, "League Cup", "Portugal", tableRow(201, 1, 3));
        var league = standing(94, "Primeira Liga", "Portugal", tableRow(201, 3, 15));

        previews.importLeaguePosition(seasonId, 2024, 201L, LATE, standings(champions, cup, league));
        assertThat(leaguePosition()).containsEntry("league_name", "Primeira Liga").containsEntry("position", 3);

        // An older response, a split league, a table without games and an empty response keep the last known place.
        previews.importLeaguePosition(seasonId, 2024, 201L, EARLY,
                standings(standing(94, "Primeira Liga", "Portugal", tableRow(201, 8, 14))));
        var later = LATE.plusSeconds(60);
        previews.importLeaguePosition(seasonId, 2024, 201L, later,
                standings(standing(94, "Primeira Liga", "Portugal", tableRow(201, 2, 30), tableRow(201, 1, 34))));
        previews.importLeaguePosition(seasonId, 2024, 201L, later,
                standings(standing(94, "Primeira Liga", "Portugal", tableRow(201, 5, 0))));
        previews.importLeaguePosition(seasonId, 2024, 201L, later, standings(champions));
        previews.importLeaguePosition(seasonId, 2024, 201L, later, standings());
        assertThat(leaguePosition()).containsEntry("position", 3);

        assertThatThrownBy(() -> previews.importLeaguePosition(seasonId, 2025, 201L, later, standings(league)))
                .isInstanceOf(IllegalArgumentException.class);
        previews.importLeaguePosition(seasonId, 2024, 201L, later,
                standings(standing(94, "Primeira Liga", "Portugal", tableRow(201, 2, 16))));
        assertThat(leaguePosition()).containsEntry("position", 2);
    }

    private Map<String, Object> leaguePosition() {
        return owner.queryForMap("SELECT league_name, position FROM lmuml.match_preview_team_league_positions");
    }

    private static String tableRow(long team, int rank, int played) {
        return "[{\"rank\":%d,\"team\":{\"id\":%d,\"name\":\"North\"},\"all\":{\"played\":%d}}]".formatted(rank, team, played);
    }

    private static String standing(long league, String name, String country, String... groups) {
        return "{\"league\":{\"id\":%d,\"name\":\"%s\",\"country\":\"%s\",\"season\":2024,\"standings\":[%s]}}"
                .formatted(league, name, country, String.join(",", groups));
    }

    private static ApiFootballPayload standings(String... leagues) {
        return providerPayload("""
                {"get":"standings","parameters":{"team":"201","season":"2024"},"errors":[],"results":%d,
                 "paging":{"current":1,"total":1},"response":[%s]}
                """.formatted(leagues.length, String.join(",", leagues)));
    }

    @Test
    void checksForLineupsEveryFiveMinutesInTheHourBeforeKickoffAndResultsTwiceAMinute() {
        var details = ApiFootballProRefreshStore.RequestKind.FIXTURE_DETAILS;
        run(2024, 7001, EARLY, "Catalog");
        var seasonId = owner.queryForObject("SELECT id FROM lmuml.seasons", UUID.class);
        var kickoff = LATE.plusSeconds(3600);
        owner.update("UPDATE lmuml.matches SET kickoff_at = ?, provider_status = 'NS', provider_observed_at = ?",
                kickoff.atOffset(ZoneOffset.UTC), LATE.atOffset(ZoneOffset.UTC));

        assertThat(proStore.fixturesToRefresh(seasonId, LATE.plusSeconds(299))).isEmpty();
        assertThat(proStore.fixturesToRefresh(seasonId, LATE.plusSeconds(300))).containsExactly(7001L);
        assertThat(proStore.fixturesToRefresh(seasonId, kickoff)).containsExactly(7001L);
        owner.update("UPDATE lmuml.matches SET provider_observed_at = ?",
                LATE.minusSeconds(3600).atOffset(ZoneOffset.UTC));
        // Before the last hour, a fixture has to wait for the next quarter of an hour.
        assertThat(proStore.reserve(details, LATE.minusSeconds(60))).isTrue();
        assertThat(proStore.fixturesToRefresh(seasonId, LATE.minusSeconds(1))).isEmpty();
        assertThat(proStore.fixturesToRefresh(seasonId, LATE)).containsExactly(7001L);

        assertThat(proStore.reserve(details, kickoff)).isTrue();
        assertThat(proStore.reserve(details, kickoff.plusSeconds(29))).isFalse();
        assertThat(proStore.reserve(details, kickoff.plusSeconds(30))).isTrue();
    }

    @Test
    void looksForKickoffChangesOncePerQuarterOfAnHourDuringTheDayBeforeAMatch() {
        run(2024, 7001, EARLY, "Catalog");
        var seasonId = owner.queryForObject("SELECT id FROM lmuml.seasons", UUID.class);
        var noon = Instant.parse("2026-11-02T12:00:00Z");
        owner.update("UPDATE lmuml.matches SET kickoff_at = ?, provider_status = 'NS'",
                noon.plusSeconds(24 * 3600).atOffset(ZoneOffset.UTC));

        assertThat(proStore.fixturesToRefresh(seasonId, noon.minusSeconds(1))).isEmpty();
        assertThat(proStore.fixturesToRefresh(seasonId, noon)).containsExactly(7001L);
        // The provider may keep sending an unusable fixture, so the pace cannot depend on a saved observation.
        assertThat(proStore.reserve(ApiFootballProRefreshStore.RequestKind.FIXTURE_DETAILS, noon)).isTrue();
        assertThat(proStore.fixturesToRefresh(seasonId, noon.plusSeconds(899))).isEmpty();
        assertThat(proStore.fixturesToRefresh(seasonId, noon.plusSeconds(900))).containsExactly(7001L);
    }

    @Test
    void putsMatchesInPlayAheadOfUpcomingOnesWhenMoreThanOneBatchIsDue() {
        run(2024, 7001, EARLY, "Catalog");
        var seasonId = owner.queryForObject("SELECT id FROM lmuml.seasons", UUID.class);
        var inPlay = java.util.stream.LongStream.rangeClosed(7101, 7118).boxed().toList();
        inPlay.forEach(id -> addAutomaticDetailMatch(id, "2H", LATE.minusSeconds(4000)));
        for (long id = 7201; id <= 7218; id++) addAutomaticDetailMatch(id, "NS", LATE.plusSeconds(20 * 3600));
        // Upcoming fixtures have waited longest and would otherwise fill the batch.
        owner.update("UPDATE lmuml.matches SET provider_observed_at = ?", LATE.minusSeconds(3600).atOffset(ZoneOffset.UTC));
        owner.update("UPDATE lmuml.matches SET provider_observed_at = ? WHERE provider_status = '2H'",
                LATE.minusSeconds(30).atOffset(ZoneOffset.UTC));

        assertThat(proStore.fixturesToRefresh(seasonId, LATE)).hasSize(20).containsAll(inPlay);
    }

    @Test
    void keepsCheckingFixturesWithAnUnsettledOrUnknownStatusEveryFiveMinutes() {
        run(2024, 7001, EARLY, "Catalog");
        var seasonId = owner.queryForObject("SELECT id FROM lmuml.seasons", UUID.class);
        var kickoff = LATE.plusSeconds(1800);
        for (var status : List.of("PST", "TBD", "ABD", "NEW")) {
            owner.update("UPDATE lmuml.matches SET kickoff_at = ?, provider_status = ?, provider_observed_at = ?",
                    kickoff.atOffset(ZoneOffset.UTC), status, LATE.atOffset(ZoneOffset.UTC));
            assertThat(proStore.fixturesToRefresh(seasonId, LATE.plusSeconds(299))).as(status).isEmpty();
            assertThat(proStore.fixturesToRefresh(seasonId, LATE.plusSeconds(300))).as(status).containsExactly(7001L);
            // A real postponement must not use the pace of a match in play.
            owner.update("UPDATE lmuml.matches SET provider_observed_at = ?", kickoff.atOffset(ZoneOffset.UTC));
            assertThat(proStore.fixturesToRefresh(seasonId, kickoff.plusSeconds(299))).as(status).isEmpty();
            assertThat(proStore.fixturesToRefresh(seasonId, kickoff.plusSeconds(300))).as(status).containsExactly(7001L);
        }
        for (var status : List.of("FT", "AET", "PEN", "CANC", "AWD", "WO")) {
            owner.update("UPDATE lmuml.matches SET provider_status = ?, provider_observed_at = ?",
                    status, kickoff.atOffset(ZoneOffset.UTC));
            assertThat(proStore.fixturesToRefresh(seasonId, kickoff.plusSeconds(300))).as(status).isEmpty();
        }
    }

    @Test
    void checksAPublishedFixtureWithoutAKickoffOncePerQuarterOfAnHour() {
        run(2024, 7001, EARLY, "Catalog");
        run(2024, 7002, EARLY.plusSeconds(1), "Unpublished");
        var seasonId = owner.queryForObject("SELECT id FROM lmuml.seasons", UUID.class);
        var noon = Instant.parse("2026-11-02T12:00:00Z");
        owner.update("UPDATE lmuml.matches SET kickoff_at = NULL, provider_status = 'NS'");
        publishRoundWith(seasonId, 7001);

        assertThat(proStore.fixturesToRefresh(seasonId, noon)).containsExactly(7001L);
        // The provider may keep omitting the fixture, so the pace cannot depend on a saved observation.
        assertThat(proStore.reserve(ApiFootballProRefreshStore.RequestKind.FIXTURE_DETAILS, noon)).isTrue();
        assertThat(proStore.fixturesToRefresh(seasonId, noon.plusSeconds(899))).isEmpty();
        assertThat(proStore.fixturesToRefresh(seasonId, noon.plusSeconds(900))).containsExactly(7001L);
        owner.update("UPDATE lmuml.matches SET provider_status = 'CANC'");
        assertThat(proStore.fixturesToRefresh(seasonId, noon.plusSeconds(900))).isEmpty();
    }

    @Test
    void completesTheTimelineOfAResultSavedWithoutMatchDetails() {
        run(2024, 7001, EARLY, "Catalog");
        var seasonId = owner.queryForObject("SELECT id FROM lmuml.seasons", UUID.class);
        importerSql.update("""
                INSERT INTO lmuml.match_event_snapshots (match_id, captured_at, home_team_id, away_team_id)
                SELECT id, ?, home_team_id, away_team_id FROM lmuml.matches
                """, LATE.minusSeconds(30).atOffset(ZoneOffset.UTC));
        for (int minutesAfterKickoff : List.of(118, 181)) {
            owner.update("UPDATE lmuml.matches SET kickoff_at = ?, provider_observed_at = ?",
                    LATE.minusSeconds(minutesAfterKickoff * 60L).atOffset(ZoneOffset.UTC), LATE.atOffset(ZoneOffset.UTC));

            assertThat(proStore.fixturesToRefresh(seasonId, LATE.plusSeconds(299))).isEmpty();
            assertThat(proStore.fixturesToRefresh(seasonId, LATE.plusSeconds(300))).containsExactly(7001L);
        }

        importerSql.update("UPDATE lmuml.match_event_snapshots SET captured_at = ?", LATE.atOffset(ZoneOffset.UTC));
        assertThat(proStore.fixturesToRefresh(seasonId, LATE.plusSeconds(3000))).isEmpty();
    }

    @Test
    void stopsAskingForATimelineThatStaysInvalid() {
        run(2024, 7001, EARLY, "Catalog");
        var seasonId = owner.queryForObject("SELECT id FROM lmuml.seasons", UUID.class);
        importerSql.update("""
                INSERT INTO lmuml.match_event_snapshots (match_id, captured_at, home_team_id, away_team_id)
                SELECT id, ?, home_team_id, away_team_id FROM lmuml.matches
                """, LATE.minusSeconds(30).atOffset(ZoneOffset.UTC));
        // Three hours after the kickoff, only the missing timeline makes a finished match due.
        owner.update("UPDATE lmuml.matches SET kickoff_at = ?, provider_observed_at = ?",
                LATE.minusSeconds(181 * 60).atOffset(ZoneOffset.UTC), LATE.atOffset(ZoneOffset.UTC));

        int requests = 0;
        for (var now = LATE; now.isBefore(LATE.plusSeconds(3000)); now = now.plusSeconds(300)) {
            if (proStore.fixturesToRefresh(seasonId, now).isEmpty()) continue;
            requests++;
            // The response confirms the result again, but its timeline cannot be saved.
            owner.update("UPDATE lmuml.matches SET provider_observed_at = ?", now.atOffset(ZoneOffset.UTC));
        }

        assertThat(requests).isEqualTo(3);
    }

    @Test
    void datesAResultAndItsTimelineEquallyWhenTheClockIsMorePreciseThanTheDatabase() {
        run(2024, 7001, EARLY, "Catalog");
        owner.update("INSERT INTO lmuml.active_season (singleton, season_id) SELECT true, id FROM lmuml.seasons");
        var season = proStore.activeSeason(LATE).orElseThrow();
        var payload = providerPayload(JSON.readTree(proResult(7001).json()).toString().replace("\"goals\":", """
                "events":[{"time":{"elapsed":27},"team":{"id":201},"player":{"id":7,"name":"Scorer"},
                 "type":"Goal","detail":"Normal Goal"}],"goals":"""));

        assertThat(proFixtures.refresh(season, List.of(7001L), LATE.plusNanos(700), payload,
                new ApiFootballClient(RestClient.create(), JSON))).isOne();

        assertThat(owner.queryForObject("""
                SELECT match.provider_observed_at = events.captured_at
                FROM lmuml.matches match JOIN lmuml.match_event_snapshots events ON events.match_id = match.id
                """, Boolean.class)).isTrue();
    }

    @Test
    void putsMatchesInPlayAheadOfOtherFixturesWhenMoreThanOneBatchIsDue() {
        run(2024, 7001, EARLY, "Catalog");
        var seasonId = owner.queryForObject("SELECT id FROM lmuml.seasons", UUID.class);
        var inPlay = java.util.stream.LongStream.rangeClosed(7101, 7118).boxed().toList();
        inPlay.forEach(id -> addAutomaticDetailMatch(id, "2H", LATE.minusSeconds(4000)));
        for (long id = 7201; id <= 7212; id++) addAutomaticDetailMatch(id, "PST", LATE.plusSeconds(1800));
        for (long id = 7301; id <= 7312; id++) addAutomaticDetailMatch(id, "NS", LATE.plusSeconds(1800));
        owner.update("UPDATE lmuml.matches SET kickoff_at = NULL WHERE api_football_id > 7300");
        owner.update("DELETE FROM lmuml.matches WHERE api_football_id = 7001");
        publishRoundWith(seasonId, java.util.stream.LongStream.rangeClosed(7301, 7312).toArray());
        // The other fixtures have waited longest and would otherwise fill the batch.
        owner.update("UPDATE lmuml.matches SET provider_observed_at = ?", LATE.minusSeconds(3600).atOffset(ZoneOffset.UTC));
        owner.update("UPDATE lmuml.matches SET provider_observed_at = ? WHERE provider_status = '2H'",
                LATE.minusSeconds(30).atOffset(ZoneOffset.UTC));

        assertThat(proStore.fixturesToRefresh(seasonId, LATE)).hasSize(20).containsAll(inPlay);
    }

    private void publishRoundWith(UUID seasonId, long... fixtures) {
        var round = UUID.randomUUID();
        owner.update("INSERT INTO lmuml.betting_rounds (id, season_id, number, published_at) VALUES (?, ?, 1, ?)",
                round, seasonId, EARLY.atOffset(ZoneOffset.UTC));
        owner.update("""
                INSERT INTO lmuml.betting_round_groups (season_id, group_key, tournament_round, betting_round_id)
                VALUES (?, 'published-round', 'League Stage - 1', ?)
                """, seasonId, round);
        for (long fixture : fixtures) {
            owner.update("""
                    INSERT INTO lmuml.betting_round_matches (match_id, season_id, group_key)
                    SELECT id, season_id, 'published-round' FROM lmuml.matches WHERE api_football_id = ?
                    """, fixture);
        }
    }

    @Test
    void previewsScheduleKnownFixturesBatchesInjuriesAndSkipsRecentlyAttemptedScopes() {
        run(2024, 7001, EARLY, "Catalog");
        run(2024, 7002, EARLY.plusSeconds(1), "Second meeting");
        owner.update("INSERT INTO lmuml.active_season (singleton, season_id) SELECT true, id FROM lmuml.seasons");
        owner.update("UPDATE lmuml.seasons SET coverage = '{\"injuries\":true}'");
        owner.update("UPDATE lmuml.matches SET kickoff_at = ?, provider_status = 'NS'",
                LATE.plusSeconds(3600).atOffset(ZoneOffset.UTC));
        var season = proStore.activeSeason(LATE).orElseThrow();

        var injuries = new ApiFootballProPreviewSchedule.Injuries(List.of(7001L, 7002L));
        assertThat(previewSchedule.next(season, LATE)).contains(injuries);
        previewSchedule.noteAttempt(season.id(), injuries, LATE);
        var firstRecent = new ApiFootballProPreviewSchedule.RecentTeamMatches(201);
        assertThat(previewSchedule.next(season, LATE)).contains(firstRecent);
        assertThat(previewSchedule.noteAttempt(season.id(), firstRecent, LATE)).isTrue();
        var secondRecent = new ApiFootballProPreviewSchedule.RecentTeamMatches(202);
        assertThat(previewSchedule.next(season, LATE)).contains(secondRecent);
        assertThat(previewSchedule.noteAttempt(season.id(), secondRecent, LATE)).isTrue();
        assertThat(previewSchedule.noteAttempt(season.id(), firstRecent, LATE.plusSeconds(86399))).isFalse();
        assertThat(previewSchedule.noteAttempt(season.id(), firstRecent, LATE.plusSeconds(86400))).isTrue();
        for (long club : List.of(201L, 202L)) {
            var position = new ApiFootballProPreviewSchedule.TeamLeaguePosition(club);
            assertThat(previewSchedule.next(season, LATE)).contains(position);
            assertThat(previewSchedule.noteAttempt(season.id(), position, LATE)).isTrue();
            assertThat(previewSchedule.noteAttempt(season.id(), position, LATE.plusSeconds(86399))).isFalse();
        }
        var pair = new ApiFootballProPreviewSchedule.HeadToHead(201, 202);
        assertThat(previewSchedule.next(season, LATE)).contains(pair);
        previewSchedule.noteAttempt(season.id(), pair, LATE);
        var firstClub = new ApiFootballProPreviewSchedule.TeamForm(201);
        assertThat(previewSchedule.next(season, LATE)).contains(firstClub);
        previewSchedule.noteAttempt(season.id(), firstClub, LATE);
        var secondClub = new ApiFootballProPreviewSchedule.TeamForm(202);
        assertThat(previewSchedule.next(season, LATE)).contains(secondClub);
        previewSchedule.noteAttempt(season.id(), secondClub, LATE);
        assertThat(previewSchedule.next(season, LATE)).isEmpty();
        assertThat(previewSchedule.next(season, LATE.plusSeconds(3600))).isEmpty();
    }

    @Test
    void previewsSkipAnExhaustedRequestKindAndContinueWithTeamForm() {
        run(2024, 7001, EARLY, "Catalog");
        owner.update("INSERT INTO lmuml.active_season (singleton, season_id) SELECT true, id FROM lmuml.seasons");
        owner.update("UPDATE lmuml.matches SET kickoff_at = ?, provider_status = 'NS'",
                LATE.plusSeconds(3600).atOffset(ZoneOffset.UTC));
        var at = LATE.atOffset(ZoneOffset.UTC);
        owner.update("""
                INSERT INTO lmuml.api_football_pro_usage (utc_day, kind, last_reserved_at, attempts)
                VALUES (?, 'HEAD_TO_HEAD', ?, 36), (?, 'TEAM_RECENT_MATCHES', ?, 36), (?, 'TEAM_LEAGUE_POSITIONS', ?, 36)
                """, at.toLocalDate(), at, at.toLocalDate(), at, at.toLocalDate(), at);
        var season = proStore.activeSeason(LATE).orElseThrow();

        assertThat(previewSchedule.next(season, LATE)).contains(new ApiFootballProPreviewSchedule.TeamForm(201));
    }

    @Test
    void storesTheLeaderboardAndRetainsItWhenAReportedAppearanceCountIsImpossible() {
        run(2024, 7001, EARLY, "Original");
        var source = importerSql.getDataSource();
        var leaders = new ApiFootballPlayerLeaderboardImporter(source, new JdbcTransactionManager(source), JSON);

        assertThat(leaders.importSample(TestPlayerLeaderboard.sample(JSON, TOP_SCORERS, 2, 2024, EARLY, 1)))
                .isEqualTo(ApiFootballPlayerLeaderboardImporter.Outcome.IMPORTED);
        assertThat(leaders.importSample(TestPlayerLeaderboard.sample(JSON, TOP_SCORERS, 2, 2024, LATE, 2)))
                .isEqualTo(ApiFootballPlayerLeaderboardImporter.Outcome.INCONSISTENT);
        assertThat(leaders.importSample(TestPlayerLeaderboard.sample(JSON, TOP_YELLOW_CARDS, 2, 2024, LATE, null)))
                .isEqualTo(ApiFootballPlayerLeaderboardImporter.Outcome.IMPORTED);

        assertThat(owner.queryForList("""
                SELECT value FROM lmuml.season_player_leaderboards ORDER BY category
                """, Integer.class)).containsExactly(3, 1);
        assertThat(owner.queryForObject("""
                SELECT captured_at FROM lmuml.api_football_snapshots WHERE endpoint = 'players/topscorers'
                """, OffsetDateTime.class).toInstant()).isEqualTo(EARLY);
        assertThatThrownBy(() -> leaders.importSample(
                TestPlayerLeaderboard.sample(JSON, TOP_YELLOW_CARDS, 2, 2024, EARLY, 1)))
                .isInstanceOf(IllegalStateException.class);
    }

    @Test
    void rollsBackCatalogAndSnapshotWhenManualCompletionFails() {
        run(2024, 7001, EARLY, "Original");
        var job = claimManualResults();
        var update = importer.prepare(leagues(2024, LATE, "Updated"), fixtures(2024, 7001, LATE, "Updated"));
        owner.update("""
                ALTER TABLE lmuml.manual_season_sync_requests ADD CONSTRAINT test_manual_success_fails
                    CHECK (state <> 'SUCCEEDED')
                """);
        try {
            assertThatThrownBy(() -> manualSync.completeImport(job, () -> importer.importPrepared(update)))
                    .isInstanceOf(DataIntegrityViolationException.class)
                    .hasMessageContaining("test_manual_success_fails");
            assertThat(owner.queryForObject("SELECT name FROM lmuml.teams WHERE api_football_id = 201", String.class))
                    .isEqualTo("Original home");
            assertThat(catalogCapturedAt()).isEqualTo(EARLY);
            assertThat(manualState()).isEqualTo("RUNNING");
        } finally {
            owner.update("ALTER TABLE lmuml.manual_season_sync_requests DROP CONSTRAINT test_manual_success_fails");
        }

        assertThat(manualSync.completeImport(job, () -> importer.importPrepared(update))).isTrue();
        assertThat(owner.queryForObject("SELECT name FROM lmuml.teams WHERE api_football_id = 201", String.class))
                .isEqualTo("Updated home");
        assertThat(catalogCapturedAt()).isEqualTo(LATE);
        assertThat(manualState()).isEqualTo("SUCCEEDED");
    }

    @Test
    void refreshSavesTheOtherKickoffsAndReportsAMalformedFixture() {
        importer.importSnapshots(leagues(2024, EARLY, "Catalog"), schedule(EARLY,
                upcoming(7001, "2026-12-08T20:00:00Z"), upcoming(7002, "2026-12-08T20:00:00Z")));
        var client = org.mockito.Mockito.spy(new ApiFootballClient(RestClient.create(), JSON,
                new FootballRequestJournal(importerSql.getDataSource(), false)));
        org.mockito.Mockito.doReturn(providerPayload(leagues(2024, LATE, "Catalog").payload().toString()))
                .when(client).fetchLeagues(2, 2024);
        org.mockito.Mockito.doReturn(providerPayload(schedule(LATE,
                upcoming(7001, "2026-12-08T17:45:00Z").replace("\"venue\":{\"id\":5", "\"venue\":{\"id\":0"),
                upcoming(7002, "2026-12-08T17:45:00Z")).payload().toString())).when(client).fetchFixtures(2, 2024);
        queueManual("RESULTS");
        try {
            new ApiFootballManualSyncConfiguration.Worker(manualSync, client, JSON, importer, standings, null).process();

            assertThat(manualState()).isEqualTo("SUCCEEDED");
            assertThat(owner.queryForList("SELECT kickoff_at FROM lmuml.matches ORDER BY api_football_id", OffsetDateTime.class))
                    .extracting(OffsetDateTime::toInstant)
                    .containsExactly(Instant.parse("2026-12-08T20:00:00Z"), Instant.parse("2026-12-08T17:45:00Z"));
            assertThat(new FootballMonitor(owner.getDataSource()).read("api-football-2-2024").incidents()).singleElement()
                    .satisfies(incident -> {
                        assertThat(incident.endpoint()).isEqualTo("skipped_fixtures");
                        assertThat(incident.outcome()).isEqualTo("IMPORT_ERROR");
                    });

            var nextDay = Instant.now().plusSeconds(60);
            var corrected = importer.importSnapshots(leagues(2024, nextDay, "Catalog"), schedule(nextDay,
                    upcoming(7001, "2026-12-08T17:45:00Z"), upcoming(7002, "2026-12-08T17:45:00Z")));
            assertThat(corrected.skipped()).isZero();
            assertThat(owner.queryForList("SELECT DISTINCT kickoff_at FROM lmuml.matches", OffsetDateTime.class))
                    .extracting(OffsetDateTime::toInstant).containsExactly(Instant.parse("2026-12-08T17:45:00Z"));
        } finally {
            owner.update("DELETE FROM lmuml.football_request_log");
        }
    }

    @Test
    void importingSavedFilesReportsAMalformedFixture(@TempDir Path directory) throws Exception {
        writeSample(directory, "leagues", leagues(2024, EARLY, "Catalog"));
        writeSample(directory, "fixtures", schedule(EARLY, upcoming(7001, "2026-12-08T20:00:00Z"),
                upcoming(7002, "soon")));
        var source = importerSql.getDataSource();
        try {
            new ApiFootballImportConfiguration().apiFootballImport(source, new JdbcTransactionManager(source), JSON,
                    directory.toString(), false, false, false, false, false, false, false, "").run(null);

            assertThat(owner.queryForList("SELECT api_football_id FROM lmuml.matches", Long.class)).containsExactly(7001L);
            assertThat(new FootballMonitor(owner.getDataSource()).read("api-football-2-2024").incidents())
                    .extracting(FootballMonitor.Incident::endpoint).containsExactly("skipped_fixtures");
        } finally {
            owner.update("DELETE FROM lmuml.football_request_log");
        }
    }

    private static void writeSample(Path directory, String name, ApiFootballSnapshot sample) throws Exception {
        var payload = sample.payload();
        Files.writeString(directory.resolve(name + ".json"), payload.toString());
        Files.writeString(directory.resolve(name + ".metadata.json"), """
                {"leagueId":%d,"season":%d,"capturedAt":"%s","results":%s,"paging":%s}
                """.formatted(sample.leagueId(), sample.season(), sample.capturedAt(), payload.get("results"),
                payload.get("paging")));
    }

    @Test
    void expiredOrReplacedManualClaimDoesNotStartAnImport() {
        run(2024, 7001, EARLY, "Original");
        var job = claimManualResults();
        var update = importer.prepare(leagues(2024, LATE, "Updated"), fixtures(2024, 7001, LATE, "Updated"));
        owner.update("""
                UPDATE lmuml.manual_season_sync_requests
                SET requested_at = statement_timestamp() - interval '12 minutes',
                    started_at = statement_timestamp() - interval '11 minutes'
                """);
        assertThat(manualSync.completeImport(job, () -> importer.importPrepared(update))).isFalse();
        assertThat(manualSync.claim()).isEmpty();
        assertThat(manualState()).isEqualTo("FAILED");

        owner.update("""
                UPDATE lmuml.manual_season_sync_requests
                SET request_id = ?, state = 'RUNNING', requested_at = statement_timestamp(),
                    started_at = statement_timestamp(), finished_at = NULL
                """, UUID.randomUUID());
        assertThat(manualSync.completeImport(job, () -> importer.importPrepared(update))).isFalse();
        manualSync.completeWithoutImport(job, ManualSeasonSyncStore.State.FAILED);
        assertThat(manualState()).isEqualTo("RUNNING");
        assertThat(catalogCapturedAt()).isEqualTo(EARLY);
    }

    @Test
    void rollsBackAnImportWhenTheLeaseExpiresBeforeCompletion() {
        run(2024, 7001, EARLY, "Original");
        var job = claimManualResults();
        var update = importer.prepare(leagues(2024, LATE, "Updated"), fixtures(2024, 7001, LATE, "Updated"));
        owner.update("""
                UPDATE lmuml.manual_season_sync_requests
                SET requested_at = statement_timestamp() - interval '12 minutes'
                """);

        assertThatThrownBy(() -> manualSync.completeImport(job, () -> {
            importer.importPrepared(update);
            importerSql.update("""
                    UPDATE lmuml.manual_season_sync_requests
                    SET started_at = statement_timestamp() - interval '11 minutes' WHERE request_id = ?
                    """, job.id());
        })).isInstanceOf(IllegalStateException.class).hasMessageContaining("claim expired");
        assertThat(catalogCapturedAt()).isEqualTo(EARLY);
        assertThat(manualState()).isEqualTo("RUNNING");
    }

    @Test
    void claimsOnlyRecentFinishedFixturesWithMissingDetailsAndLimitsRetries() {
        run(2024, 7001, EARLY, "Original");
        run(2025, 8000, LATE, "Another season");
        var at = Instant.parse("2026-11-24T22:00:00Z");
        var recentKickoff = at.minusSeconds(7_200);
        owner.update("UPDATE lmuml.matches SET kickoff_at = ?", recentKickoff.atOffset(ZoneOffset.UTC));
        fixtureDetails.importSample(details(LATE, new Event(1, null, 201L, GOAL, "Scorer", null, 7L, null),
                "Home keeper", 9, "Away keeper"));
        addAutomaticDetailMatch(7002, "FT", recentKickoff.minusSeconds(1));
        addAutomaticDetailMatch(7003, "AET", recentKickoff);
        addAutomaticDetailMatch(7004, "PEN", recentKickoff.plusSeconds(1));
        addAutomaticDetailMatch(7005, "1H", recentKickoff);
        addAutomaticDetailMatch(7006, "AWD", recentKickoff);
        addAutomaticDetailMatch(7007, "FT", at.minusSeconds(86_401));
        addAutomaticDetailMatch(7008, "FT", at.plusSeconds(1));

        assertThat(automaticDetails.claim(2, 2024, at)).containsExactly("7002", "7003", "7004");
        assertThat(automaticDetails.claim(2, 2024, at.plusSeconds(3_599))).containsExactly("7008");
        assertThat(automaticDetails.claim(2, 2024, at.plusSeconds(3_600)))
                .containsExactly("7002", "7003", "7004");
        assertThat(automaticDetails.claim(2, 2024, at.plusSeconds(7_200))).containsExactly("7008");
        assertThat(automaticDetails.claim(2, 2024, at.plusSeconds(10_800))).isEmpty();
    }

    @Test
    void considersOnlySupportedSectionsAndTreatsEmptyEventsAsSavedUntilParticipantsChange() {
        run(2024, 7001, EARLY, "Original");
        var at = Instant.parse("2026-11-24T22:00:00Z");
        owner.update("UPDATE lmuml.matches SET kickoff_at = ?", at.minusSeconds(7_200).atOffset(ZoneOffset.UTC));
        owner.update("""
                UPDATE lmuml.seasons SET coverage =
                    '{"fixtures":{"events":true,"lineups":false,"statistics_fixtures":false,"statistics_players":false}}'
                """);
        fixtureEvents.importSample(events(LATE));

        assertThat(automaticDetails.claim(2, 2024, at)).isEmpty();
        owner.update("UPDATE lmuml.match_event_snapshots SET home_team_id = away_team_id, away_team_id = home_team_id");
        assertThat(automaticDetails.claim(2, 2024, at)).containsExactly("7001");
    }

    private void addAutomaticDetailMatch(long providerId, String status, Instant kickoffAt) {
        owner.update("""
                INSERT INTO lmuml.matches (id, season_id, home_team_id, away_team_id, provider_status,
                    api_football_id, kickoff_at)
                SELECT gen_random_uuid(), season_id, home_team_id, away_team_id, ?, ?, ?
                FROM lmuml.matches WHERE api_football_id = 7001
                """, status, providerId, kickoffAt.atOffset(ZoneOffset.UTC));
    }

    @Test
    void normalizesMalformedCatalogLogosWithoutLosingTheOriginalResponse() {
        var fixture = fixtures(2024, 7001, EARLY, "Catalog");
        var raw = JSON.readTree(fixture.payload().toString().replace("https://example.test/home.png", "/logo.png"));
        importer.importSnapshots(leagues(2024, EARLY, "Catalog"), new ApiFootballSnapshot(FIXTURES, 2, 2024, EARLY, raw));
        assertThat(owner.queryForObject("SELECT logo_url FROM lmuml.teams WHERE api_football_id = 201", String.class))
                .isNull();
        assertThat(owner.queryForObject("SELECT logo_url FROM lmuml.teams WHERE api_football_id = 202", String.class))
                .isEqualTo("https://example.test/away.png");
        assertThat(owner.queryForObject("""
                SELECT payload #>> '{response,0,teams,home,logo}' FROM lmuml.api_football_snapshots
                WHERE endpoint = 'fixtures'
                """, String.class)).isEqualTo("/logo.png");
    }

    @Test
    void malformedOptionalEventsDoNotDiscardAnyResultsInAFullLiveBatch() {
        var ids = java.util.stream.LongStream.rangeClosed(7001, 7020).boxed().toList();
        for (long id : ids) run(2024, id, EARLY.plusSeconds(id - 7001), "Catalog");
        owner.update("INSERT INTO lmuml.active_season (singleton, season_id) SELECT true, id FROM lmuml.seasons");
        var season = proStore.activeSeason(LATE).orElseThrow();
        var client = new ApiFootballClient(RestClient.create(), JSON);
        var requested = String.join("-", ids.stream().map(Object::toString).toList());
        var results = String.join(",", ids.stream().map(id ->
                finishedFixture(id.intValue(), id == 7011 ? "\"events\":{}," : "")).toList());
        var payload = providerPayload("""
                {"get":"fixtures","parameters":{"ids":"%s"},"errors":[],"results":20,
                 "paging":{"current":1,"total":1},"response":[%s]}
                """.formatted(requested, results));

        assertThat(proFixtures.refresh(season, ids, LATE, payload, client)).isEqualTo(20);
        assertThat(owner.queryForObject("SELECT count(*) FROM lmuml.matches WHERE home_goals = 3",
                Integer.class)).isEqualTo(20);
    }

    @Test
    void oneOmittedAndOneInvalidFixtureDoNotDiscardTheOtherLiveResults() {
        var ids = java.util.stream.LongStream.rangeClosed(7001, 7020).boxed().toList();
        for (long id : ids) run(2024, id, EARLY.plusSeconds(id - 7001), "Catalog");
        owner.update("INSERT INTO lmuml.active_season (singleton, season_id) SELECT true, id FROM lmuml.seasons");
        var season = proStore.activeSeason(LATE).orElseThrow();
        var client = new ApiFootballClient(RestClient.create(), JSON,
                new FootballRequestJournal(importerSql.getDataSource(), true));
        var baseline = fixturesRevision();
        var requested = String.join("-", ids.stream().map(Object::toString).toList());
        var results = String.join(",", ids.stream().filter(id -> id != 7005).map(id -> {
            var fixture = finishedFixture(id.intValue(), "");
            return id == 7011 ? fixture.replace("\"goals\":{\"home\":3", "\"goals\":{\"home\":-1") : fixture;
        }).toList());
        var payload = providerPayload("""
                {"get":"fixtures","parameters":{"ids":"%s"},"errors":[],"results":19,
                 "paging":{"current":1,"total":1},"response":[%s]}
                """.formatted(requested, results));
        try {
            assertThat(proFixtures.refresh(season, ids, LATE, payload, client)).isEqualTo(18);
            assertThat(owner.queryForList("SELECT api_football_id FROM lmuml.matches WHERE home_goals <> 3 ORDER BY 1",
                    Long.class)).containsExactly(7005L, 7011L);
            assertThat(fixturesRevision()).isEqualTo(baseline + 1);
            assertThat(owner.queryForList("""
                    SELECT endpoint FROM lmuml.football_request_log WHERE outcome = 'IMPORT_ERROR'
                    """, String.class)).containsExactly("fixture_details", "fixture_details");
        } finally {
            owner.update("DELETE FROM lmuml.football_request_log");
        }
    }

    @Test
    void liveUpdateKeepsGoalsWhenOneTeamIsMissingFromLineupsAndReportsTheFailureOnce() {
        run(2024, 7001, EARLY, "Catalog");
        owner.update("INSERT INTO lmuml.active_season (singleton, season_id) SELECT true, id FROM lmuml.seasons");
        var season = proStore.activeSeason(LATE).orElseThrow();
        var client = new ApiFootballClient(RestClient.create(), JSON,
                new FootballRequestJournal(importerSql.getDataSource(), true));
        var sections = """
                "events":[{"time":{"elapsed":27},"team":{"id":201},"player":{"id":7,"name":"Scorer"},
                 "type":"Goal","detail":"Normal Goal"}],
                "lineups":[{"team":{"id":201},"formation":"4-3-3",
                 "startXI":[{"player":{"id":7,"name":"Scorer","number":9,"pos":"F"}}],"substitutes":[]}],
                "players":"invalid","goals":""";
        var payload = providerPayload(JSON.readTree(proResult(7001).json()).toString()
                .replace("\"goals\":", sections));
        try {
            assertThat(proFixtures.refresh(season, List.of(7001L), LATE, payload, client)).isOne();
            assertThat(owner.queryForObject("SELECT home_goals FROM lmuml.matches", Integer.class)).isEqualTo(3);
            assertThat(owner.queryForList("SELECT provider_player_id FROM lmuml.match_events", Long.class))
                    .containsExactly(7L);
            assertThat(owner.queryForList("""
                    SELECT endpoint FROM lmuml.football_request_log WHERE outcome = 'IMPORT_ERROR'
                    """, String.class)).containsExactly("fixture_details");
        } finally {
            owner.update("DELETE FROM lmuml.football_request_log");
        }
    }

    @Test
    void proUpdateSavesNewGoalAndPreservesPreviousStatisticsWhenMetricsAreMissing() {
        run(2024, 7001, EARLY, "Catalog");
        owner.update("INSERT INTO lmuml.active_season (singleton, season_id) SELECT true, id FROM lmuml.seasons");
        var season = proStore.activeSeason(LATE).orElseThrow();
        var client = new ApiFootballClient(RestClient.create(), JSON);
        var base = fixtures(2024, 7001, LATE, "Catalog").payload().toString()
                .replace("\"league\":\"2\",\"season\":\"2024\"", "\"id\":\"7001\"");
        var firstGoal = """
                {"time":{"elapsed":10},"team":{"id":201},"player":{"id":11,"name":"First Scorer"},
                 "type":"Goal","detail":"Normal Goal"}""";
        var nextGoal = """
                {"time":{"elapsed":80},"team":{"id":201},"player":{"id":12,"name":"Second Scorer"},
                 "type":"Goal","detail":"Normal Goal"}""";
        var details = """
                "events":[%s],"statistics":[
                    {"team":{"id":201},"statistics":[{"type":"Total Shots","value":%s}]},
                    {"team":{"id":202},"statistics":[{"type":"Total Shots","value":%s}]}],"goals":""";
        var first = base.replace("\"goals\":", details.formatted(firstGoal, 9, 3));
        var later = base.replace("\"home\":1,\"away\":1", "\"home\":2,\"away\":1")
                .replace("\"goals\":", details.formatted(firstGoal + "," + nextGoal, "null", "null"));

        assertThat(proFixtures.refresh(season, List.of(7001L), LATE, providerPayload(first), client)).isOne();
        assertThat(proFixtures.refresh(season, List.of(7001L), LATE.plusSeconds(60), providerPayload(later), client)).isOne();
        assertThat(owner.queryForObject("SELECT home_goals FROM lmuml.matches", Integer.class)).isEqualTo(2);
        assertThat(owner.queryForList("SELECT provider_player_id FROM lmuml.match_events ORDER BY position", Long.class))
                .containsExactly(11L, 12L);
        assertThat(statisticShotsBySide()).containsExactly(3, 9);
        assertThat(owner.queryForList("SELECT captured_at FROM lmuml.match_statistics", OffsetDateTime.class))
                .extracting(OffsetDateTime::toInstant).containsExactly(LATE, LATE);
    }

    @Test
    void importsAllFixtureDetailsAndPreservesUnavailableSectionsOnLaterCapture() {
        run(2024, 7001, EARLY, "Original");
        var goal = new Event(12, null, 201L, GOAL, "Scorer", null, 11L, null);
        var first = details(EARLY, goal, "Home keeper", 9, "Away keeper");
        var allSections = new ApiFootballFixtureDetailsImporter.ImportResult(
                List.of("events", "lineups", "statistics", "players"), List.of());

        assertThat(fixtureDetails.importSample(first)).isEqualTo(allSections);
        assertThat(fixtureDetails.importSample(first)).isEqualTo(allSections);
        assertThat(eventKinds()).containsExactly("GOAL");
        assertThat(lineupPlayers()).containsExactly("Home keeper", "Starter", "Substitute", "Visiting keeper");
        assertThat(statisticShotsBySide()).containsExactly(3, 9);
        assertThat(statisticPlayers()).containsExactly("Home keeper", "Second home player", "Away keeper");

        var statisticsOnly = new ApiFootballFixtureDetailsSample(7001, 201, 202,
                Optional.empty(), Optional.empty(), Optional.of(statistics(7001, LATE, 202, 15, 5)), Optional.empty());
        assertThat(fixtureDetails.importSample(statisticsOnly)).isEqualTo(
                new ApiFootballFixtureDetailsImporter.ImportResult(List.of("statistics"),
                        List.of("events", "lineups", "players")));
        assertThat(eventKinds()).containsExactly("GOAL");
        assertThat(lineupPlayers()).containsExactly("Home keeper", "Starter", "Substitute", "Visiting keeper");
        assertThat(statisticShotsBySide()).containsExactly(5, 15);
        assertThat(statisticPlayers()).containsExactly("Home keeper", "Second home player", "Away keeper");
    }

    @Test
    void importsTheWholeFixtureDetailsBatchOrRollsItBack() {
        run(2024, 7001, EARLY, "First");
        run(2025, 7002, EARLY, "Second");
        var goal = new Event(12, null, 201L, GOAL, "Scorer", null, 11L, null);
        var first = details(LATE, goal, "Home keeper", 9, "Away keeper");
        var secondStatistics = statistics(7002, LATE, 202, 14, 8);
        var invalid = new ApiFootballFixtureDetailsSample(7002, 202, 201,
                Optional.empty(), Optional.empty(), Optional.of(secondStatistics), Optional.empty());

        assertThatThrownBy(() -> fixtureDetails.importBatch(List.of(invalid, first)))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("do not match the catalog fixture");
        assertThat(eventKinds()).isEmpty();
        assertThat(lineupPlayers()).isEmpty();
        assertThat(statisticShotsBySide()).isEmpty();
        assertThat(statisticPlayers()).isEmpty();

        var second = new ApiFootballFixtureDetailsSample(7002, 201, 202,
                Optional.empty(), Optional.empty(), Optional.of(secondStatistics), Optional.empty());
        var imported = fixtureDetails.importBatch(List.of(second, first));
        assertThat(imported).extracting(ApiFootballFixtureDetailsImporter.ImportedFixture::fixtureId)
                .containsExactly(7001L, 7002L);
        assertThat(imported.getLast().result().imported()).containsExactly("statistics");
        assertThat(statisticShotsBySide()).containsExactlyInAnyOrder(3, 9, 8, 14);
        assertThat(fixtureDetails.importBatch(List.of(first, second))).isEqualTo(imported);
    }

    @Test
    void rollsBackEarlierFixtureDetailUpdatesWhenTheLastSectionFails() {
        run(2024, 7001, EARLY, "Original");
        var goal = new Event(12, null, 201L, GOAL, "Scorer", null, 11L, null);
        var first = details(EARLY, goal, "Home keeper", 9, "Away keeper");
        fixtureDetails.importSample(first);

        var card = new Event(18, null, 202L, RED_CARD, "Booked", null, null, null);
        // The final section writes its home players before the away name exceeds the database constraint.
        var invalid = details(LATE, card, "Replacement keeper", 15, "x".repeat(201));
        assertThatThrownBy(() -> fixtureDetails.importSample(invalid))
                .isInstanceOf(DataIntegrityViolationException.class);
        assertThat(eventKinds()).containsExactly("GOAL");
        assertThat(lineupPlayers()).containsExactly("Home keeper", "Starter", "Substitute", "Visiting keeper");
        assertThat(statisticShotsBySide()).containsExactly(3, 9);
        assertThat(statisticPlayers()).containsExactly("Home keeper", "Second home player", "Away keeper");
        // The original capture must still pass every section's freshness check.
        assertThat(fixtureDetails.importSample(first).imported()).containsExactly("events", "lineups", "statistics", "players");

        var corrected = details(LATE, card, "Replacement keeper", 15, "New away keeper");
        assertThat(fixtureDetails.importSample(corrected).imported()).containsExactly("events", "lineups", "statistics", "players");
        assertThat(eventKinds()).containsExactly("RED_CARD");
        assertThat(lineupPlayers()).containsExactly("Replacement keeper", "Starter", "Substitute", "Visiting keeper");
        assertThat(statisticShotsBySide()).containsExactly(3, 15);
        assertThat(statisticPlayers()).containsExactly("Replacement keeper", "Second home player", "New away keeper");
    }

    @Test
    void importsFixtureDetailsWhileAPredictionForTheSameMatchIsBeingSaved() {
        run(2024, 7001, EARLY, "Original");
        var source = new DriverManagerDataSource(POSTGRES.getJdbcUrl(), "lmuml_importer_test", "test-only-importer-password");
        var impatient = new Properties();
        impatient.setProperty("options", "-c lock_timeout=1s");
        source.setConnectionProperties(impatient);
        var concurrent = new ApiFootballFixtureDetailsImporter(source, new JdbcTransactionManager(source));
        var goal = new Event(12, null, 201L, GOAL, "Scorer", null, 11L, null);
        var sample = details(EARLY, goal, "Home keeper", 9, "Away keeper");
        var otherSession = new TransactionTemplate(new JdbcTransactionManager(owner.getDataSource()));

        otherSession.executeWithoutResult(uncommitted -> {
            uncommitted.setRollbackOnly();
            var player = UUID.randomUUID();
            owner.update("""
                    INSERT INTO lmuml.players (id, email, display_name, password_hash)
                    VALUES (?, 'saving@example.test', 'Saving player', repeat('0', 96))
                    """, player);
            // The history row references the match, as in every saved prediction.
            owner.update("""
                    INSERT INTO lmuml.prediction_changes (player_id, match_id, home_team_id, away_team_id,
                        home_goals, away_goals, revision, action, recorded_at)
                    SELECT ?, id, home_team_id, away_team_id, 2, 1, gen_random_uuid(), 'SAVED', now() FROM lmuml.matches
                    """, player);
            assertThat(concurrent.importSample(sample).imported())
                    .containsExactly("events", "lineups", "statistics", "players");
        });
        otherSession.executeWithoutResult(uncommitted -> {
            uncommitted.setRollbackOnly();
            owner.update("UPDATE lmuml.matches SET away_team_id = away_team_id");
            assertThatThrownBy(() -> concurrent.importSample(sample))
                    .isInstanceOf(DataAccessException.class).hasMessageContaining("lock timeout");
        });
    }

    @Test
    void rejectsFixtureDetailsWithReversedParticipantsBeforeWritingAnySection() {
        run(2024, 7001, EARLY, "Original");
        var goal = new Event(12, null, 201L, GOAL, "Scorer", null, 11L, null);
        var sample = details(EARLY, goal, "Home keeper", 9, "Away keeper");
        var reversed = new ApiFootballFixtureDetailsSample(7001, 202, 201,
                sample.events(), sample.lineups(), sample.statistics(), sample.players());

        assertThatThrownBy(() -> fixtureDetails.importSample(reversed))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("do not match the catalog fixture");
        assertThat(eventKinds()).isEmpty();
        assertThat(lineupPlayers()).isEmpty();
        assertThat(statisticShotsBySide()).isEmpty();
        assertThat(statisticPlayers()).isEmpty();
    }

    @Test
    void importsProviderRankAndFormAndKeepsTheStoredTableWhenLaterInputIsInvalid() {
        run(2024, 7001, EARLY, "Original");
        assertThat(standings.importSnapshot(standings(EARLY, 202))).isEqualTo(2);
        assertThat(standings.importSnapshot(standings(EARLY, 202))).isEqualTo(2);
        assertThat(owner.queryForMap("""
                SELECT team.api_football_id, standing.position, standing.points, standing.form
                FROM lmuml.season_standings standing JOIN lmuml.teams team ON team.id = standing.team_id
                WHERE standing.position = 1
                """)).containsEntry("api_football_id", 202L).containsEntry("position", 1)
                .containsEntry("points", 3).containsEntry("form", "W");

        assertThatThrownBy(() -> standings.importSnapshot(standings(LATE, 999)))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> standings.importSnapshot(standings(EARLY.minusSeconds(1), 202)))
                .isInstanceOf(IllegalStateException.class);
        assertThat(owner.queryForObject("SELECT count(*) FROM lmuml.season_standings", Integer.class)).isEqualTo(2);
        assertThat(owner.queryForObject("""
                SELECT payload->>'future_root' FROM lmuml.api_football_snapshots WHERE endpoint='standings'
                """, String.class)).isEqualTo("preserved");
        // Replaying the original would fail if the newer invalid snapshot had been committed.
        assertThat(standings.importSnapshot(standings(EARLY, 202))).isEqualTo(2);
        assertThat(standings.importSnapshot(standings(LATE, 201))).isEqualTo(2);
        assertThat(owner.queryForList("""
                SELECT team.api_football_id, standing.position, standing.captured_at
                FROM lmuml.season_standings_history standing JOIN lmuml.teams team ON team.id = standing.team_id
                WHERE standing.position = 1 ORDER BY standing.captured_at
                """)).hasSize(2).satisfiesExactly(
                previous -> assertThat(previous).containsEntry("api_football_id", 202L)
                        .containsEntry("captured_at", java.sql.Timestamp.from(EARLY)),
                current -> assertThat(current).containsEntry("api_football_id", 201L)
                        .containsEntry("captured_at", java.sql.Timestamp.from(LATE)));
        assertThat(owner.queryForObject("SELECT count(*) FROM lmuml.season_standings_history", Integer.class))
                .isEqualTo(4);
        assertThatThrownBy(() -> importerSql.update("DELETE FROM lmuml.season_standings_history"))
                .isInstanceOf(DataAccessException.class);
    }

    @Test
    void mapsTeamIdsToSidesAndKeepsBothRowsWhenAStatisticsUpdateIsRejected() {
        var first = statistics(7001, EARLY, 202, 9, 3);
        assertThatThrownBy(() -> fixtureStatistics.importSample(first))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("Import this fixture");

        run(2024, 7001, EARLY, "Original");
        fixtureStatistics.importSample(first);
        fixtureStatistics.importSample(first);
        assertThat(statisticShotsBySide()).containsExactly(3, 9);

        assertThatThrownBy(() -> fixtureStatistics.importSample(statistics(7001, LATE, 999, 15, 5)))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("do not match");
        assertThatThrownBy(() -> fixtureStatistics.importSample(statistics(7001, EARLY, 202, 9, 5)))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("conflicting");
        assertThat(statisticShotsBySide()).containsExactly(3, 9);

        fixtureStatistics.importSample(statistics(7001, LATE, 202, 15, 5));
        assertThatThrownBy(() -> fixtureStatistics.importSample(first))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("Newer");
        assertThat(statisticShotsBySide()).containsExactly(5, 15);
    }

    @Test
    void acceptsAnEarlierStatisticsCaptureForTheCorrectedPairing() {
        run(2024, 7001, EARLY, "Original");
        fixtureStatistics.importSample(statistics(7001, LATE, 202, 9, 3));

        Instant correction = LATE.plusSeconds(1);
        importer.importSnapshots(leagues(2024, correction, "Corrected"),
                fixtures(2024, 7001, correction, "Corrected", 203));

        assertThatThrownBy(() -> fixtureStatistics.importSample(statistics(7001, correction, 202, 15, 5)))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("do not match");
        fixtureStatistics.importSample(statistics(7001, EARLY, 203, 15, 5));
        assertThat(statisticShotsBySide()).containsExactly(5, 15);
        assertThat(owner.queryForList("""
                SELECT team.api_football_id FROM lmuml.match_statistics stats
                JOIN lmuml.teams team ON team.id = stats.team_id ORDER BY stats.side
                """, Long.class)).containsExactly(203L, 201L);
        assertThatThrownBy(() -> fixtureStatistics.importSample(statistics(7001, EARLY.minusSeconds(1), 203, 1, 2)))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("Newer");
    }

    @Test
    void replacesTheTimelineAtomicallyAndDistinguishesAnEmptyCapture() {
        var goal = new Event(12, null, 201L, GOAL, "Scorer", "Assist", 11L, 12L);
        var card = new Event(14, null, 202L, YELLOW_CARD, "Booked", null, null, null);
        var first = events(EARLY, card, goal);
        assertThatThrownBy(() -> fixtureEvents.importSample(first))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("Import this fixture");

        run(2024, 7001, EARLY, "Original");
        fixtureEvents.importSample(first);
        owner.update("UPDATE lmuml.match_events SET provider_player_id = NULL, related_provider_player_id = NULL");
        var renamedGoal = new Event(12, null, 201L, GOAL, "Different scorer", "Assist", 11L, 12L);
        assertThatThrownBy(() -> fixtureEvents.importSample(events(EARLY, renamedGoal, card)))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("conflicting");
        assertThat(owner.queryForObject("SELECT provider_player_id FROM lmuml.match_events WHERE position = 0",
                Long.class)).isNull();

        fixtureEvents.importSample(first);
        fixtureEvents.importSample(first);
        assertThat(owner.queryForList("SELECT provider_player_id FROM lmuml.match_events ORDER BY position", Long.class))
                .containsExactly(11L, null);
        assertThat(owner.queryForList("SELECT related_provider_player_id FROM lmuml.match_events ORDER BY position", Long.class))
                .containsExactly(12L, null);
        var differentAssistId = new Event(12, null, 201L, GOAL, "Scorer", "Assist", 11L, 13L);
        assertThatThrownBy(() -> fixtureEvents.importSample(events(EARLY, differentAssistId, card)))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("conflicting");
        var missingScorerId = new Event(12, null, 201L, GOAL, "Scorer", "Assist", null, 12L);
        assertThatThrownBy(() -> fixtureEvents.importSample(events(EARLY, missingScorerId, card)))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("conflicting");
        assertThat(owner.queryForList("SELECT side FROM lmuml.match_events ORDER BY position", String.class))
                .containsExactly("HOME", "AWAY");
        assertThat(eventKinds()).containsExactly("GOAL", "YELLOW_CARD");

        assertThatThrownBy(() -> fixtureEvents.importSample(events(EARLY, goal)))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("conflicting");
        assertThatThrownBy(() -> fixtureEvents.importSample(events(EARLY.minusSeconds(1), goal, card)))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("Newer");
        var unrelated = new Event(18, null, 999L, GOAL, "Unknown", null, null, null);
        assertThatThrownBy(() -> fixtureEvents.importSample(events(LATE, goal, unrelated)))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("does not match");
        // Force a persistence failure after the snapshot and first event were written.
        var invalid = new Event(20, null, 202L, RED_CARD, "a".repeat(201), null, null, null);
        assertThatThrownBy(() -> fixtureEvents.importSample(events(LATE, goal, invalid)))
                .isInstanceOf(DataIntegrityViolationException.class);
        assertThat(eventKinds()).containsExactly("GOAL", "YELLOW_CARD");
        fixtureEvents.importSample(first);

        fixtureEvents.importSample(events(LATE));
        fixtureEvents.importSample(events(LATE));
        assertThat(eventKinds()).isEmpty();
        assertThat(owner.queryForObject("SELECT count(*) FROM lmuml.match_event_snapshots", Integer.class)).isOne();
    }

    @Test
    void capturesTheCorrectedPairingAndRejectsEventsFromTheFormerTeam() {
        run(2024, 7001, EARLY, "Original");
        var originalCard = new Event(14, null, 202L, YELLOW_CARD, "Booked", null, null, null);
        fixtureEvents.importSample(events(LATE, originalCard));
        Instant correction = LATE.plusSeconds(1);
        importer.importSnapshots(leagues(2024, correction, "Corrected"),
                fixtures(2024, 7001, correction, "Corrected", 203));
        assertThatThrownBy(() -> fixtureEvents.importSample(events(correction, originalCard)))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("does not match");

        var correctedCard = new Event(14, null, 203L, RED_CARD, "Booked", null, null, null);
        fixtureEvents.importSample(events(EARLY, correctedCard));
        assertThat(eventKinds()).containsExactly("RED_CARD");
        assertThat(owner.queryForObject("""
                SELECT team.api_football_id FROM lmuml.match_event_snapshots snapshot
                JOIN lmuml.teams team ON team.id = snapshot.away_team_id
                """, Long.class)).isEqualTo(203L);
    }

    @Test
    void replacesBothLineupsAsAUnitWhenAFixtureRosterChanges() {
        var first = lineups(EARLY, 202, "Goalkeeper", "Visiting keeper");
        assertThatThrownBy(() -> fixtureLineups.importSample(first))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("Import this fixture");

        run(2024, 7001, EARLY, "Original");
        fixtureLineups.importSample(first);
        owner.update("UPDATE lmuml.match_lineup_players SET provider_player_id = NULL");
        assertThatThrownBy(() -> fixtureLineups.importSample(lineups(EARLY, 202, "Changed", "Visiting keeper")))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("conflicting");
        assertThat(owner.queryForObject("SELECT count(provider_player_id) FROM lmuml.match_lineup_players",
                Integer.class)).isZero();

        fixtureLineups.importSample(first);
        fixtureLineups.importSample(first);
        assertThat(owner.queryForList("""
                SELECT provider_player_id FROM lmuml.match_lineup_players
                ORDER BY side DESC, starter DESC, position_index
                """, Long.class)).containsExactly(11L, 12L, null, 31L);
        owner.update("UPDATE lmuml.match_lineup_players SET provider_player_id = 99 WHERE player_name = 'Starter'");
        assertThatThrownBy(() -> fixtureLineups.importSample(first))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("conflicting");
        owner.update("UPDATE lmuml.match_lineup_players SET provider_player_id = 12 WHERE player_name = 'Starter'");
        assertThat(lineupPlayers()).containsExactly("Goalkeeper", "Starter", "Substitute", "Visiting keeper");
        assertThat(owner.queryForList("""
                SELECT team.api_football_id FROM lmuml.match_lineups lineup
                JOIN lmuml.teams team ON team.id = lineup.team_id ORDER BY lineup.side DESC
                """, Long.class)).containsExactly(201L, 202L);

        var sameTime = lineups(EARLY, 202, "Changed", "Visiting keeper");
        assertThatThrownBy(() -> fixtureLineups.importSample(sameTime))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("conflicting");
        assertThatThrownBy(() -> fixtureLineups.importSample(lineups(LATE, 999, "Changed", "Visiting keeper")))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("do not match");
        // Trigger a database rejection after both lineup headers and the home roster are replaced.
        assertThatThrownBy(() -> fixtureLineups.importSample(lineups(LATE, 202, "Changed", "x".repeat(201))))
                .isInstanceOf(DataIntegrityViolationException.class);
        assertThat(lineupPlayers()).containsExactly("Goalkeeper", "Starter", "Substitute", "Visiting keeper");
        fixtureLineups.importSample(first);

        var newHome = new TeamLineup(201, "3-4-3", null, List.of(keeper("New goalkeeper")), List.of());
        fixtureLineups.importSample(new ApiFootballFixtureLineupsSample(7001, LATE,
                List.of(first.teams().getFirst(), newHome)));
        assertThat(lineupPlayers()).containsExactly("New goalkeeper", "Visiting keeper");
        assertThatThrownBy(() -> fixtureLineups.importSample(first))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("Newer");
    }

    @Test
    void attachesCoachIdentityToALegacyLineupReplayWithoutOverwritingTheCoachProfile() {
        run(2024, 7001, EARLY, "Catalog");
        var old = lineups(EARLY, 202, "Goalkeeper", "Visiting keeper");
        fixtureLineups.importSample(old);

        var home = old.teams().getLast();
        var observed = new TeamLineup(home.teamId(), home.formation(), home.coachName(), 801L,
                "https://media.api-sports.io/football/coachs/801.png", home.starters(), home.substitutes());
        var enriched = new ApiFootballFixtureLineupsSample(7001, EARLY, List.of(old.teams().getFirst(), observed));
        var details = new ApiFootballFixtureDetailsSample(7001, 201, 202, Optional.empty(), Optional.of(enriched),
                Optional.empty(), Optional.empty());
        fixtureDetails.importBatch(List.of(details));
        assertThat(owner.queryForObject("""
                SELECT lineup.coach_provider_id FROM lmuml.match_lineups lineup WHERE lineup.side = 'HOME'
                """, Long.class)).isEqualTo(801L);
        assertThat(owner.queryForObject("""
                SELECT photo_url FROM lmuml.football_coaches WHERE api_football_id = 801
                """, String.class)).isEqualTo(observed.coachPhotoUrl());

        owner.update("""
                UPDATE lmuml.football_coaches
                SET name = 'Full Coach Name', photo_url = 'https://media.api-sports.io/profile.png',
                    profile_captured_at = ?
                WHERE api_football_id = 801
                """, LATE.atOffset(ZoneOffset.UTC));
        fixtureLineups.importSample(new ApiFootballFixtureLineupsSample(7001, LATE,
                List.of(old.teams().getFirst(), observed)));
        assertThat(owner.queryForMap("""
                SELECT name, photo_url FROM lmuml.football_coaches WHERE api_football_id = 801
                """)).containsEntry("name", "Full Coach Name")
                .containsEntry("photo_url", "https://media.api-sports.io/profile.png");
        assertThatThrownBy(() -> fixtureLineups.importSample(new ApiFootballFixtureLineupsSample(7001, LATE, List.of(
                old.teams().getFirst(), new TeamLineup(home.teamId(), home.formation(), home.coachName(), 802L,
                        observed.coachPhotoUrl(), home.starters(), home.substitutes())))))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("conflicting");
    }

    @Test
    void acceptsAnEarlierLineupCaptureForTheCorrectedPairing() {
        run(2024, 7001, EARLY, "Original");
        fixtureLineups.importSample(lineups(LATE, 202, "Original", "Former opponent"));

        Instant correction = LATE.plusSeconds(1);
        importer.importSnapshots(leagues(2024, correction, "Corrected"),
                fixtures(2024, 7001, correction, "Corrected", 203));
        assertThatThrownBy(() -> fixtureLineups.importSample(lineups(correction, 202, "Original", "Former opponent")))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("do not match");
        fixtureLineups.importSample(lineups(EARLY, 203, "New goalkeeper", "Corrected opponent"));
        assertThat(lineupPlayers()).containsExactly("New goalkeeper", "Starter", "Substitute", "Corrected opponent");
        assertThat(owner.queryForObject("""
                SELECT team.api_football_id FROM lmuml.match_lineups lineup
                JOIN lmuml.teams team ON team.id = lineup.team_id WHERE lineup.side = 'AWAY'
                """, Long.class)).isEqualTo(203L);
    }

    @Test
    void replacesBothPlayerListsAtomicallyAndRejectsConflictingOrOlderSamples() {
        var first = playerStatistics(EARLY, 202, "Home keeper", "Away keeper");
        assertThatThrownBy(() -> fixturePlayers.importSample(first))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("Import this fixture");

        run(2024, 7001, EARLY, "Original");
        fixturePlayers.importSample(first);
        fixturePlayers.importSample(first);
        assertThat(statisticPlayers()).containsExactly("Home keeper", "Second home player", "Away keeper");
        assertThat(owner.queryForMap("""
                SELECT minutes, rating, goals, assists, shots_total, shots_on_target, passes_total, key_passes, tackles, saves
                FROM lmuml.match_player_statistics WHERE side = 'HOME' AND position_index = 0
                """)).containsEntry("minutes", 90).containsEntry("rating", new BigDecimal("7.20"))
                .containsEntry("goals", 0).containsEntry("assists", null).containsEntry("shots_total", null)
                .containsEntry("shots_on_target", null).containsEntry("passes_total", 16)
                .containsEntry("key_passes", 0).containsEntry("tackles", null).containsEntry("saves", 4);

        assertThatThrownBy(() -> fixturePlayers.importSample(playerStatistics(EARLY, 202, "Changed", "Away keeper")))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("conflicting");
        // The away row fails after the snapshot and home rows have been written.
        assertThatThrownBy(() -> fixturePlayers.importSample(playerStatistics(LATE, 202, "Changed", "x".repeat(201))))
                .isInstanceOf(DataIntegrityViolationException.class);
        assertThat(statisticPlayers()).containsExactly("Home keeper", "Second home player", "Away keeper");
        fixturePlayers.importSample(first);

        var shorterHome = new TeamPlayers(201, List.of(keeperStatistics(18, "Replacement")));
        fixturePlayers.importSample(new ApiFootballFixturePlayersSample(7001, LATE,
                List.of(first.teams().getFirst(), shorterHome)));
        assertThat(statisticPlayers()).containsExactly("Replacement", "Away keeper");
        assertThatThrownBy(() -> fixturePlayers.importSample(first))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("Newer");
    }

    @Test
    void storesStatisticsForCorrectedParticipantsWithoutReusingTheFormerTeams() {
        run(2024, 7001, EARLY, "Original");
        fixturePlayers.importSample(playerStatistics(LATE, 202, "Original keeper", "Former opponent"));

        Instant correction = LATE.plusSeconds(1);
        importer.importSnapshots(leagues(2024, correction, "Corrected"),
                fixtures(2024, 7001, correction, "Corrected", 203));
        assertThatThrownBy(() -> fixturePlayers.importSample(playerStatistics(correction, 202, "Home", "Away")))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("do not match");
        fixturePlayers.importSample(playerStatistics(EARLY, 203, "New keeper", "Corrected opponent"));
        assertThat(statisticPlayers()).containsExactly("New keeper", "Second home player", "Corrected opponent");
        assertThat(owner.queryForObject("""
                SELECT team.api_football_id FROM lmuml.match_player_stat_snapshots snapshot
                JOIN lmuml.teams team ON team.id = snapshot.away_team_id
                """, Long.class)).isEqualTo(203L);
    }

    @Test
    void importsMetadataAndSnapshotsUsingRestrictedRoleAndPreservesIdentityOnReplay() {
        var result = run(2024, 7001, EARLY, "Original");
        assertThat(result).isEqualTo(new ApiFootballCatalogImporter.ImportResult(1, 1, 2, 1, 0));
        var ids = identities();
        run(2024, 7001, EARLY, "Original");
        assertThat(identities()).isEqualTo(ids);
        assertCounts(1, 1, 2, 1, 2);
        assertThat(owner.queryForMap("SELECT fulltime_home, fulltime_away, extratime_home, extratime_away, home_winner, venue_api_football_id, venue_name FROM lmuml.matches"))
                .containsEntry("fulltime_home", 1).containsEntry("fulltime_away", 0)
                .containsEntry("extratime_home", 0).containsEntry("extratime_away", 1)
                .containsEntry("home_winner", true).containsEntry("venue_api_football_id", null)
                .containsEntry("venue_name", "Example Ground");
        assertThat(owner.queryForObject("SELECT coverage->>'future_flag' FROM lmuml.seasons", String.class)).isEqualTo("true");
        assertThat(owner.queryForObject("SELECT count(*) FROM lmuml.teams WHERE logo_url IS NOT NULL", Integer.class)).isEqualTo(2);
        assertThat(owner.queryForObject("SELECT payload->>'future_root' FROM lmuml.api_football_snapshots WHERE endpoint='fixtures'", String.class))
                .isEqualTo("preserved");
    }

    @Test
    void updatesNewerInputWithoutChangingUuidsAndRejectsOlderBundles() {
        run(2024, 7001, EARLY, "Original");
        var ids = identities();
        run(2024, 7001, LATE, "Updated");
        assertThat(identities()).isEqualTo(ids);
        assertThat(owner.queryForObject("SELECT name FROM lmuml.teams WHERE api_football_id=201", String.class)).isEqualTo("Updated home");
        assertThatThrownBy(() -> run(2024, 7001, EARLY, "Original")).isInstanceOf(IllegalStateException.class);
        assertThat(owner.queryForObject("SELECT name FROM lmuml.teams WHERE api_football_id=201", String.class)).isEqualTo("Updated home");
        assertCounts(1, 1, 2, 1, 2);
    }

    @Test
    void invalidTypedDataDoesNotWriteAnything() {
        var valid = fixtures(2024, 7001, EARLY, "Original");
        String invalid = valid.payload().toString().replace("\"id\":201", "\"id\":0");
        var malformed = new ApiFootballSnapshot(FIXTURES, 2, 2024, EARLY, JSON.readTree(invalid));
        assertThatThrownBy(() -> importer.importSnapshots(leagues(2024, EARLY, "Original"), malformed))
                .isInstanceOf(IllegalArgumentException.class);
        assertCounts(0, 0, 0, 0, 0);
    }

    @Test
    void fixtureSeasonConflictRollsBackEntireNewSeasonAndBothSnapshots() {
        run(2025, 7001, EARLY, "Original");
        var before = identities();
        assertThatThrownBy(() -> run(2024, 7001, LATE, "Conflicting"))
                .isInstanceOf(IllegalStateException.class);
        assertThat(identities()).isEqualTo(before);
        assertThat(owner.queryForObject("SELECT count(*) FROM lmuml.api_football_snapshots WHERE season=2024", Integer.class)).isZero();
        assertThat(owner.queryForObject("SELECT name FROM lmuml.teams WHERE api_football_id=201", String.class)).isEqualTo("Original home");
        assertCounts(1, 1, 2, 1, 2);
    }

    @Test
    void olderOtherSeasonDoesNotRegressSharedCompetitionAndTeamMetadata() {
        run(2025, 7001, LATE, "Newer");
        run(2024, 7002, EARLY, "Older");
        assertCounts(1, 2, 2, 2, 4);
        assertThat(owner.queryForObject("SELECT name FROM lmuml.competitions", String.class)).isEqualTo("Newer cup");
        assertThat(owner.queryForObject("SELECT name FROM lmuml.teams WHERE api_football_id=201", String.class)).isEqualTo("Newer home");
    }

    @Test
    void emptyFixtureResponseDoesNotDeletePreviouslyImportedMatches() {
        run(2024, 7001, EARLY, "Original");
        var raw = JSON.readTree("""
                {"get":"fixtures","parameters":{"league":"2","season":"2024"},"errors":[],
                 "results":0,"paging":{"current":1,"total":1},"response":[]}
                """);
        assertThatThrownBy(() -> importer.importSnapshots(leagues(2024, LATE, "Original"),
                new ApiFootballSnapshot(FIXTURES, 2, 2024, LATE, raw))).isInstanceOf(IllegalStateException.class);
        assertThat(catalogCapturedAt()).isEqualTo(EARLY);
        assertCounts(1, 1, 2, 1, 2);
    }

    @Test
    void importerCannotDeleteChangeSchemaOrReadMigrationHistory() {
        for (String sql : new String[] {"DELETE FROM lmuml.teams", "TRUNCATE lmuml.matches",
                "CREATE TABLE lmuml.forbidden (id INTEGER)", "SELECT * FROM lmuml.flyway_schema_history"}) {
            assertThatThrownBy(() -> importerSql.execute(sql)).isInstanceOf(DataAccessException.class);
        }
    }

    private ApiFootballCatalogImporter.ImportResult run(int year, long match, Instant time, String label) {
        return importer.importSnapshots(leagues(year, time, label), fixtures(year, match, time, label));
    }

    @Test
    void fillsMissingEventsWithoutChangingScoresAndSkipsRecentlyAttemptedFixtures() {
        assertThatThrownBy(() -> new Event(-5, null, 201L, GOAL, "Scorer", null, 7L, null))
                .isInstanceOf(IllegalArgumentException.class);
        run(2024, 7001, EARLY, "Catalog");
        owner.update("UPDATE lmuml.matches SET kickoff_at = now() - interval '1 day'");
        owner.update("UPDATE lmuml.seasons SET coverage = '{\"fixtures\":{\"events\":true,\"lineups\":true}}'");
        var source = importerSql.getDataSource();
        var client = org.mockito.Mockito.mock(ApiFootballClient.class);
        var body = JSON.readTree(proResult(7001).json()).toString()
                .replace("\"goals\":", """
                        "events":[{"time":{"elapsed":-5,"extra":null},"team":{"id":202},
                         "player":{"id":8,"name":"Defender"},"type":"Card","detail":"Yellow Card"},
                         {"time":{"elapsed":27,"extra":null},"team":{"id":201},
                         "player":{"id":7,"name":"Scorer"},"type":"Goal","detail":"Normal Goal"}],"goals":
                        """);
        org.mockito.Mockito.when(client.fetchFixtureDetails(7001L)).thenReturn(providerPayload(body));
        var job = claimManual("DETAILS");
        new FixtureBackfill(source, new JdbcTransactionManager(source)).run(job, manualSync, client, JSON);
        org.mockito.Mockito.verify(client).fetchFixtureDetails(7001L);
        assertThat(owner.queryForList("SELECT minute FROM lmuml.match_events ORDER BY position", Integer.class))
                .containsExactly(-5, 27);
        assertThat(owner.queryForObject("SELECT home_goals FROM lmuml.matches", Integer.class)).isOne();
        assertThat(owner.queryForObject("SELECT count(*) FROM lmuml.fixture_backfill_candidates", Integer.class)).isZero();
        owner.update("UPDATE lmuml.fixture_backfill_attempts SET attempted_at = now() - interval '25 hours'");
        assertThat(owner.queryForObject("SELECT count(*) FROM lmuml.fixture_backfill_candidates", Integer.class)).isOne();
    }

    @Test
    void importsUsableReportsFromABackfillBatchAndPostponesTheUnusableOnes() {
        run(2024, 7001, EARLY, "Catalog");
        run(2024, 7002, EARLY.plusSeconds(1), "Catalog");
        run(2024, 7003, EARLY.plusSeconds(2), "Catalog");
        owner.update("UPDATE lmuml.matches SET kickoff_at = now() - interval '1 day'");
        owner.update("UPDATE lmuml.seasons SET coverage = '{\"fixtures\":{\"events\":true}}'");
        var source = importerSql.getDataSource();
        var proQuota = new ApiFootballResponse.Quota(7500, 7499, null, null);
        new FootballRequestJournal(source, true).track("fixtures", uri -> uri.queryParam("id", 7001),
                () -> new ApiFootballPayload(proResult(7001).json(), proResult(7001).envelope(), proQuota));

        var goal = """
                "events":[{"time":{"elapsed":27,"extra":null},"team":{"id":201},
                 "player":{"id":7,"name":"Scorer"},"type":"Goal","detail":"Normal Goal"}],""";
        var lineupsOfOneTeam = """
                "lineups":[{"team":{"id":201},"formation":"4-3-3",
                 "startXI":[{"player":{"id":7,"name":"Scorer","number":9,"pos":"F","grid":null}}],"substitutes":[]}],""";
        var reportForOtherTeams = finishedFixture(7003, goal).replace("\"id\":202", "\"id\":203");
        var body = """
                {"get":"fixtures","parameters":{"ids":"7001-7002-7003"},"errors":[],"results":3,
                 "paging":{"current":1,"total":1},"response":[%s,%s,%s]}
                """.formatted(finishedFixture(7001, goal + lineupsOfOneTeam), finishedFixture(7002, goal),
                reportForOtherTeams);
        var client = org.mockito.Mockito.mock(ApiFootballClient.class);
        org.mockito.Mockito.when(client.fetchFixtureDetails(List.of(7001L, 7002L, 7003L)))
                .thenReturn(providerPayload(body));
        new FixtureBackfill(source, new JdbcTransactionManager(source)).run(claimManual("DETAILS"), manualSync, client, JSON);

        assertThat(manualState()).isEqualTo("SUCCEEDED");
        assertThat(owner.queryForList("""
                SELECT m.api_football_id FROM lmuml.match_events e JOIN lmuml.matches m ON m.id = e.match_id
                """, Long.class)).containsExactly(7002L);
        org.mockito.Mockito.verify(client, org.mockito.Mockito.times(2)).recordImportError("details");
        var candidates = "SELECT api_football_id FROM lmuml.fixture_backfill_candidates";
        assertThat(owner.queryForList(candidates, Long.class)).isEmpty();
        owner.update("UPDATE lmuml.fixture_backfill_attempts SET attempted_at = now() - interval '25 hours'");
        assertThat(owner.queryForList(candidates, Long.class)).containsExactlyInAnyOrder(7001L, 7003L);
        owner.update("DELETE FROM lmuml.football_request_log");
    }

    private String finishedFixture(int fixture, String sections) {
        return JSON.readTree(proResult(fixture).json()).path("response").get(0).toString()
                .replace("\"goals\":{\"home\":3", sections + "\"goals\":{\"home\":3");
    }

    @Test
    void recordsProRetriesAndAccountQuotaWithoutTheRequestParameters() {
        var journal = new FootballRequestJournal(importerSql.getDataSource(), true);
        var quota = new ApiFootballResponse.Quota(7500, 7499, null, null);
        assertThatThrownBy(() -> journal.track("fixtures", uri -> uri.queryParam("id", 7001),
                () -> { throw new ApiFootballException(ApiFootballException.Kind.HTTP_ERROR, 503, quota); }))
                .isInstanceOf(ApiFootballException.class);
        journal.track("fixtures", uri -> uri.queryParam("id", 7002), () -> proResult(7002));
        journal.track("fixtures", uri -> uri.queryParam("id", 7001), () -> proResult(7001));
        assertThat(owner.queryForList("SELECT retry FROM lmuml.football_request_log ORDER BY id", Boolean.class))
                .containsExactly(false, false, true);
        assertThat(FootballMonitor.batchSize(org.springframework.jdbc.core.simple.JdbcClient.create(importerSql)))
                .isEqualTo(20);
        owner.update("DELETE FROM lmuml.football_request_log");
    }

    private ManualSeasonSyncStore.Job claimManualResults() {
        return claimManual("RESULTS");
    }

    private ManualSeasonSyncStore.Job claimManual(String kind) {
        queueManual(kind);
        return manualSync.claim().orElseThrow();
    }

    private void queueManual(String kind) {
        owner.update("""
                UPDATE lmuml.manual_season_sync_budget
                SET last_started_at = NULL, utc_day = NULL, requests_used = 0
                """);
        owner.update("""
                INSERT INTO lmuml.manual_season_sync_requests (season_id, kind, request_id, requested_at, state)
                SELECT id, ?, gen_random_uuid(), statement_timestamp(), 'QUEUED'
                FROM lmuml.seasons WHERE code = 'api-football-2-2024'
                """, kind);
    }

    private Instant catalogCapturedAt() {
        return owner.queryForObject("""
                SELECT captured_at FROM lmuml.api_football_snapshots
                WHERE endpoint = 'fixtures' AND league_id = 2 AND season = 2024
                """, OffsetDateTime.class).toInstant();
    }

    private String manualState() {
        return owner.queryForObject("SELECT state FROM lmuml.manual_season_sync_requests", String.class);
    }

    private List<Integer> statisticShotsBySide() {
        return owner.queryForList("SELECT shots_total FROM lmuml.match_statistics ORDER BY side", Integer.class);
    }

    private List<String> eventKinds() {
        return owner.queryForList("SELECT kind FROM lmuml.match_events ORDER BY position", String.class);
    }

    private List<String> lineupPlayers() {
        return owner.queryForList("""
                SELECT player_name FROM lmuml.match_lineup_players
                ORDER BY side DESC, starter DESC, position_index
                """, String.class);
    }

    private static ApiFootballFixtureLineupsSample lineups(Instant capturedAt, long awayTeam,
            String homeKeeper, String awayKeeper) {
        var visitor = new TeamLineup(awayTeam, null, null,
                List.of(new Player(awayKeeper, 1, GOALKEEPER, 1, 1, 31L)), List.of());
        var home = new TeamLineup(201, "4-3-3", "Coach",
                List.of(keeper(homeKeeper), new Player("Starter", 7, MIDFIELDER, 3, 2, 12L)),
                List.of(new Player("Substitute", 12, MIDFIELDER, null, null, null)));
        return new ApiFootballFixtureLineupsSample(7001, capturedAt, List.of(visitor, home));
    }

    private static Player keeper(String name) {
        return new Player(name, 1, GOALKEEPER, 1, 1, 11L);
    }

    private List<String> statisticPlayers() {
        return owner.queryForList("""
                SELECT name FROM lmuml.match_player_statistics ORDER BY side DESC, position_index
                """, String.class);
    }

    private static ApiFootballFixturePlayersSample playerStatistics(Instant capturedAt, long awayTeam,
            String homeKeeper, String awayKeeper) {
        var visitor = new TeamPlayers(awayTeam, List.of(keeperStatistics(15, awayKeeper)));
        var home = new TeamPlayers(201, List.of(keeperStatistics(18, homeKeeper), new ApiFootballFixturePlayersSample.Player(
                12, "Second home player", 22, MIDFIELDER,
                new ApiFootballFixturePlayersSample.Statistics(45, null, null, null, null, null, 15, null, 1, null))));
        return new ApiFootballFixturePlayersSample(7001, capturedAt, List.of(visitor, home));
    }

    private static ApiFootballFixturePlayersSample.Player keeperStatistics(long id, String name) {
        return new ApiFootballFixturePlayersSample.Player(id, name, 1, GOALKEEPER,
                new ApiFootballFixturePlayersSample.Statistics(90, new BigDecimal("7.2"), 0, null,
                        null, null, 16, 0, null, 4));
    }

    private static ApiFootballFixtureEventsSample events(Instant capturedAt, Event... events) {
        return new ApiFootballFixtureEventsSample(7001, capturedAt, List.of(events));
    }

    private static ApiFootballFixtureDetailsSample details(Instant capturedAt, Event event, String homeKeeper,
            int homeShots, String awayKeeper) {
        return new ApiFootballFixtureDetailsSample(7001, 201, 202,
                Optional.of(events(capturedAt, event)),
                Optional.of(lineups(capturedAt, 202, homeKeeper, "Visiting keeper")),
                Optional.of(statistics(7001, capturedAt, 202, homeShots, 3)),
                Optional.of(playerStatistics(capturedAt, 202, homeKeeper, awayKeeper)));
    }

    private static ApiFootballFixtureStatisticsSample statistics(long fixture, Instant capturedAt, long awayTeam,
            int homeShots, int awayShots) {
        return new ApiFootballFixtureStatisticsSample(fixture, capturedAt, List.of(
                new TeamStatistics(awayTeam, new Statistics(awayShots, null, null, null, null, null)),
                new TeamStatistics(201, new Statistics(homeShots, null, null, null, null, null))));
    }

    private static ApiFootballSnapshot leagues(int year, Instant time, String label) {
        return new ApiFootballSnapshot(LEAGUES, 2, year, time, JSON.readTree("""
                {"get":"leagues","parameters":{"id":"2","season":"%d"},"errors":[],"results":1,
                 "paging":{"current":1,"total":1},"response":[{"league":{"id":2,"name":"%s cup","type":"Cup",
                 "logo":"https://example.test/cup.png"},"country":{"name":"World"},
                 "seasons":[{"year":%d,"coverage":{"future_flag":true}}]}]}
                """.formatted(year, label, year)));
    }

    private static ApiFootballSnapshot fixtures(int year, long match, Instant time, String label) {
        return fixtures(year, match, time, label, 202);
    }

    private static ApiFootballSnapshot fixtures(int year, long match, Instant time, String label, long awayTeam) {
        return new ApiFootballSnapshot(FIXTURES, 2, year, time, JSON.readTree("""
                {"get":"fixtures","parameters":{"league":"2","season":"%d"},"errors":[],"results":1,
                 "paging":{"current":1,"total":1},"future_root":"preserved","response":[{
                 "fixture":{"id":%d,"status":{"short":"PEN","elapsed":120},"referee":"Example referee",
                 "venue":{"name":"Example Ground","city":"Example city"}},"league":{"id":2,"season":%d},
                 "teams":{"home":{"id":201,"name":"%s home","logo":"https://example.test/home.png","winner":true},
                          "away":{"id":%d,"name":"%s away","logo":"https://example.test/away.png","winner":false}},
                 "goals":{"home":1,"away":1},"score":{"fulltime":{"home":1,"away":0},"extratime":{"home":0,"away":1}}}]}
                """.formatted(year, match, year, label, awayTeam, label)));
    }

    private static ApiFootballSnapshot schedule(Instant time, String... fixtures) {
        return new ApiFootballSnapshot(FIXTURES, 2, 2024, time, JSON.readTree("""
                {"get":"fixtures","parameters":{"league":"2","season":"2024"},"errors":[],"results":%d,
                 "paging":{"current":1,"total":1},"response":[%s]}
                """.formatted(fixtures.length, String.join(",", fixtures))));
    }

    private static String upcoming(long match, String kickoff) {
        return """
                {"fixture":{"id":%d,"date":"%s","status":{"short":"NS"},"venue":{"id":5,"name":"Example Ground"}},
                 "league":{"id":2,"season":2024},
                 "teams":{"home":{"id":201,"name":"Home"},"away":{"id":202,"name":"Away"}}}
                """.formatted(match, kickoff);
    }

    private static ApiFootballSnapshot standings(Instant time, long winningTeam) {
        return new ApiFootballSnapshot(STANDINGS, 2, 2024, time, JSON.readTree("""
                {"get":"standings","parameters":{"league":"2","season":"2024"},"errors":[],"results":1,
                 "paging":{"current":1,"total":1},"future_root":"preserved","response":[{"league":{
                 "id":2,"season":2024,"standings":[[
                   {"rank":1,"team":{"id":%d},"points":3,"goalsDiff":1,"form":"W",
                    "all":{"played":1,"win":1,"draw":0,"lose":0,"goals":{"for":1,"against":0}}},
                   {"rank":2,"team":{"id":%d},"points":0,"goalsDiff":-1,"form":"L",
                    "all":{"played":1,"win":0,"draw":0,"lose":1,"goals":{"for":0,"against":1}}}
                 ]]}}]}
                """.formatted(winningTeam, winningTeam == 201L ? 202L : 201L)));
    }

    private Object identities() {
        return owner.queryForList("""
                SELECT 'competition' AS kind, api_football_id::text AS provider, id FROM lmuml.competitions
                UNION ALL SELECT 'team', api_football_id::text, id FROM lmuml.teams
                UNION ALL SELECT 'match', api_football_id::text, id FROM lmuml.matches
                UNION ALL SELECT 'season', start_year::text, id FROM lmuml.seasons ORDER BY kind, provider
                """);
    }

    private void assertCounts(int competitions, int seasons, int teams, int matches, int snapshots) {
        String[] tables = {"competitions", "seasons", "teams", "matches", "api_football_snapshots"};
        int[] expected = {competitions, seasons, teams, matches, snapshots};
        for (int i = 0; i < tables.length; i++) {
            assertThat(owner.queryForObject("SELECT count(*) FROM lmuml." + tables[i], Integer.class)).isEqualTo(expected[i]);
        }
    }
}

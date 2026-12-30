package pl.lmuml.football.matches;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.WebSocket;
import java.net.http.WebSocketHandshakeException;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import jakarta.servlet.Filter;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.core.io.ClassPathResource;
import org.springframework.dao.DataAccessException;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.crypto.password.Pbkdf2PasswordEncoder;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import pl.lmuml.LmumlApplication;
import pl.lmuml.football.seasons.ManualSeasonSyncStore;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.awaitility.Awaitility.await;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "logging.level.com.zaxxer.hikari.pool.ProxyConnection=OFF"
})
@Testcontainers
class SeasonMatchesIT {

    private static final String PATH = "/api/v1/seasons/";
    private static final String FIRST_MATCH = "30000000-0000-0000-0000-000000000001";
    private static final String SECOND_MATCH = "30000000-0000-0000-0000-000000000002";
    private static final String TEST_ADMIN_PASSWORD = "test-only-active-season-password";
    private static final String ADMIN_ACTIVE_SEASON = "/api/admin/seasons/active";

    @Container
    static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer(
            DockerImageName.parse("postgres:18.6-trixie@sha256:edb0c08dc33befd0262ab3b5cf1c4f3f8cfd8b09e88c05b45adee29d6761ddb6")
                    .asCompatibleSubstituteFor("postgres"))
            .withDatabaseName("lmuml_test").withUsername("test_admin")
            .withPassword("test-only-admin-password").withInitScript("db/test-app-role.sql");

    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();
    private final JsonMapper json = JsonMapper.builder().build();

    @LocalServerPort
    private int port;

    @Autowired
    private JdbcTemplate runtime;

    @Autowired
    private WebApplicationContext webContext;

    private JdbcTemplate owner;

    @DynamicPropertySource
    static void databaseProperties(DynamicPropertyRegistry properties) {
        Flyway.configure().dataSource(migrationDataSource()).schemas("lmuml").defaultSchema("lmuml")
                .createSchemas(false).cleanDisabled(true).locations("classpath:db/migration")
                .placeholders(Map.of("runtime", "lmuml_app_test", "importer", "lmuml_importer_test"))
                .load().migrate();
        properties.add("spring.datasource.url", () -> POSTGRES.getJdbcUrl()
                + (POSTGRES.getJdbcUrl().contains("?") ? "&" : "?") + "connectTimeout=3&socketTimeout=3");
        properties.add("spring.datasource.username", () -> "lmuml_app_test");
        properties.add("spring.datasource.password", () -> "test-only-app-password");
        var adminHash = Pbkdf2PasswordEncoder.defaultsForSpringSecurity_v5_8().encode(TEST_ADMIN_PASSWORD);
        properties.add("lmuml.admin.password-hash", () -> adminHash);
    }

    @BeforeEach
    void loadSyntheticCatalog() {
        var dataSource = migrationDataSource();
        owner = new JdbcTemplate(dataSource);
        var tables = List.of("active_season", "betting_round_matches", "betting_round_groups", "betting_rounds",
                "match_preview_head_to_head", "season_standings", "matches", "seasons", "coach_trophies",
                "football_player_career", "football_player_profiles", "football_player_trophies",
                "football_player_absences", "football_player_season_statistics", "football_player_statistics_seasons",
                "football_team_squad_entries", "football_team_squads", "teams",
                "competitions", "api_football_snapshots", "football_players",
                "football_coaches", "football_venues");
        owner.batchUpdate(tables.stream().map(table -> "DELETE FROM lmuml." + table).toArray(String[]::new));
        new ResourceDatabasePopulator(new ClassPathResource("db/fixtures/match-schedule.sql"))
                .execute(dataSource);
    }

    @Test
    void servesPreviewsWithoutContactingUpstreamAndFiltersFutureContext() throws Exception {
        var path = "/api/v1/matches/" + FIRST_MATCH + "/preview";
        var empty = getPath(path);
        assertThat(empty.statusCode()).isEqualTo(200);
        assertThat(json.readTree(empty.body()).path("headToHead").isNull()).isTrue();
        owner.update("""
                INSERT INTO lmuml.match_preview_head_to_head
                  (first_team_provider_id, second_team_provider_id, captured_at, items)
                VALUES (201, 202, '2026-10-24T05:00:00Z', '[
                    {"kickoffAt":"2026-10-25T00:30:00Z","competition":"Today","homeTeam":"North","awayTeam":"South",
                     "homeGoals":1,"awayGoals":0},
                    {"kickoffAt":"2025-02-01T22:00:00Z","competition":"Historic Cup","homeTeam":"South","awayTeam":"North",
                     "homeGoals":2,"awayGoals":3}
                ]')
                """);
        owner.update("""
                INSERT INTO lmuml.match_preview_team_form
                    (season_id, team_provider_id, captured_at, recent_form, played)
                VALUES ('10000000-0000-0000-0000-000000000001', 201, '2026-10-24T05:00:00Z', 'WD', 2),
                       ('10000000-0000-0000-0000-000000000001', 202, '2026-10-25T00:31:00Z', 'LW', 2)
                """);
        owner.update("""
                INSERT INTO lmuml.match_preview_absences
                    (match_id, home_team_provider_id, away_team_provider_id, captured_at, items)
                VALUES ('30000000-0000-0000-0000-000000000001', 201, 202, '2026-10-24T05:00:00Z', '[]')
                """);

        var preview = getPath(path);
        assertThat(preview.statusCode()).isEqualTo(200);
        var body = json.readTree(preview.body());
        assertThat(body.at("/headToHead/items").size()).isOne();
        assertThat(body.at("/headToHead/items/0/competition").asString()).isEqualTo("Historic Cup");
        assertThat(body.at("/homeForm/recentForm").asString()).isEqualTo("WD");
        assertThat(body.at("/homeForm/goalsFor").isNull()).isTrue();
        assertThat(body.at("/awayForm").isNull()).isTrue();
        assertThat(body.at("/absences/items").isArray()).isTrue();
        assertThat(body.at("/absences/items").size()).isZero();
        owner.update("UPDATE lmuml.matches SET away_team_id = '20000000-0000-0000-0000-000000000004' WHERE id = ?",
                UUID.fromString(FIRST_MATCH));
        assertThat(json.readTree(getPath(path).body()).at("/absences").isNull()).isTrue();
        assertThat(getPath("/api/v1/matches/00000000-0000-0000-0000-000000000000/preview").statusCode()).isEqualTo(404);
        assertThat(getPath("/api/v1/matches/not-a-uuid/preview").statusCode()).isEqualTo(400);
    }

    @Test
    void servesTeamProfilesAndRecentMatchesFromTheirOwnSeason() throws Exception {
        var path = "teams/20000000-0000-0000-0000-000000000001/profile";
        var empty = get("demo-2026", path);
        assertThat(empty.statusCode()).isEqualTo(200);
        assertThat(empty.headers().firstValue("Cache-Control")).contains("no-store");
        assertThat(json.readTree(empty.body())).isEqualTo(json.readTree("""
                {"seasonCode":"demo-2026",
                 "team":{"id":"20000000-0000-0000-0000-000000000001","name":"FC Północ","logoUrl":null},
                 "profile":null,"recentMatches":[],"recentMatchesCapturedAt":null,"players":null,"coaches":[],"squad":null}
                """));

        owner.update("""
                INSERT INTO lmuml.season_team_profiles
                    (season_id, team_id, captured_at, code, country, founded, stadium_name, stadium_city, stadium_capacity)
                VALUES ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001',
                        '2026-10-24T05:00:00Z', 'NOR', 'Poland', 1921, 'Stadion Północny', 'Północ', 22000),
                       ('10000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001',
                        '2027-10-24T05:00:00Z', 'NOR', 'Poland', NULL, NULL, NULL, NULL)
                """);
        owner.update("""
                INSERT INTO lmuml.match_preview_team_recent_matches
                    (season_id, team_provider_id, captured_at, items)
                VALUES ('10000000-0000-0000-0000-000000000001', 201, '2026-10-24T06:00:00Z', '[
                    {"fixtureId":7100,"opponentName":"KS Południe","opponentLogoUrl":null,
                     "competition":"Puchar demonstracyjny","kickoffAt":"2026-10-23T19:00:00Z",
                     "goalsFor":1,"goalsAgainst":1,"result":"W","penaltyGoalsFor":4,"penaltyGoalsAgainst":3}
                ]')
                """);

        var response = get("demo-2026", path);
        assertThat(response.statusCode()).isEqualTo(200);
        var body = json.readTree(response.body());
        assertThat(body.at("/profile")).isEqualTo(json.readTree("""
                {"code":"NOR","country":"Poland","founded":1921,
                 "stadium":{"name":"Stadion Północny","city":"Północ","capacity":22000,"imageUrl":null,
                            "address":null,"country":null,"surface":null},
                 "capturedAt":"2026-10-24T05:00:00Z"}
                """));
        assertThat(body.at("/recentMatches/0/opponentName").asString()).isEqualTo("KS Południe");
        assertThat(body.at("/recentMatches/0/penaltyGoalsFor").asInt()).isEqualTo(4);
        assertThat(body.at("/recentMatchesCapturedAt").asString()).isEqualTo("2026-10-24T06:00:00Z");

        var next = get("demo-2027", path);
        assertThat(next.statusCode()).isEqualTo(200);
        var nextBody = json.readTree(next.body());
        assertThat(nextBody.at("/profile/stadium").isNull()).isTrue();
        assertThat(nextBody.at("/profile/founded").isNull()).isTrue();
        assertThat(nextBody.at("/recentMatches").isEmpty()).isTrue();
        assertThat(nextBody.at("/recentMatchesCapturedAt").isNull()).isTrue();
    }

    @Test
    void sharesVenueDetailsBetweenAClubAndAMatchAtANeutralGround() throws Exception {
        var fixturePath = "/api/v1/matches/" + FIRST_MATCH + "/venue";
        assertProblem(getPath(fixturePath), 404, "Match venue not found");
        owner.update("""
                UPDATE lmuml.matches SET venue_api_football_id = 700, venue_name = 'Match ground', venue_city = 'Munich'
                WHERE id = ?
                """, UUID.fromString(FIRST_MATCH));
        owner.update("""
                INSERT INTO lmuml.football_venues (api_football_id, name, address, capacity, surface, captured_at)
                VALUES (700, 'Allianz Arena', 'Werner-Heisenberg-Allee 25', 75024, 'grass', now())
                """);
        var fallback = json.readTree(getPath(fixturePath).body());
        assertThat(fallback.path("name").asString()).isEqualTo("Match ground");
        assertThat(fallback.path("capacity").isNull()).isTrue();

        owner.update("""
                UPDATE lmuml.seasons SET code = 'api-football-9001-2026'
                WHERE code = 'demo-2026'
                """);
        owner.update("""
                INSERT INTO lmuml.season_team_profiles
                    (season_id, team_id, captured_at, stadium_api_football_id, stadium_city)
                VALUES ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000003',
                        now(), 700, 'Munich')
                """);
        var result = getPath(fixturePath);
        assertThat(result.statusCode()).isEqualTo(200);
        var matchVenue = json.readTree(result.body());
        assertThat(matchVenue.path("name").asString()).isEqualTo("Allianz Arena");
        assertThat(matchVenue.path("city").asString()).isEqualTo("Munich");
        assertThat(matchVenue.path("capacity").asInt()).isEqualTo(75024);
        var hostClub = get("api-football-9001-2026", "teams/20000000-0000-0000-0000-000000000003/profile");
        assertThat(json.readTree(hostClub.body()).at("/profile/stadium")).isEqualTo(matchVenue);
    }

    @Test
    void servesPlayerStatisticsOnlyForTheRequestedTeamAndSeason() throws Exception {
        owner.update("""
                INSERT INTO lmuml.football_players (api_football_id, name, nationality, photo_url)
                VALUES (22, 'A. Nowak', 'Poland', 'https://media.api-sports.io/football/players/22.png'),
                       (23, 'B. Kowalski', NULL, 'https://media.api-sports.io/football/players/23.png');
                INSERT INTO lmuml.season_team_players (season_id, team_id, captured_at)
                VALUES ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001',
                        '2026-10-24T05:00:00Z'),
                       ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002',
                        '2026-10-24T05:00:00Z');
                INSERT INTO lmuml.season_team_player_entries (season_id, team_id, player_provider_id, position,
                    appearances, starts, minutes, goals, assists, average_rating)
                VALUES ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001',
                        22, 'MIDFIELDER', 6, 4, 410, 1, 0, 7.25),
                       ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002',
                        23, NULL, 1, NULL, NULL, NULL, NULL, NULL);
                """);

        var path = "teams/20000000-0000-0000-0000-000000000001/profile";
        var response = get("demo-2026", path);
        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(json.readTree(response.body()).at("/players")).isEqualTo(json.readTree("""
                {"capturedAt":"2026-10-24T05:00:00Z","items":[
                    {"id":22,"name":"A. Nowak","photoUrl":"https://media.api-sports.io/football/players/22.png",
                     "nationality":"Poland","position":"MIDFIELDER",
                     "appearances":6,"starts":4,"minutes":410,"goals":1,"assists":0,
                     "yellowCards":null,"redCards":null,"averageRating":7.25}
                ]}
                """));

        var next = get("demo-2027", path);
        assertThat(next.statusCode()).isEqualTo(200);
        assertThat(json.readTree(next.body()).at("/players").isNull()).isTrue();
    }

    @Test
    void sharesTheCurrentClubSquadAcrossSeasonsWithoutChangingSeasonMembership() throws Exception {
        var path = "teams/20000000-0000-0000-0000-000000000001/profile";
        var before = get("demo-2026", path);
        assertThat(before.statusCode()).isEqualTo(200);
        assertThat(json.readTree(before.body()).at("/squad").isNull()).isTrue();

        seedCareerRosterMembership();
        owner.update("""
                INSERT INTO lmuml.football_players (api_football_id, name, photo_url) VALUES
                    (23, 'B. Lis', 'https://media.api-sports.io/football/players/23.png'),
                    (24, 'C. Maj', 'https://media.api-sports.io/football/players/24.png');
                INSERT INTO lmuml.football_team_squads (team_id, captured_at)
                VALUES ('20000000-0000-0000-0000-000000000001', '2027-10-24T05:30:00Z'),
                       ('20000000-0000-0000-0000-000000000002', '2027-10-24T05:30:00Z');
                INSERT INTO lmuml.football_team_squad_entries (team_id, player_provider_id, shirt_number, age, position)
                VALUES ('20000000-0000-0000-0000-000000000001', 22, 7, 24, 'FORWARD'),
                       ('20000000-0000-0000-0000-000000000001', 23, 12, 21, 'GOALKEEPER'),
                       ('20000000-0000-0000-0000-000000000001', 24, NULL, NULL, NULL);
                """);

        var first = get("demo-2026", path);
        var next = get("demo-2027", path);
        assertThat(first.statusCode()).isEqualTo(200);
        assertThat(next.statusCode()).isEqualTo(200);
        var firstBody = json.readTree(first.body());
        var nextBody = json.readTree(next.body());
        assertThat(firstBody.at("/squad")).isEqualTo(json.readTree("""
                {"capturedAt":"2027-10-24T05:30:00Z","items":[
                    {"id":23,"name":"B. Lis","photoUrl":"https://media.api-sports.io/football/players/23.png",
                     "position":"GOALKEEPER","number":12,"age":21},
                    {"id":22,"name":"A. Nowak","photoUrl":"https://media.api-sports.io/football/players/22.png",
                     "position":"FORWARD","number":7,"age":24},
                    {"id":24,"name":"C. Maj","photoUrl":"https://media.api-sports.io/football/players/24.png",
                     "position":null,"number":null,"age":null}
                ]}
                """));
        assertThat(nextBody.at("/squad")).isEqualTo(firstBody.at("/squad"));
        assertThat(firstBody.at("/players/items").size()).isOne();
        assertThat(nextBody.at("/players").isNull()).isTrue();
        assertThat(get("demo-2027", "teams/20000000-0000-0000-0000-000000000002/profile").statusCode())
                .isEqualTo(404);
        assertThat(get("demo-2026", "teams/20000000-0000-0000-0000-000000000001/players/23/career").statusCode())
                .isEqualTo(404);
    }

    @Test
    void servesPlayerCareerWithIndependentMissingEmptyAndPopulatedSnapshots() throws Exception {
        seedCareerRosterMembership();
        var path = "teams/20000000-0000-0000-0000-000000000001/players/22/career";
        var missing = get("demo-2026", path);
        assertThat(missing.statusCode()).isEqualTo(200);
        assertThat(missing.headers().firstValue("Cache-Control")).contains("no-store");
        assertThat(json.readTree(missing.body()))
                .isEqualTo(json.readTree("""
                        {"playerId":22,"teams":null,"transfers":null,"profile":null,"trophies":null,"absences":null,
                         "seasonPerformance":{"competitionName":"Puchar demonstracyjny","items":[
                             {"year":2026,"team":{"id":201,"name":"FC Północ","logoUrl":null},
                              "appearances":6,"goals":null,"assists":null,"minutes":null}]}}
                        """));

        owner.update("""
                INSERT INTO lmuml.football_player_career (player_provider_id, transfers_captured_at, transfers_items)
                VALUES (22, '2026-10-24T06:00:00Z', '[]')
                """);
        owner.update("""
                INSERT INTO lmuml.football_player_trophies (player_provider_id, captured_at, items)
                VALUES (22, '2026-10-24T06:05:00Z', '[]')
                """);
        owner.update("""
                INSERT INTO lmuml.football_player_absences (player_provider_id, captured_at, items)
                VALUES (22, '2026-10-24T06:10:00Z', '[]')
                """);
        var empty = get("demo-2026", path);
        assertThat(empty.statusCode()).isEqualTo(200);
        assertThat(json.readTree(empty.body())).isEqualTo(json.readTree("""
                {"playerId":22,"teams":null,"transfers":{"capturedAt":"2026-10-24T06:00:00Z","items":[]},"profile":null,
                 "trophies":{"capturedAt":"2026-10-24T06:05:00Z","items":[]},
                 "absences":{"capturedAt":"2026-10-24T06:10:00Z","items":[]},
                 "seasonPerformance":{"competitionName":"Puchar demonstracyjny","items":[
                     {"year":2026,"team":{"id":201,"name":"FC Północ","logoUrl":null},
                      "appearances":6,"goals":null,"assists":null,"minutes":null}]}}
                """));

        owner.update("""
                UPDATE lmuml.teams SET logo_url = 'https://media.api-sports.io/football/teams/201.png'
                WHERE api_football_id = 201
                """);
        owner.update("""
                UPDATE lmuml.football_player_career
                SET teams_captured_at = '2026-10-24T06:30:00Z', teams_items = '[
                    {"id":201,"name":"FC North","logoUrl":"https://archive.example/north.png","seasons":[2026,2024]},
                    {"id":999,"name":"Historical club","logoUrl":"https://archive.example/past.png","seasons":[2023]}
                ]', transfers_captured_at = '2026-10-24T07:00:00Z', transfers_items = '[
                    {"date":"2024-07-01","type":null,"from":null,"to":{"id":201,"name":"FC North"}},
                    {"date":"2023-07-01","type":"Free",
                     "from":{"id":202,"name":"FC South","logoUrl":"https://archive.example/south.png"},
                     "to":{"id":999,"name":"Historical club","logoUrl":"https://archive.example/past.png"}}
                ]'
                WHERE player_provider_id = 22
                """);
        owner.update("""
                INSERT INTO lmuml.football_player_profiles
                    (player_provider_id, first_name, last_name, birth_date, birth_country, height_cm, captured_at)
                VALUES (22, 'Adam', 'Nowak', '1999-02-15', 'Poland', 183, '2026-10-24T07:30:00Z')
                """);
        owner.update("""
                UPDATE lmuml.football_player_trophies
                SET captured_at = '2026-10-24T08:00:00Z', items = '[
                    {"competition":"Cup","country":"Poland","season":"2024/25"},
                    {"competition":"International Cup","country":null,"season":"2023"}
                ]'
                WHERE player_provider_id = 22
                """);
        owner.update("""
                UPDATE lmuml.football_player_absences
                SET captured_at = '2026-10-24T08:30:00Z', items = '[
                    {"reason":"Ankle Injury","startDate":"2026-10-20","endDate":null},
                    {"reason":"Suspension","startDate":"2026-08-03","endDate":"2026-08-12"}
                ]'
                WHERE player_provider_id = 22
                """);
        var populated = get("demo-2026", path);
        assertThat(populated.statusCode()).isEqualTo(200);
        assertThat(json.readTree(populated.body())).isEqualTo(json.readTree("""
                {"playerId":22,
                 "teams":{"capturedAt":"2026-10-24T06:30:00Z",
                          "items":[{"id":201,"name":"FC Północ",
                                    "logoUrl":"https://media.api-sports.io/football/teams/201.png","seasons":[2026,2024]},
                                   {"id":999,"name":"Historical club","logoUrl":"https://archive.example/past.png","seasons":[2023]}]},
                 "transfers":{"capturedAt":"2026-10-24T07:00:00Z",
                              "items":[{"date":"2024-07-01","type":null,"from":null,
                                        "to":{"id":201,"name":"FC Północ",
                                              "logoUrl":"https://media.api-sports.io/football/teams/201.png"}},
                                       {"date":"2023-07-01","type":"Free",
                                        "from":{"id":202,"name":"KS Południe","logoUrl":"https://archive.example/south.png"},
                                        "to":{"id":999,"name":"Historical club","logoUrl":"https://archive.example/past.png"}}]},
                 "profile":{"firstName":"Adam","lastName":"Nowak","birthDate":"1999-02-15","birthPlace":null,
                            "birthCountry":"Poland","heightCm":183,"weightKg":null,"capturedAt":"2026-10-24T07:30:00Z"},
                 "trophies":{"capturedAt":"2026-10-24T08:00:00Z",
                             "items":[{"competition":"Cup","country":"Poland","season":"2024/25"},
                                      {"competition":"International Cup","country":null,"season":"2023"}]},
                 "absences":{"capturedAt":"2026-10-24T08:30:00Z",
                             "items":[{"reason":"Ankle Injury","startDate":"2026-10-20","endDate":null},
                                      {"reason":"Suspension","startDate":"2026-08-03","endDate":"2026-08-12"}]},
                 "seasonPerformance":{"competitionName":"Puchar demonstracyjny","items":[
                     {"year":2026,"team":{"id":201,"name":"FC Północ",
                                         "logoUrl":"https://media.api-sports.io/football/teams/201.png"},
                      "appearances":6,"goals":null,"assists":null,"minutes":null}]}}
                """));
    }

    @Test
    void comparesOnlyTheMostRecentEditionsOfTheChosenCompetition() throws Exception {
        seedCareerRosterMembership();
        owner.update("""
                INSERT INTO lmuml.seasons (id, competition_id, code, name, start_year) VALUES
                    ('10000000-0000-0000-0000-000000000004', '40000000-0000-0000-0000-000000000001',
                     'demo-2025', 'Season 2025', 2025),
                    ('10000000-0000-0000-0000-000000000005', '40000000-0000-0000-0000-000000000001',
                     'demo-2024', 'Season 2024', 2024);
                UPDATE lmuml.teams SET logo_url = 'https://media.api-sports.io/football/teams/201.png'
                WHERE api_football_id = 201;
                INSERT INTO lmuml.season_team_players (season_id, team_id, captured_at)
                SELECT id, '20000000-0000-0000-0000-000000000001', '2026-10-24T05:00:00Z' FROM lmuml.seasons
                WHERE code IN ('demo-2025', 'demo-2024', 'other-demo-2026');
                INSERT INTO lmuml.season_team_player_entries
                    (season_id, team_id, player_provider_id, appearances, goals, assists, minutes)
                SELECT season_id, team_id, 22, 99, 98, 97, 96 FROM lmuml.season_team_players
                WHERE season_id <> '10000000-0000-0000-0000-000000000001';
                INSERT INTO lmuml.football_player_season_statistics
                    (player_provider_id, competition_id, season_year, captured_at, items)
                VALUES
                    (22,'40000000-0000-0000-0000-000000000001',2025,'2026-10-24T06:00:00Z','[]'),
                    (22,'40000000-0000-0000-0000-000000000001',2024,'2026-10-24T06:00:00Z','[
                        {"team":{"id":201,"name":"Earlier name","logoUrl":"https://old.example/201.png"},
                         "appearances":10,"goals":5,"assists":null,"minutes":723},
                        {"team":{"id":990,"name":"Historical club","logoUrl":"https://archive.example/990.png"},
                         "appearances":2,"goals":0,"assists":1,"minutes":108}
                    ]'),
                    (22,'40000000-0000-0000-0000-000000000001',2023,'2026-10-24T06:00:00Z','[
                        {"team":{"id":202,"name":"Earlier name","logoUrl":"https://archive.example/202.png"},
                         "appearances":8,"goals":3,"assists":2,"minutes":655}
                    ]'),
                    (22,'40000000-0000-0000-0000-000000000001',2022,'2026-10-24T06:00:00Z','[
                        {"team":{"id":201,"name":"Earlier name"},"appearances":80}
                    ]'),
                    (22,'40000000-0000-0000-0000-000000000001',2027,'2026-10-24T06:00:00Z','[
                        {"team":{"id":201,"name":"Earlier name"},"appearances":81}
                    ]'),
                    (22,'40000000-0000-0000-0000-000000000002',2025,'2026-10-24T06:00:00Z','[
                        {"team":{"id":201,"name":"Earlier name"},"appearances":82}
                    ]');
                """);

        var club = "teams/20000000-0000-0000-0000-000000000001/players/22/career";
        var response = get("demo-2026", club);
        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(json.readTree(response.body()).at("/seasonPerformance")).isEqualTo(json.readTree("""
                {"competitionName":"Puchar demonstracyjny","items":[
                  {"year":2026,"team":{"id":201,"name":"FC Północ","logoUrl":"https://media.api-sports.io/football/teams/201.png"},
                   "appearances":6,"goals":null,"assists":null,"minutes":null},
                  {"year":2025,"team":{"id":201,"name":"FC Północ","logoUrl":"https://media.api-sports.io/football/teams/201.png"},
                   "appearances":99,"goals":98,"assists":97,"minutes":96},
                  {"year":2024,"team":{"id":201,"name":"FC Północ","logoUrl":"https://media.api-sports.io/football/teams/201.png"},
                   "appearances":10,"goals":5,"assists":null,"minutes":723},
                  {"year":2024,"team":{"id":990,"name":"Historical club","logoUrl":"https://archive.example/990.png"},
                   "appearances":2,"goals":0,"assists":1,"minutes":108},
                  {"year":2023,"team":{"id":202,"name":"KS Południe","logoUrl":"https://archive.example/202.png"},
                   "appearances":8,"goals":3,"assists":2,"minutes":655}
                ]}
                """));
        assertThat(get("demo-2026", "teams/20000000-0000-0000-0000-000000000002/players/22/career")
                .statusCode()).isEqualTo(404);
    }

    @Test
    void restrictsPlayerCareerToRosterMembershipInTheRequestedCatalog() throws Exception {
        seedCareerRosterMembership();
        owner.update("""
                INSERT INTO lmuml.season_team_players (season_id, team_id, captured_at)
                VALUES ('10000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000002',
                        '2026-10-24T05:00:00Z');
                INSERT INTO lmuml.season_team_player_entries (season_id, team_id, player_provider_id)
                VALUES ('10000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000002', 22);
                """);
        owner.update("""
                INSERT INTO lmuml.football_player_career (player_provider_id, teams_captured_at, teams_items)
                VALUES (22, '2026-10-24T06:00:00Z', '[]'), (88, '2026-10-24T06:00:00Z', '[]')
                """);
        owner.update("""
                INSERT INTO lmuml.football_players (api_football_id, name, photo_url)
                VALUES (88, 'B. Lis', 'https://media.api-sports.io/football/players/88.png');
                INSERT INTO lmuml.football_player_profiles (player_provider_id, last_name, captured_at)
                VALUES (88, 'Lis', '2026-10-24T07:30:00Z');
                INSERT INTO lmuml.football_player_trophies (player_provider_id, captured_at, items)
                VALUES (88, '2026-10-24T08:00:00Z', '[{"competition":"Cup","country":null,"season":"2024/25"}]');
                INSERT INTO lmuml.football_player_absences (player_provider_id, captured_at, items)
                VALUES (88, '2026-10-24T08:00:00Z',
                        '[{"reason":"Suspension","startDate":"2026-10-20","endDate":null}]');
                """);

        var club = "teams/20000000-0000-0000-0000-000000000001/players/";
        var otherClub = "teams/20000000-0000-0000-0000-000000000002/players/";
        assertThat(get("demo-2026", club + "22/career").statusCode()).isEqualTo(200);
        assertThat(get("demo-2026", club + "88/career").statusCode()).isEqualTo(404);
        assertThat(get("demo-2026", otherClub + "22/career").statusCode()).isEqualTo(404);
        assertThat(get("demo-2027", club + "22/career").statusCode()).isEqualTo(404);
        assertThat(get("demo-2027", otherClub + "22/career").statusCode()).isEqualTo(404);
        assertThat(get("missing-season", club + "22/career").statusCode()).isEqualTo(404);
        assertThat(get("demo-2026", "teams/00000000-0000-0000-0000-000000000000/players/22/career")
                .statusCode()).isEqualTo(404);
        assertThat(get("Demo_2027", club + "22/career").statusCode()).isEqualTo(400);
        assertThat(get("demo-2026", "teams/bad-id/players/22/career").statusCode()).isEqualTo(400);
        for (String id : List.of("0", "-1", "+22", "x", "9223372036854775808")) {
            assertThat(get("demo-2026", club + id + "/career").statusCode()).isEqualTo(400);
        }
        owner.update("UPDATE lmuml.season_team_player_entries SET appearances = NULL WHERE player_provider_id = 22");
        var noStatistics = get("demo-2026", club + "22/career");
        assertThat(noStatistics.statusCode()).isEqualTo(200);
        assertThat(json.readTree(noStatistics.body()).at("/seasonPerformance").isNull()).isTrue();
    }

    private void seedCareerRosterMembership() {
        owner.update("""
                INSERT INTO lmuml.football_players (api_football_id, name, photo_url)
                VALUES (22, 'A. Nowak', 'https://media.api-sports.io/football/players/22.png');
                INSERT INTO lmuml.season_team_players (season_id, team_id, captured_at)
                VALUES ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001',
                        '2026-10-24T05:00:00Z');
                INSERT INTO lmuml.season_team_player_entries (season_id, team_id, player_provider_id, appearances)
                VALUES ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 22, 6);
                """);
    }

    @Test
    void servesCoachesForTheRequestedTeamAndSeasonWithDistinctTrophyStates() throws Exception {
        owner.update("""
                INSERT INTO lmuml.football_coaches (api_football_id, name, photo_url, nationality)
                VALUES (9901, 'Anna Nowak', 'https://media.api-sports.io/football/coachs/9901.png', 'Poland'),
                       (9902, 'Bartosz Lis', NULL, NULL), (9903, 'Karol Maj', NULL, NULL),
                       (9904, 'Kamil Polak', NULL, NULL), (9905, 'Robert Las', NULL, NULL);
                INSERT INTO lmuml.season_team_coaches
                    (season_id, team_id, coach_provider_id, captured_at, started_on, ended_on)
                VALUES ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001',
                        9901, '2026-10-24T05:00:00Z', '2026-09-01', NULL),
                       ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001',
                        9902, '2026-10-24T05:00:00Z', '2026-07-01', '2026-08-31'),
                       ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001',
                        9903, '2026-10-24T05:00:00Z', NULL, NULL),
                       ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002',
                        9904, '2026-10-24T05:00:00Z', '2026-09-06', NULL),
                       ('10000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001',
                        9905, '2027-10-24T05:00:00Z', '2027-09-06', NULL)
                """);
        owner.update("""
                INSERT INTO lmuml.coach_trophies (coach_provider_id, captured_at, items)
                VALUES (9901, '2026-10-24T06:00:00Z',
                         '[{"competition":"Puchar demonstracyjny","season":"2024/2025"}]'),
                       (9902, '2026-10-24T06:01:00Z', '[]')
                """);

        var path = "teams/20000000-0000-0000-0000-000000000001/profile";
        var response = get("demo-2026", path);
        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(json.readTree(response.body()).at("/coaches")).isEqualTo(json.readTree("""
                [
                    {"id":9901,"name":"Anna Nowak","photoUrl":"https://media.api-sports.io/football/coachs/9901.png",
                     "nationality":"Poland","startedOn":"2026-09-01","endedOn":null,
                     "trophies":{"capturedAt":"2026-10-24T06:00:00Z","items":[
                         {"competition":"Puchar demonstracyjny","country":null,"season":"2024/2025"}
                     ]}},
                    {"id":9902,"name":"Bartosz Lis","photoUrl":null,"nationality":null,
                     "startedOn":"2026-07-01","endedOn":"2026-08-31",
                     "trophies":{"capturedAt":"2026-10-24T06:01:00Z","items":[]}},
                    {"id":9903,"name":"Karol Maj","photoUrl":null,"nationality":null,
                     "startedOn":null,"endedOn":null,"trophies":null}
                ]
                """));

        var next = get("demo-2027", path);
        assertThat(next.statusCode()).isEqualTo(200);
        var nextCoaches = json.readTree(next.body()).at("/coaches");
        assertThat(nextCoaches.size()).isOne();
        assertThat(nextCoaches.get(0).at("/id").asLong()).isEqualTo(9905);
    }

    @Test
    void teamProfilesRequireCatalogMembershipAndValidIdentifiers() throws Exception {
        var path = "teams/20000000-0000-0000-0000-000000000002/profile";
        assertThat(get("missing-season", path).statusCode()).isEqualTo(404);
        assertThat(get("demo-2026", "teams/00000000-0000-0000-0000-000000000000/profile").statusCode())
                .isEqualTo(404);
        assertThat(get("Demo_2027", path).statusCode()).isEqualTo(400);
        assertThat(get("demo-2027", "teams/1-1-1-1-1/profile").statusCode()).isEqualTo(400);

        owner.update("""
                INSERT INTO lmuml.season_team_profiles (season_id, team_id, captured_at, country)
                VALUES ('10000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000002',
                        '2027-10-24T05:00:00Z', 'Poland')
                """);
        assertThat(get("demo-2027", path).statusCode()).isEqualTo(404);

        owner.update("""
                INSERT INTO lmuml.season_standings (season_id, team_id, position, played, won, drawn, lost,
                    goals_for, goals_against, goal_difference, points, captured_at)
                VALUES ('10000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000002',
                        1, 0, 0, 0, 0, 0, 0, 0, 0, '2027-10-24T10:00:00Z')
                """);
        var standingsOnly = get("demo-2027", path);
        assertThat(standingsOnly.statusCode()).isEqualTo(200);
        assertThat(json.readTree(standingsOnly.body()).at("/profile/country").asString()).isEqualTo("Poland");
    }

    @Test
    void ranksPlayersWithTiesOnlyWhenAllClubsHaveReportsForTheRound() throws Exception {
        owner.update("INSERT INTO lmuml.competitions VALUES (gen_random_uuid(), 'ucl', 'UCL', 2)");
        owner.update("""
                INSERT INTO lmuml.seasons (id, competition_id, code, name, start_year)
                SELECT gen_random_uuid(), id, 'api-football-2-2024', 'UCL 2024', 2024
                FROM lmuml.competitions WHERE api_football_id = 2
                """);
        owner.update("""
                INSERT INTO lmuml.teams (id, name, api_football_id)
                SELECT gen_random_uuid(), concat('Club ', n), n FROM generate_series(5001, 5036) n
                """);
        owner.update("""
                INSERT INTO lmuml.matches (id, season_id, api_football_id, api_round, provider_status,
                    home_team_id, away_team_id, kickoff_at)
                SELECT gen_random_uuid(), s.id, h.api_football_id, 'League Stage - 1', 'FT', h.id, a.id, '2024-09-10'
                FROM lmuml.teams h JOIN lmuml.teams a ON a.api_football_id = h.api_football_id + 18
                CROSS JOIN lmuml.seasons s WHERE s.code = 'api-football-2-2024' AND h.api_football_id BETWEEN 5001 AND 5018
                """);
        owner.update("""
                INSERT INTO lmuml.match_player_stat_snapshots
                SELECT id, '2024-09-11', home_team_id, away_team_id FROM lmuml.matches WHERE api_football_id BETWEEN 5001 AND 5018
                """);
        owner.update("INSERT INTO lmuml.match_event_snapshots SELECT * FROM lmuml.match_player_stat_snapshots");
        owner.update("""
                INSERT INTO lmuml.football_players (api_football_id, name, photo_url)
                SELECT api_football_id, concat('Player ', api_football_id),
                    concat('https://media.api-sports.io/football/players/', api_football_id, '.png')
                FROM lmuml.teams WHERE api_football_id BETWEEN 5001 AND 5036
                """);
        owner.update("""
                INSERT INTO lmuml.match_player_statistics
                    (match_id, side, position_index, provider_player_id, name, position, minutes, goals)
                SELECT p.match_id, CASE WHEN t.id = p.home_team_id THEN 'HOME' ELSE 'AWAY' END,
                    0, t.api_football_id, t.name, 'FORWARD', 90, CASE WHEN t.api_football_id <= 5002 THEN 2 ELSE 1 END
                FROM lmuml.match_player_stat_snapshots p JOIN lmuml.teams t ON t.id IN (p.home_team_id, p.away_team_id)
                """);
        var report = json.readTree(get("api-football-2-2024", "player-leaderboards").body());
        assertThat(report.at("/leagueRounds/0").asInt()).isEqualTo(1);
        assertThat(report.at("/categories/0/rows/1/rank").asInt()).isEqualTo(1);
        assertThat(report.at("/categories/0/rows/2/rank").asInt()).isEqualTo(3);
        owner.update("DELETE FROM lmuml.match_event_snapshots WHERE match_id = (SELECT id FROM lmuml.matches WHERE api_football_id = 5001)");
        var partial = json.readTree(get("api-football-2-2024", "player-leaderboards").body());
        assertThat(partial.path("categories").size()).isZero();
    }

    @Test
    void servesPersistedPlayerLeaderboardsWithoutAnUpstreamClient() throws Exception {
        var empty = get("demo-2026", "player-leaderboards");
        assertThat(empty.statusCode()).isEqualTo(200);
        assertThat(json.readTree(empty.body()).path("categories").size()).isZero();
        assertThat(json.readTree(empty.body()).path("leagueRounds").isArray()).isTrue();
        assertThat(get("missing-season", "player-leaderboards").statusCode()).isEqualTo(404);
        owner.update("""
                INSERT INTO lmuml.football_players (api_football_id, name, photo_url)
                VALUES (17, 'Adam Nowak', 'https://media.api-sports.io/football/players/17.png'),
                       (18, 'Bartosz Lis', 'https://media.api-sports.io/football/players/18.png')
                ON CONFLICT (api_football_id) DO NOTHING
                """);
        owner.update("""
                UPDATE lmuml.teams SET logo_url = 'https://media.api-sports.io/football/teams/201.png'
                WHERE api_football_id = 201
                """);
        owner.update("""
                INSERT INTO lmuml.season_player_leaderboards
                    (season_id, category, position, player_id, player_name, team_id, team_name, team_logo_url, value,
                     captured_at)
                VALUES ('10000000-0000-0000-0000-000000000001', 'GOALS', 1, 17, 'A. Nowak',
                    201, 'FC North', 'https://archive.example/north.png', 3, '2026-11-02T10:00:00Z'),
                       ('10000000-0000-0000-0000-000000000001', 'GOALS', 2, 18, 'B. Lis',
                    999, 'Historical club', 'https://archive.example/past.png', 2, '2026-11-02T10:00:00Z')
                """);

        var response = get("demo-2026", "player-leaderboards");
        assertThat(response.statusCode()).isEqualTo(200);
        var body = json.readTree(response.body());
        assertThat(body.at("/categories/0/category").asString()).isEqualTo("GOALS");
        assertThat(body.path("leagueRounds").size()).isZero();
        assertThat(body.at("/categories/0/capturedAt").asString()).isEqualTo("2026-11-02T10:00:00Z");
        assertThat(body.at("/categories/0/rows/0/playerId").asLong()).isEqualTo(17);
        assertThat(body.at("/categories/0/rows/0/playerName").asString()).isEqualTo("Adam Nowak");
        assertThat(body.at("/categories/0/rows/0/teamName").asString()).isEqualTo("FC Północ");
        assertThat(body.at("/categories/0/rows/0/teamLogoUrl").asString())
                .isEqualTo("https://media.api-sports.io/football/teams/201.png");
        assertThat(body.at("/categories/0/rows/0/value").asInt()).isEqualTo(3);
        assertThat(body.at("/categories/0/rows/1/teamName").asString()).isEqualTo("Historical club");
        assertThat(body.at("/categories/0/rows/1/teamLogoUrl").asString()).isEqualTo("https://archive.example/past.png");
    }

    @Test
    void readsAndChangesTheActiveSeasonThroughTheAdminSession() throws Exception {
        MockMvc mvc = MockMvcBuilders.webAppContextSetup(webContext)
                .addFilters(webContext.getBean("springSecurityFilterChain", Filter.class))
                .build();
        mvc.perform(MockMvcRequestBuilders.get(PATH + "active")).andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(content().json("{\"seasonCode\":null}"));

        var browser = new MockHttpSession();
        String originalToken = adminCsrf(mvc, browser);
        String first = "{\"seasonCode\":\"demo-2026\"}";
        mvc.perform(put(ADMIN_ACTIVE_SEASON).session(browser).contentType(MediaType.APPLICATION_JSON)
                .header("X-CSRF-TOKEN", originalToken).content(first)).andExpect(status().isUnauthorized());
        mvc.perform(post("/api/admin/login").session(browser).contentType(MediaType.APPLICATION_FORM_URLENCODED)
                .header("X-CSRF-TOKEN", originalToken).param("username", "admin").param("password", TEST_ADMIN_PASSWORD))
                .andExpect(status().isNoContent());
        mvc.perform(put(ADMIN_ACTIVE_SEASON).session(browser).contentType(MediaType.APPLICATION_JSON)
                .content(first)).andExpect(status().isForbidden());

        String token = adminCsrf(mvc, browser);
        mvc.perform(put(ADMIN_ACTIVE_SEASON).session(browser).contentType(MediaType.APPLICATION_JSON)
                .header("X-CSRF-TOKEN", token).content("{\"seasonCode\":42}")).andExpect(status().isBadRequest());
        mvc.perform(put(ADMIN_ACTIVE_SEASON).session(browser).contentType(MediaType.APPLICATION_JSON)
                .header("X-CSRF-TOKEN", token).content("{\"seasonCode\":\"missing-season\"}"))
                .andExpect(status().isNotFound());
        mvc.perform(put(ADMIN_ACTIVE_SEASON).session(browser).contentType(MediaType.APPLICATION_JSON)
                .header("X-CSRF-TOKEN", token).content(first)).andExpect(status().isOk()).andExpect(content().json(first));
        mvc.perform(MockMvcRequestBuilders.get(PATH + "active")).andExpect(status().isOk()).andExpect(content().json(first));

        String second = "{\"seasonCode\":\"demo-2027\"}";
        mvc.perform(put(ADMIN_ACTIVE_SEASON).session(browser).contentType(MediaType.APPLICATION_JSON)
                .header("X-CSRF-TOKEN", token).content(second)).andExpect(status().isOk()).andExpect(content().json(second));
        mvc.perform(MockMvcRequestBuilders.get(PATH + "active")).andExpect(status().isOk()).andExpect(content().json(second));
        assertThat(owner.queryForObject("SELECT count(*) FROM lmuml.active_season", Integer.class)).isEqualTo(1);
    }

    private String adminCsrf(MockMvc mvc, MockHttpSession browser) throws Exception {
        var response = mvc.perform(MockMvcRequestBuilders.get("/api/admin/session").session(browser)).andExpect(status().isOk())
                .andReturn().getResponse();
        return json.readTree(response.getContentAsByteArray()).path("csrfToken").asString();
    }

    @Test
    void managesRoundsThroughTheAdminHttpContract() throws Exception {
        String season = "demo-2026";
        String rounds = "/api/admin/rounds";
        var mvc = MockMvcBuilders.webAppContextSetup(webContext)
                .addFilters(webContext.getBean("springSecurityFilterChain", Filter.class)).build();
        var browser = new MockHttpSession();
        String anonymousCsrf = adminCsrf(mvc, browser);
        mvc.perform(MockMvcRequestBuilders.get(rounds + "/seasons").session(browser))
                .andExpect(status().isUnauthorized());
        mvc.perform(MockMvcRequestBuilders.get(rounds).session(browser).param("season", season))
                .andExpect(status().isUnauthorized());
        var draft = json.writeValueAsString(Map.of("seasonCode", season, "number", 1,
                "groups", List.of(Map.of("key", "round:League Stage - 1", "matchIds", List.of(FIRST_MATCH)))));
        mvc.perform(post(rounds).session(browser).header("X-CSRF-TOKEN", anonymousCsrf)
                .contentType(MediaType.APPLICATION_JSON).content(draft)).andExpect(status().isUnauthorized());
        mvc.perform(post("/api/admin/login").session(browser).header("X-CSRF-TOKEN", anonymousCsrf)
                .contentType(MediaType.APPLICATION_FORM_URLENCODED)
                .param("username", "admin").param("password", TEST_ADMIN_PASSWORD)).andExpect(status().isNoContent());
        String csrf = adminCsrf(mvc, browser);

        var response = mvc.perform(MockMvcRequestBuilders.get(rounds + "/seasons").session(browser))
                .andExpect(status().isOk()).andReturn().getResponse();
        var seasons = json.readTree(response.getContentAsByteArray());
        assertThat(seasons).anySatisfy(item -> {
            assertThat(item.path("code").asString()).isEqualTo(season);
            assertThat(item.path("name").asString()).isEqualTo("Sezon demonstracyjny 2026");
        });
        mvc.perform(MockMvcRequestBuilders.get(rounds).session(browser).param("season", "missing-season"))
                .andExpect(status().isNotFound());
        mvc.perform(MockMvcRequestBuilders.get(rounds).session(browser).param("season", season))
                .andExpect(status().isOk()).andExpect(jsonPath("$.season.code").value(season))
                .andExpect(jsonPath("$.nextNumber").value(1)).andExpect(jsonPath("$.rounds").isEmpty());
        mvc.perform(post(rounds).session(browser).contentType(MediaType.APPLICATION_JSON).content(draft))
                .andExpect(status().isForbidden());
        mvc.perform(post(rounds).session(browser).header("X-CSRF-TOKEN", csrf)
                .contentType(MediaType.APPLICATION_JSON).content("{}")).andExpect(status().isBadRequest());
        var draftResponse = mvc.perform(post(rounds).session(browser).header("X-CSRF-TOKEN", csrf)
                        .contentType(MediaType.APPLICATION_JSON).content(draft))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.status").value("DRAFT"))
                .andExpect(jsonPath("$.name").value("Runda 1")).andExpect(jsonPath("$.matchCount").value(1))
                .andReturn().getResponse();
        String draftPath = rounds + "/" + json.readTree(draftResponse.getContentAsByteArray()).path("id").asString();
        mvc.perform(delete(draftPath).session(browser)).andExpect(status().isForbidden());
        mvc.perform(delete(draftPath).session(browser).header("X-CSRF-TOKEN", csrf))
                .andExpect(status().isNoContent()).andExpect(content().string(""));
        mvc.perform(delete(draftPath).session(browser).header("X-CSRF-TOKEN", csrf))
                .andExpect(status().isNotFound());
        mvc.perform(MockMvcRequestBuilders.get(rounds).session(browser).param("season", season))
                .andExpect(status().isOk()).andExpect(jsonPath("$.rounds").isEmpty());

        owner.update("UPDATE lmuml.competitions SET api_football_id = 2 WHERE api_football_id = 9001");
        owner.update("""
                INSERT INTO lmuml.matches (id, season_id, api_football_id, api_round, provider_status,
                    home_team_id, away_team_id, kickoff_at)
                SELECT gen_random_uuid(), s.id, f.provider_id, f.stage, f.status, h.id, a.id, now() + f.days * interval '1 day'
                FROM (VALUES
                    (7100, 'Semi-finals', 'NS', 201, 202, 1),
                    (7101, 'Semi-finals', 'NS', 202, 201, 8),
                    (7102, 'Semi-finals', 'NS', 203, 204, 2),
                    (7103, 'Semi-finals', 'NS', 204, 203, 9),
                    (7104, 'Final', 'TBD', 201, 203, 30)
                ) f(provider_id, stage, status, home_id, away_id, days)
                JOIN lmuml.teams h ON h.api_football_id = f.home_id
                JOIN lmuml.teams a ON a.api_football_id = f.away_id
                JOIN lmuml.seasons s ON s.code = ?
                """, season);
        var groups = new ArrayList<Map<String, Object>>();
        groups.add(Map.of("key", "semi-final:first-leg", "matchIds",
                owner.queryForList("SELECT id FROM lmuml.matches WHERE api_football_id IN (7100, 7102)", UUID.class)));
        groups.add(Map.of("key", "semi-final:second-leg", "matchIds",
                owner.queryForList("SELECT id FROM lmuml.matches WHERE api_football_id IN (7101, 7103)", UUID.class)));
        groups.add(Map.of("key", "final", "matchIds", List.of()));
        var finalDraft = json.writeValueAsString(Map.of("seasonCode", season, "number", 2, "groups", groups));
        var finaleResponse = mvc.perform(post(rounds).session(browser).header("X-CSRF-TOKEN", csrf)
                        .contentType(MediaType.APPLICATION_JSON).content(finalDraft))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.awaitingFinal").value(true))
                .andExpect(jsonPath("$.matchCount").value(4)).andReturn().getResponse();
        String finalePath = rounds + "/" + json.readTree(finaleResponse.getContentAsByteArray()).path("id").asString();
        mvc.perform(post(finalePath + "/publish").session(browser)).andExpect(status().isForbidden());
        owner.update("UPDATE lmuml.matches SET provider_status = '1H' WHERE api_football_id = 7100");
        mvc.perform(post(finalePath + "/publish").session(browser).header("X-CSRF-TOKEN", csrf))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("MATCH_STARTED"));
        mvc.perform(MockMvcRequestBuilders.get(PATH + season + "/betting-rounds"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.rounds").isEmpty());
        owner.update("UPDATE lmuml.matches SET provider_status = 'NS' WHERE api_football_id = 7100");
        mvc.perform(post(finalePath + "/publish").session(browser).header("X-CSRF-TOKEN", csrf))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("PUBLISHED"))
                .andExpect(jsonPath("$.publishedAt").isString());
        mvc.perform(delete(finalePath).session(browser).header("X-CSRF-TOKEN", csrf))
                .andExpect(status().isConflict());

        var finalId = owner.queryForObject("SELECT id FROM lmuml.matches WHERE api_football_id = 7104", UUID.class);
        var finalMatch = json.writeValueAsString(Map.of("matchId", finalId));
        mvc.perform(post(finalePath + "/final").session(browser).contentType(MediaType.APPLICATION_JSON)
                .content(finalMatch)).andExpect(status().isForbidden());
        mvc.perform(post(finalePath + "/final").session(browser).header("X-CSRF-TOKEN", csrf)
                .contentType(MediaType.APPLICATION_JSON).content(finalMatch)).andExpect(status().isConflict());
        owner.update("UPDATE lmuml.matches SET provider_status = 'NS' WHERE id = ?", finalId);
        mvc.perform(post(finalePath + "/final").session(browser).header("X-CSRF-TOKEN", csrf)
                .contentType(MediaType.APPLICATION_JSON).content(finalMatch))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("PUBLISHED"))
                .andExpect(jsonPath("$.awaitingFinal").value(false)).andExpect(jsonPath("$.matchCount").value(5));
        mvc.perform(MockMvcRequestBuilders.get(PATH + season + "/betting-rounds"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.rounds[0].number").value(2))
                .andExpect(jsonPath("$.rounds[0].matches.length()").value(5));
    }

    @Test
    void reportsFixtureFreshnessAndTheLatestCompletedAttemptOnlyToTheAdmin() throws Exception {
        String seasonCode = "api-football-9001-2026";
        String path = "/api/admin/seasons/" + seasonCode + "/sync-status";
        owner.update("UPDATE lmuml.seasons SET code = ? WHERE code = 'demo-2026'", seasonCode);
        MockMvc mvc = MockMvcBuilders.webAppContextSetup(webContext)
                .addFilters(webContext.getBean("springSecurityFilterChain", Filter.class))
                .build();
        mvc.perform(MockMvcRequestBuilders.get(path)).andExpect(status().isUnauthorized());

        var browser = new MockHttpSession();
        mvc.perform(post("/api/admin/login").session(browser).contentType(MediaType.APPLICATION_FORM_URLENCODED)
                .header("X-CSRF-TOKEN", adminCsrf(mvc, browser))
                .param("username", "admin").param("password", TEST_ADMIN_PASSWORD)).andExpect(status().isNoContent());
        mvc.perform(MockMvcRequestBuilders.get(path).session(browser)).andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.monitor.manualCap").value(4))
                .andExpect(jsonPath("$.monitor.proCap").value(1874))
                .andExpect(content().json("{\"lastSuccessfulAt\":null,\"lastAttempt\":null}"));

        owner.update("""
                INSERT INTO lmuml.football_request_log
                    (source, endpoint, outcome, http_status, retry, daily_limit, daily_remaining)
                VALUES ('PRO','fixtures','HTTP_ERROR',429,false,7500,7010),
                       ('PRO','fixtures','OK',200,true,7500,7009)
                """);
        mvc.perform(MockMvcRequestBuilders.get(path).session(browser)).andExpect(status().isOk())
                .andExpect(jsonPath("$.monitor.account.remaining").value(7009))
                .andExpect(jsonPath("$.monitor.batchSize").value(20))
                .andExpect(jsonPath("$.monitor.endpoints[0].calls").value(2))
                .andExpect(jsonPath("$.monitor.endpoints[0].retries").value(1))
                .andExpect(jsonPath("$.monitor.incidents[0].retry").value(true))
                .andExpect(jsonPath("$.monitor.incidents[1].httpStatus").value(429));
        assertThatThrownBy(() -> runtime.update("DELETE FROM lmuml.football_request_log"))
                .isInstanceOf(DataAccessException.class);
        owner.update("DELETE FROM lmuml.football_request_log");

        owner.update("""
                INSERT INTO lmuml.api_football_snapshots (endpoint, league_id, season, captured_at, payload)
                VALUES ('fixtures', 9001, 2026, '2026-11-20T19:15:00Z', '{"get":"fixtures","errors":[],"private":true}')
                """);
        recordSeasonAttempt(seasonCode, "2026-11-20T21:15:00Z", "2026-11-20T21:15:11Z", "FAILED");
        recordSeasonAttempt(seasonCode, "2026-11-20T21:00:00Z", "2026-11-20T21:15:30Z", "SUCCEEDED");
        recordSeasonAttempt(seasonCode, "2026-11-20T21:15:00Z", "2026-11-20T21:15:11Z", "FAILED");

        var response = mvc.perform(MockMvcRequestBuilders.get(path).session(browser)).andExpect(status().isOk())
                .andExpect(content().json("""
                        {"lastSuccessfulAt":"2026-11-20T19:15:00Z","lastAttempt":{
                          "startedAt":"2026-11-20T21:15:00Z","finishedAt":"2026-11-20T21:15:11Z","outcome":"FAILED"
                        }}
                        """)).andReturn().getResponse();
        assertThat(response.getContentAsString()).doesNotContain("private");
        mvc.perform(MockMvcRequestBuilders.get("/api/admin/seasons/demo-2027/sync-status").session(browser))
                .andExpect(status().isOk()).andExpect(content().json("{\"lastSuccessfulAt\":null,\"lastAttempt\":null}"));
        mvc.perform(MockMvcRequestBuilders.get("/api/admin/seasons/missing/sync-status").session(browser))
                .andExpect(status().isNotFound());
        assertThatThrownBy(() -> runtime.update("UPDATE lmuml.season_sync_attempts SET outcome = 'SUCCEEDED'"))
                .isInstanceOf(DataAccessException.class);
    }

    @Test
    void queuesManualSyncForAdminAndReservesProviderBudgetWithImporterRole() throws Exception {
        String seasonCode = "api-football-9001-2026";
        String path = "/api/admin/seasons/" + seasonCode + "/sync-status";
        owner.update("UPDATE lmuml.seasons SET code = ? WHERE code = 'demo-2026'", seasonCode);
        MockMvc mvc = MockMvcBuilders.webAppContextSetup(webContext)
                .addFilters(webContext.getBean("springSecurityFilterChain", Filter.class)).build();
        var browser = new MockHttpSession();
        mvc.perform(post("/api/admin/login").session(browser).contentType(MediaType.APPLICATION_FORM_URLENCODED)
                .header("X-CSRF-TOKEN", adminCsrf(mvc, browser))
                .param("username", "admin").param("password", TEST_ADMIN_PASSWORD)).andExpect(status().isNoContent());
        String csrf = adminCsrf(mvc, browser);
        mvc.perform(post(path + "/RESULTS").session(browser)).andExpect(status().isForbidden());
        mvc.perform(post(path + "/RESULTS").session(browser).header("X-CSRF-TOKEN", csrf))
                .andExpect(status().isServiceUnavailable());

        var importer = new DriverManagerDataSource(
                POSTGRES.getJdbcUrl(), "lmuml_importer_test", "test-only-importer-password");
        var worker = new ManualSeasonSyncStore(importer, new DataSourceTransactionManager(importer));
        assertThat(worker.claim()).isEmpty();
        assertThatThrownBy(() -> runtime.update("UPDATE lmuml.manual_season_sync_budget SET requests_used = 0"))
                .isInstanceOf(DataAccessException.class);
        mvc.perform(post(path + "/RESULTS").session(browser).header("X-CSRF-TOKEN", csrf))
                .andExpect(status().isAccepted());
        mvc.perform(post(path + "/RESULTS").session(browser).header("X-CSRF-TOKEN", csrf))
                .andExpect(status().isConflict());
        mvc.perform(MockMvcRequestBuilders.get(path).session(browser)).andExpect(status().isOk())
                .andExpect(jsonPath("$.manual.available").value(true))
                .andExpect(jsonPath("$.manual.requests[0].state").value("QUEUED"));

        var job = worker.claim().orElseThrow();
        assertThat(job.kind()).isEqualTo(ManualSeasonSyncStore.Kind.RESULTS);
        assertThat(job.leagueId()).isEqualTo(9001);
        assertThat(job.season()).isEqualTo(2026);
        assertThat(owner.queryForObject("SELECT requests_used FROM lmuml.manual_season_sync_budget", Integer.class))
                .isEqualTo(2);
        assertThat(worker.claim()).isEmpty();
        assertThat(worker.completeImport(job, () -> {})).isTrue();
        mvc.perform(MockMvcRequestBuilders.get(path).session(browser)).andExpect(status().isOk())
                .andExpect(jsonPath("$.manual.requests[0].state").value("SUCCEEDED"));

        owner.update("""
                UPDATE lmuml.manual_season_sync_budget
                SET last_started_at = statement_timestamp() - interval '30 seconds', requests_used = 4
                """);
        mvc.perform(post(path + "/STANDINGS").session(browser).header("X-CSRF-TOKEN", csrf))
                .andExpect(status().isAccepted());
        assertThat(worker.claim()).isEmpty();
        mvc.perform(MockMvcRequestBuilders.get(path).session(browser)).andExpect(status().isOk())
                .andExpect(jsonPath("$.manual.requests[1].state").value("LIMITED"));
    }

    private static void recordSeasonAttempt(String seasonCode, String startedAt, String finishedAt, String outcome) {
        new SpringApplicationBuilder(LmumlApplication.class).profiles("api-football-sync-status")
                .run("--spring.datasource.url=" + POSTGRES.getJdbcUrl(),
                        "--spring.datasource.username=lmuml_importer_test",
                        "--spring.datasource.password=test-only-importer-password",
                        "--lmuml.api-football.sync-status.season-code=" + seasonCode,
                        "--lmuml.api-football.sync-status.started-at=" + startedAt,
                        "--lmuml.api-football.sync-status.finished-at=" + finishedAt,
                        "--lmuml.api-football.sync-status.outcome=" + outcome).close();
    }

    @Test
    void readsOneSeasonWithOwnIdentifiersLogosAndUtcTimesUsingReadOnlyRole() throws Exception {
        owner.update("UPDATE lmuml.teams SET logo_url = 'https://assets.example.test/home.png' WHERE api_football_id = 201");
        owner.update("UPDATE lmuml.teams SET logo_url = '/logo.png' WHERE api_football_id = 202");
        owner.update("UPDATE lmuml.competitions SET logo_url = 'https://assets.example.test/cup.png' WHERE code = 'demo-cup'");

        HttpResponse<String> response = get("demo-2026");
        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(response.headers().firstValue("content-type").orElseThrow()).startsWith("application/json");
        JsonNode body = json.readTree(response.body());
        assertThat(body.path("season").path("code").asString()).isEqualTo("demo-2026");
        assertThat(body.path("season").path("startYear").asInt()).isEqualTo(2026);
        assertThat(body.path("competition").path("logoUrl").asString()).isEqualTo("https://assets.example.test/cup.png");
        assertThat(body.path("fixturesCapturedAt").isNull()).isTrue();
        assertThat(body.path("standings").isNull()).isTrue();
        JsonNode matches = body.path("matches");
        assertThat(matches.size()).isEqualTo(2);
        assertThat(matches.get(0).path("id").asString()).isEqualTo(FIRST_MATCH);
        assertThat(matches.get(1).path("id").asString()).isEqualTo(SECOND_MATCH);
        // Same Polish wall-clock time on either side of the daylight-saving transition.
        assertThat(matches.get(0).path("kickoffAt").asString()).isEqualTo("2026-10-25T00:30:00Z");
        assertThat(matches.get(1).path("kickoffAt").asString()).isEqualTo("2026-10-25T01:30:00Z");
        assertThat(matches.get(0).path("homeTeam").path("name").asString()).isEqualTo("FC Północ");
        assertThat(matches.get(0).path("homeTeam").path("logoUrl").asString()).isEqualTo("https://assets.example.test/home.png");
        assertThat(matches.get(0).path("awayTeam").path("logoUrl").isNull()).isTrue();
        assertThat(matches.get(0).path("status").path("state").asString()).isEqualTo("SCHEDULED");
        assertThat(matches.get(0).path("tournamentRound").asString()).isEqualTo("League Stage - 1");
        assertThat(response.body()).doesNotContain("provider_status", "providerStatus", "api_football_id", "apiFootballId",
                "capturedAt", "payload", "coverage", "canBet", "jdbc:", "test-only-", "demo-2027");
        assertThat(runtime.queryForObject("SELECT current_user", String.class)).isEqualTo("lmuml_app_test");
        assertThatThrownBy(() -> runtime.update("UPDATE lmuml.teams SET name = name"))
                .isInstanceOf(DataAccessException.class);
        assertThatThrownBy(() -> runtime.queryForObject("SELECT count(*) FROM lmuml.api_football_snapshots", Integer.class))
                .isInstanceOf(DataAccessException.class);
    }

    @Test
    void readsOnlyPairedStatisticsAndPreservesNullValues() throws Exception {
        String resource = "match-statistics";
        assertProblem(get("unknown-2026", resource), 404, "Season not found");
        UUID matchId = UUID.fromString(FIRST_MATCH);
        var importer = new JdbcTemplate(new DriverManagerDataSource(POSTGRES.getJdbcUrl(),
                "lmuml_importer_test", "test-only-importer-password"));
        owner.update("UPDATE lmuml.matches SET provider_status = 'FT' WHERE id = ?", matchId);

        assertProblem(getStatistics(FIRST_MATCH), 404, "Match statistics not found");
        importer.update("""
                INSERT INTO lmuml.match_statistics (match_id, team_id, side, captured_at,
                    shots_total, shots_on_target, possession_percent, corners, fouls, saves)
                SELECT id, home_team_id, 'HOME', TIMESTAMPTZ '2026-10-25 04:43:00+01', 14, 5, 57.25, 6, NULL, 2
                FROM lmuml.matches WHERE id = ?
                """, matchId);
        assertProblem(getStatistics(FIRST_MATCH), 404, "Match statistics not found");
        importer.update("""
                INSERT INTO lmuml.match_statistics (match_id, team_id, side, captured_at,
                    shots_total, shots_on_target, possession_percent, corners, fouls, saves)
                SELECT id, away_team_id, 'AWAY', TIMESTAMPTZ '2026-10-25 04:48:00+01', 8, 2, 42.75, 0, 9, NULL
                FROM lmuml.matches WHERE id = ?
                """, matchId);
        assertProblem(getStatistics(FIRST_MATCH), 404, "Match statistics not found");
        importer.update("""
                UPDATE lmuml.match_statistics SET captured_at = '2026-10-25 04:43:00+01'
                WHERE match_id = ? AND side = 'AWAY'
                """, matchId);

        var response = getStatistics(FIRST_MATCH);
        var seasonStatistics = get("demo-2026", resource);
        assertThat(seasonStatistics.statusCode()).isEqualTo(200);
        assertThat(json.readTree(seasonStatistics.body())).isEqualTo(json.readTree("[" + response.body() + "]"));
        owner.update("UPDATE lmuml.matches SET provider_status = 'AET' WHERE id = ?", matchId);
        assertThat(get("demo-2026", resource).body()).isEqualTo("[]");
        owner.update("UPDATE lmuml.matches SET provider_status = 'FT' WHERE id = ?", matchId);
        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(response.headers().firstValue("cache-control")).contains("no-store");
        assertThat(json.readTree(response.body())).isEqualTo(json.readTree("""
                {
                  "matchId":"%s", "capturedAt":"2026-10-25T03:43:00Z",
                  "home":{"shotsTotal":14,"shotsOnTarget":5,"possessionPercent":57.25,"corners":6,"fouls":null,"saves":2},
                  "away":{"shotsTotal":8,"shotsOnTarget":2,"possessionPercent":42.75,"corners":0,"fouls":9,"saves":null}
                }
                """.formatted(FIRST_MATCH)));
        assertThatThrownBy(() -> runtime.update("UPDATE lmuml.match_statistics SET shots_total = 99 WHERE match_id = ?",
                matchId)).isInstanceOf(DataAccessException.class);
        owner.update("""
                UPDATE lmuml.matches
                SET away_team_id = (SELECT away_team_id FROM lmuml.matches WHERE id = ?)
                WHERE id = ?
                """, UUID.fromString(SECOND_MATCH), matchId);
        assertProblem(getStatistics(FIRST_MATCH), 404, "Match statistics not found");
        assertProblem(getStatistics(SECOND_MATCH), 404, "Match statistics not found");
        assertProblem(getStatistics("30000000-0000-0000-0000-000000000099"), 404, "Match statistics not found");
        assertProblem(getStatistics("1-2-3-4-5"), 400, "Invalid match ID");
    }

    @Test
    void showsOnlyComparableHalvesForTheCurrentMatchParticipants() throws Exception {
        UUID matchId = UUID.fromString(FIRST_MATCH);
        var importer = new JdbcTemplate(new DriverManagerDataSource(POSTGRES.getJdbcUrl(),
                "lmuml_importer_test", "test-only-importer-password"));
        owner.update("UPDATE lmuml.matches SET provider_status = 'FT' WHERE id = ?", matchId);
        importer.update("""
                INSERT INTO lmuml.match_half_statistics (match_id, side, period, team_id, captured_at, shots_total)
                SELECT m.id, stats.side, stats.period,
                    CASE stats.side WHEN 'HOME' THEN m.home_team_id ELSE m.away_team_id END,
                    stats.captured_at, stats.shots_total
                FROM lmuml.matches m
                CROSS JOIN (VALUES
                    ('HOME', 'SECOND_HALF', TIMESTAMPTZ '2026-10-25T02:25:00Z', 9),
                    ('AWAY', 'SECOND_HALF', TIMESTAMPTZ '2026-10-25T02:26:00Z', 3),
                    ('HOME', 'FIRST_HALF', TIMESTAMPTZ '2026-10-25T02:20:00Z', 5),
                    ('AWAY', 'FIRST_HALF', TIMESTAMPTZ '2026-10-25T02:20:00Z', 5)
                ) AS stats(side, period, captured_at, shots_total)
                WHERE m.id = ?
                """, matchId);
        assertProblem(getStatistics(FIRST_MATCH), 404, "Match statistics not found");

        importer.update("""
                INSERT INTO lmuml.match_statistics (match_id, side, team_id, captured_at, shots_total)
                SELECT m.id, stats.side, stats.team_id, '2026-10-25T03:43:00Z', stats.shots_total
                FROM lmuml.matches m
                CROSS JOIN LATERAL (VALUES ('HOME', m.home_team_id, 14), ('AWAY', m.away_team_id, 8))
                    AS stats(side, team_id, shots_total)
                WHERE m.id = ?
                """, matchId);
        var response = getStatistics(FIRST_MATCH);
        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(response.headers().firstValue("cache-control")).contains("no-store");
        var firstOnly = json.readTree(response.body());
        assertThat(firstOnly.at("/home/shotsTotal").asInt()).isEqualTo(14);
        assertThat(firstOnly.path("periods").size()).isEqualTo(1);
        assertThat(firstOnly.at("/periods/0/period").asString()).isEqualTo("FIRST_HALF");
        assertThat(firstOnly.at("/periods/0/capturedAt").asString()).isEqualTo("2026-10-25T02:20:00Z");
        assertThat(firstOnly.at("/periods/0/away/shotsTotal").asInt()).isEqualTo(5);
        assertThat(firstOnly.at("/periods/0/home/possessionPercent").isNull()).isTrue();

        importer.update("""
                UPDATE lmuml.match_half_statistics SET captured_at = '2026-10-25T02:25:00Z'
                WHERE match_id = ? AND period = 'SECOND_HALF' AND side = 'AWAY'
                """, matchId);
        var both = json.readTree(getStatistics(FIRST_MATCH).body()).path("periods");
        assertThat(both.size()).isEqualTo(2);
        assertThat(both.at("/0/period").asString()).isEqualTo("FIRST_HALF");
        assertThat(both.at("/1/period").asString()).isEqualTo("SECOND_HALF");
        assertThat(both.at("/1/capturedAt").asString()).isEqualTo("2026-10-25T02:25:00Z");
        assertThat(both.at("/1/home/shotsTotal").asInt()).isEqualTo(9);

        owner.update("""
                UPDATE lmuml.matches
                SET away_team_id = (SELECT away_team_id FROM lmuml.matches WHERE id = ?)
                WHERE id = ?
                """, UUID.fromString(SECOND_MATCH), matchId);
        importer.update("""
                UPDATE lmuml.match_statistics stats SET team_id = m.away_team_id
                FROM lmuml.matches m WHERE m.id = stats.match_id AND m.id = ? AND stats.side = 'AWAY'
                """, matchId);
        var fixed = getStatistics(FIRST_MATCH);
        assertThat(fixed.statusCode()).isEqualTo(200);
        assertThat(json.readTree(fixed.body()).path("periods").isMissingNode()).isTrue();
    }

    @Test
    void readsMatchEventsInSavedOrderAndHidesTimelineAfterParticipantCorrection() throws Exception {
        UUID matchId = UUID.fromString(FIRST_MATCH);
        var importer = new JdbcTemplate(new DriverManagerDataSource(POSTGRES.getJdbcUrl(),
                "lmuml_importer_test", "test-only-importer-password"));
        assertProblem(getEvents(FIRST_MATCH), 404, "Match events not found");
        importer.update("""
                INSERT INTO lmuml.match_event_snapshots (match_id, captured_at, home_team_id, away_team_id)
                SELECT id, TIMESTAMPTZ '2026-10-25 04:43:00+01', home_team_id, away_team_id
                FROM lmuml.matches WHERE id = ?
                """, matchId);
        importer.update("""
                INSERT INTO lmuml.match_events (match_id, position, minute, added_time,
                    side, kind, player_name, related_player_name)
                VALUES (?, 2, 90, 3, NULL, 'VAR', NULL, NULL),
                       (?, 0, 38, NULL, 'AWAY', 'GOAL', 'Iga Nowak', 'Klara Wójcik'),
                       (?, 1, 90, 3, 'HOME', 'SUBSTITUTION', 'Maria Adams', 'Maja Kowal')
                """, matchId, matchId, matchId);

        var response = getEvents(FIRST_MATCH);
        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(response.headers().firstValue("cache-control")).contains("no-store");
        assertThat(json.readTree(response.body())).isEqualTo(json.readTree("""
                {
                  "matchId":"%s", "capturedAt":"2026-10-25T03:43:00Z",
                  "events":[
                    {"minute":38,"addedTime":null,"side":"AWAY","kind":"GOAL",
                     "playerName":"Iga Nowak","relatedPlayerName":"Klara Wójcik",
                     "playerPhotoUrl":null,"relatedPlayerPhotoUrl":null},
                    {"minute":90,"addedTime":3,"side":"HOME","kind":"SUBSTITUTION",
                     "playerName":"Maria Adams","relatedPlayerName":"Maja Kowal",
                     "playerPhotoUrl":null,"relatedPlayerPhotoUrl":null},
                    {"minute":90,"addedTime":3,"side":null,"kind":"VAR",
                     "playerName":null,"relatedPlayerName":null,"playerPhotoUrl":null,"relatedPlayerPhotoUrl":null}
                  ]
                }
                """.formatted(FIRST_MATCH)));
        assertThatThrownBy(() -> runtime.update("DELETE FROM lmuml.match_events WHERE match_id = ?", matchId))
                .isInstanceOf(DataAccessException.class);
        assertThatThrownBy(() -> importer.update("""
                DELETE FROM lmuml.match_event_snapshots WHERE match_id = ?
                """, matchId)).isInstanceOf(DataAccessException.class);

        owner.update("""
                UPDATE lmuml.matches
                SET away_team_id = (SELECT away_team_id FROM lmuml.matches WHERE id = ?)
                WHERE id = ?
                """, UUID.fromString(SECOND_MATCH), matchId);
        assertProblem(getEvents(FIRST_MATCH), 404, "Match events not found");
    }

    @Test
    void distinguishesAnEmptyMatchTimelineFromMissingOrInvalidMatchIds() throws Exception {
        owner.update("""
                INSERT INTO lmuml.match_event_snapshots (match_id, captured_at, home_team_id, away_team_id)
                SELECT id, TIMESTAMPTZ '2026-10-25 04:43:00+01', home_team_id, away_team_id
                FROM lmuml.matches WHERE id = ?
                """, UUID.fromString(SECOND_MATCH));

        var response = getEvents(SECOND_MATCH);
        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(json.readTree(response.body())).isEqualTo(json.readTree("""
                {"matchId":"%s","capturedAt":"2026-10-25T03:43:00Z","events":[]}
                """.formatted(SECOND_MATCH)));
        assertProblem(getEvents(FIRST_MATCH), 404, "Match events not found");
        assertProblem(getEvents("30000000-0000-0000-0000-000000000099"), 404, "Match events not found");
        assertProblem(getEvents("1-2-3-4-5"), 400, "Invalid match ID");
    }

    @Test
    void readsOneLineupSnapshotWithOrderedPlayersForTheCurrentPairOfTeams() throws Exception {
        UUID matchId = UUID.fromString(FIRST_MATCH);
        var importer = new JdbcTemplate(new DriverManagerDataSource(POSTGRES.getJdbcUrl(),
                "lmuml_importer_test", "test-only-importer-password"));
        assertProblem(getLineups(FIRST_MATCH), 404, "Match lineups not found");
        assertProblem(getLineups("1-2-3-4-5"), 400, "Invalid match ID");

        importer.update("""
                INSERT INTO lmuml.match_lineups (match_id, side, team_id, captured_at, formation, coach_name)
                SELECT id, 'HOME', home_team_id, TIMESTAMPTZ '2026-10-25 04:43:00+01', '4-3-3', 'Jan Nowak'
                FROM lmuml.matches WHERE id = ?
                UNION ALL
                SELECT id, 'AWAY', away_team_id, TIMESTAMPTZ '2026-10-25 04:46:00+01', NULL, NULL
                FROM lmuml.matches WHERE id = ?
                """, matchId, matchId);
        importer.update("""
                INSERT INTO lmuml.match_lineup_players (match_id, side, starter, position_index,
                    player_name, shirt_number, position, grid_row, grid_column)
                VALUES (?, 'HOME', FALSE, 0, 'Wojtek Sowa', 15, 'MIDFIELDER', NULL, NULL),
                       (?, 'HOME', TRUE, 1, 'Jakub Kowal', 28, 'DEFENDER', 2, 1),
                       (?, 'HOME', TRUE, 0, 'Adrian Lis', 1, 'GOALKEEPER', 1, 1),
                       (?, 'AWAY', TRUE, 0, 'Adam Pawlak', NULL, 'UNKNOWN', NULL, NULL)
                """, matchId, matchId, matchId, matchId);
        assertProblem(getLineups(FIRST_MATCH), 404, "Match lineups not found");

        importer.update("""
                UPDATE lmuml.match_lineups SET captured_at = '2026-10-25 04:43:00+01'
                WHERE match_id = ? AND side = 'AWAY'
                """, matchId);
        var response = getLineups(FIRST_MATCH);
        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(response.headers().firstValue("cache-control")).contains("no-store");
        assertThat(json.readTree(response.body())).isEqualTo(json.readTree("""
                {
                  "matchId":"%s", "capturedAt":"2026-10-25T03:43:00Z",
                  "home":{
                    "formation":"4-3-3","coachName":"Jan Nowak","coachPhotoUrl":null,
                    "starters":[
                      {"name":"Adrian Lis","photoUrl":null,"number":1,"position":"GOALKEEPER","gridRow":1,"gridColumn":1,
                       "rating":null,"goals":null,"assists":null,"substitutedOn":null,"substitutedOff":null},
                      {"name":"Jakub Kowal","photoUrl":null,"number":28,"position":"DEFENDER","gridRow":2,"gridColumn":1,
                       "rating":null,"goals":null,"assists":null,"substitutedOn":null,"substitutedOff":null}
                    ],
                    "substitutes":[
                      {"name":"Wojtek Sowa","photoUrl":null,"number":15,"position":"MIDFIELDER","gridRow":null,"gridColumn":null,
                       "rating":null,"goals":null,"assists":null,"substitutedOn":null,"substitutedOff":null}
                    ]
                  },
                  "away":{
                    "formation":null,"coachName":null,"coachPhotoUrl":null,
                    "starters":[
                      {"name":"Adam Pawlak","photoUrl":null,"number":null,"position":"UNKNOWN","gridRow":null,"gridColumn":null,
                       "rating":null,"goals":null,"assists":null,"substitutedOn":null,"substitutedOff":null}
                    ],
                    "substitutes":[]
                  }
                }
                """.formatted(FIRST_MATCH)));
        owner.update("""
                INSERT INTO lmuml.football_coaches (api_football_id, name, photo_url)
                VALUES (801, 'Jan Nowak', 'https://media.api-sports.io/football/coachs/801.png');
                """);
        owner.update("""
                UPDATE lmuml.match_lineups SET coach_provider_id = 801 WHERE match_id = ? AND side = 'HOME'
                """, matchId);
        assertThat(json.readTree(getLineups(FIRST_MATCH).body()).at("/home/coachPhotoUrl").isNull()).isTrue();
        owner.update("""
                UPDATE lmuml.seasons SET code = 'api-football-9001-2026'
                WHERE code = 'demo-2026'
                """);
        var genuine = json.readTree(getLineups(FIRST_MATCH).body());
        assertThat(genuine.at("/home/coachName").asString()).isEqualTo("Jan Nowak");
        assertThat(genuine.at("/home/coachPhotoUrl").asString())
                .isEqualTo("https://media.api-sports.io/football/coachs/801.png");
        assertThatThrownBy(() -> runtime.update("DELETE FROM lmuml.match_lineup_players WHERE match_id = ?", matchId))
                .isInstanceOf(DataAccessException.class);
        assertThatThrownBy(() -> importer.update("DELETE FROM lmuml.match_lineups WHERE match_id = ?", matchId))
                .isInstanceOf(DataAccessException.class);

        owner.update("""
                UPDATE lmuml.matches
                SET away_team_id = (SELECT away_team_id FROM lmuml.matches WHERE id = ?)
                WHERE id = ?
                """, UUID.fromString(SECOND_MATCH), matchId);
        assertProblem(getLineups(FIRST_MATCH), 404, "Match lineups not found");
    }

    @Test
    void enrichesLineupsOnlyForMatchingPlayerIdsAndCurrentTeams() throws Exception {
        UUID matchId = UUID.fromString(FIRST_MATCH);
        owner.update("""
                INSERT INTO lmuml.match_lineups (match_id, side, team_id, captured_at)
                SELECT m.id, lineup.side, lineup.team_id, TIMESTAMPTZ '2026-10-25 02:10:00+02'
                FROM lmuml.matches m
                CROSS JOIN LATERAL (VALUES ('HOME', m.home_team_id), ('AWAY', m.away_team_id)) lineup(side, team_id)
                WHERE m.id = ?
                """, matchId);
        owner.update("""
                INSERT INTO lmuml.match_lineup_players (match_id, side, starter, position_index,
                    player_name, shirt_number, position, provider_player_id)
                VALUES (?, 'HOME', TRUE, 0, 'T. Lis', 9, 'FORWARD', 901),
                       (?, 'HOME', TRUE, 1, 'J. Sowa', 18, 'DEFENDER', NULL),
                       (?, 'AWAY', TRUE, 0, 'P. Wrona', 8, 'MIDFIELDER', 903),
                       (?, 'HOME', FALSE, 0, 'P. Kot', 12, 'FORWARD', 902)
                """, matchId, matchId, matchId, matchId);
        owner.update("""
                INSERT INTO lmuml.match_player_stat_snapshots (match_id, captured_at, home_team_id, away_team_id)
                SELECT id, TIMESTAMPTZ '2026-10-25 04:43:00+01', home_team_id, away_team_id
                FROM lmuml.matches WHERE id = ?
                """, matchId);
        owner.update("""
                INSERT INTO lmuml.match_player_statistics (match_id, side, position_index, provider_player_id,
                    name, shirt_number, position, rating, goals, assists)
                VALUES (?, 'HOME', 0, 901, 'Tomasz Lis', 19, 'FORWARD', 8.50, 2, NULL),
                       (?, 'HOME', 1, 902, 'Paweł Kot', 12, 'FORWARD', 7.10, 0, 1),
                       (?, 'HOME', 2, 903, 'Decoy with the other side', 90, 'MIDFIELDER', 9.00, 3, 1),
                       (?, 'HOME', 3, 904, 'J. Sowa', 18, 'DEFENDER', 9.50, 1, 2),
                       (?, 'AWAY', 0, 905, 'Piotr Żak', 8, 'MIDFIELDER', 6.20, 0, 0)
                """, matchId, matchId, matchId, matchId, matchId);
        owner.update("""
                INSERT INTO lmuml.match_event_snapshots (match_id, captured_at, home_team_id, away_team_id)
                SELECT id, TIMESTAMPTZ '2026-10-25 04:44:00+01', home_team_id, away_team_id
                FROM lmuml.matches WHERE id = ?
                """, matchId);
        owner.update("""
                INSERT INTO lmuml.match_events (match_id, position, minute, added_time, side, kind,
                    player_name, related_player_name, provider_player_id, related_provider_player_id)
                VALUES (?, 0, 15, NULL, 'HOME', 'GOAL', 'Tomasz Lis', 'Paweł Kot', 901, 902),
                       (?, 1, 50, NULL, 'AWAY', 'SUBSTITUTION', 'T. Lis', 'P. Kot', 901, 902),
                       (?, 2, 90, 5, 'HOME', 'SUBSTITUTION', 'Tomasz Lis', 'Paweł Kot', 901, 902),
                       (?, 3, 90, 2, 'HOME', 'SUBSTITUTION', 'Tomasz Lis', 'Paweł Kot', 901, 902)
                """, matchId, matchId, matchId, matchId);

        owner.update("""
                INSERT INTO lmuml.football_players (api_football_id, name, photo_url)
                VALUES (901, 'Tomasz Lis', 'https://media.api-sports.io/football/players/901.png')
                ON CONFLICT (api_football_id) DO NOTHING
                """);
        var response = getLineups(FIRST_MATCH);
        assertThat(response.statusCode()).isEqualTo(200);
        var lineup = json.readTree(response.body());
        var starter = lineup.path("home").path("starters").get(0);
        var substitute = lineup.path("home").path("substitutes").get(0);
        assertThat(starter.path("name").asString()).isEqualTo("T. Lis");
        assertThat(starter.path("photoUrl").isNull()).isTrue();
        assertThat(starter.path("rating").decimalValue()).isEqualByComparingTo("8.50");
        assertThat(starter.path("goals").asInt()).isEqualTo(2);
        assertThat(starter.path("assists").isNull()).isTrue();
        assertThat(starter.path("substitutedOn").isNull()).isTrue();
        var substitution = json.readTree("""
                {"minute":90,"addedTime":2}
                """);
        assertThat(starter.path("substitutedOff")).isEqualTo(substitution);
        assertThat(substitute.path("goals")).isEqualTo(json.readTree("0"));
        assertThat(substitute.path("assists").asInt()).isEqualTo(1);
        assertThat(substitute.path("substitutedOn")).isEqualTo(substitution);
        assertThat(substitute.path("substitutedOff").isNull()).isTrue();
        assertThat(lineup.path("home").path("starters").get(1).path("rating").isNull()).isTrue();
        assertThat(lineup.path("away").path("starters").get(0).path("rating").isNull()).isTrue();

        UUID otherMatchId = UUID.fromString(SECOND_MATCH);
        owner.update("""
                UPDATE lmuml.match_player_stat_snapshots
                SET away_team_id = (SELECT away_team_id FROM lmuml.matches WHERE id = ?)
                WHERE match_id = ?
                """, otherMatchId, matchId);
        owner.update("""
                UPDATE lmuml.match_event_snapshots
                SET away_team_id = (SELECT away_team_id FROM lmuml.matches WHERE id = ?)
                WHERE match_id = ?
                """, otherMatchId, matchId);

        var guardedResponse = getLineups(FIRST_MATCH);
        assertThat(guardedResponse.statusCode()).isEqualTo(200);
        var guarded = json.readTree(guardedResponse.body()).path("home").path("starters").get(0);
        for (String field : new String[] {"rating", "goals", "assists", "substitutedOn", "substitutedOff"}) {
            assertThat(guarded.path(field).isNull()).as(field).isTrue();
        }
    }

    @Test
    void readsPlayerStatisticsWithOrderedPlayersForBothCurrentTeams() throws Exception {
        UUID matchId = UUID.fromString(FIRST_MATCH);
        var importer = new JdbcTemplate(new DriverManagerDataSource(POSTGRES.getJdbcUrl(),
                "lmuml_importer_test", "test-only-importer-password"));
        var missing = getPlayerStatistics(FIRST_MATCH);
        assertProblem(missing, 404, "Match player statistics not found");
        assertThat(missing.headers().firstValue("cache-control")).contains("no-store");
        assertProblem(getPlayerStatistics("1-2-3-4-5"), 400, "Invalid match ID");

        importer.update("""
                INSERT INTO lmuml.match_player_stat_snapshots (match_id, captured_at, home_team_id, away_team_id)
                SELECT id, TIMESTAMPTZ '2026-10-25 04:43:00+01', home_team_id, away_team_id
                FROM lmuml.matches WHERE id = ?
                """, matchId);
        importer.update("""
                INSERT INTO lmuml.match_player_statistics (match_id, side, position_index, provider_player_id,
                    name, shirt_number, position, minutes, rating, goals, assists, shots_total, shots_on_target,
                    passes_total, key_passes, tackles, saves)
                VALUES (?, 'HOME', 1, 901, 'Jakub Kowal', 28, 'DEFENDER', 79, 6.75, 0, 0, 0, 0, 33, 2, 7, NULL),
                       (?, 'HOME', 0, 902, 'Adrian Lis', 1, 'GOALKEEPER', 90, 8.50, NULL, 0, 0, 0, 28, 0, 0, 3)
                """, matchId, matchId);
        assertProblem(getPlayerStatistics(FIRST_MATCH), 404, "Match player statistics not found");

        importer.update("""
                INSERT INTO lmuml.match_player_statistics (match_id, side, position_index, provider_player_id,
                    name, position, goals)
                VALUES (?, 'AWAY', 0, 903, 'Adam Pawlak', 'UNKNOWN', 1)
                """, matchId);
        var response = getPlayerStatistics(FIRST_MATCH);
        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(response.headers().firstValue("cache-control")).contains("no-store");
        assertThat(json.readTree(response.body())).isEqualTo(json.readTree("""
                {"matchId":"%s","capturedAt":"2026-10-25T03:43:00Z","home":[
                    {"name":"Adrian Lis","photoUrl":null,"number":1,"position":"GOALKEEPER","minutes":90,"rating":8.50,
                     "goals":null,"assists":0,"shotsTotal":0,"shotsOnTarget":0,"passesTotal":28,"keyPasses":0,
                     "tackles":0,"saves":3},
                    {"name":"Jakub Kowal","photoUrl":null,"number":28,"position":"DEFENDER","minutes":79,"rating":6.75,
                     "goals":0,"assists":0,"shotsTotal":0,"shotsOnTarget":0,"passesTotal":33,"keyPasses":2,
                     "tackles":7,"saves":null}
                  ],"away":[
                    {"name":"Adam Pawlak","photoUrl":null,"number":null,"position":"UNKNOWN","minutes":null,"rating":null,
                     "goals":1,"assists":null,"shotsTotal":null,"shotsOnTarget":null,"passesTotal":null,
                     "keyPasses":null,"tackles":null,"saves":null}
                  ]}
                """.formatted(FIRST_MATCH)));
        assertThatThrownBy(() -> runtime.update("DELETE FROM lmuml.match_player_statistics WHERE match_id = ?", matchId))
                .isInstanceOf(DataAccessException.class);
        assertThatThrownBy(() -> importer.update("DELETE FROM lmuml.match_player_stat_snapshots WHERE match_id = ?", matchId))
                .isInstanceOf(DataAccessException.class);

        owner.update("""
                UPDATE lmuml.matches
                SET away_team_id = (SELECT away_team_id FROM lmuml.matches WHERE id = ?)
                WHERE id = ?
                """, UUID.fromString(SECOND_MATCH), matchId);
        assertProblem(getPlayerStatistics(FIRST_MATCH), 404, "Match player statistics not found");
    }

    @Test
    void returnsFixtureCaptureTimeOnlyForTheRequestedCompetitionAndSeason() throws Exception {
        owner.update("""
                INSERT INTO lmuml.api_football_snapshots (endpoint, league_id, season, captured_at, payload)
                SELECT endpoint, league_id, season, captured_at::timestamptz,
                    jsonb_build_object('get', endpoint, 'errors', '[]'::jsonb, 'privateMarker', true)
                FROM (VALUES ('fixtures', 9001, 2026, '2026-10-26T21:15:00+01:00'),
                             ('fixtures', 9001, 2028, '2028-10-26T21:30:00Z'),
                             ('fixtures', 9003, 2026, '2026-10-26T21:30:00Z'),
                             ('standings', 9001, 2026, '2026-10-26T21:40:00Z'),
                             ('leagues', 9001, 2026, '2026-10-26T21:50:00Z'))
                    AS snapshots(endpoint, league_id, season, captured_at)
                """);

        var response = get("demo-2026");
        assertThat(response.statusCode()).isEqualTo(200);
        var body = json.readTree(response.body());
        assertThat(body.path("fixturesCapturedAt").asString()).isEqualTo("2026-10-26T20:15:00Z");
        assertThat(body.path("matches").size()).isEqualTo(2);
        assertThat(response.body()).doesNotContain("privateMarker");
        assertThat(json.readTree(get("demo-2027").body()).path("fixturesCapturedAt").isNull()).isTrue();
        assertThat(json.readTree(get("other-demo-2026").body()).path("fixturesCapturedAt").isNull()).isTrue();
    }

    @Test
    @Timeout(40)
    void streamsTheSelectedSeasonsCatalogRevisionsAndRestoresThemOnReconnect() throws Exception {
        var updates = new UpdateListener();
        var socket = connectToUpdates(updates);
        var fixtureRevision = json.readTree("""
                {"type":"fixtures","fixturesRevision":0,"fixturesCapturedAt":"2026-10-26T20:15:00.123456Z","standingsCapturedAt":null}
                """);
        var catalogRevision = json.readTree("""
                {"type":"fixtures","fixturesRevision":1,"fixturesCapturedAt":"2026-10-26T20:15:00.123456Z",
                 "standingsCapturedAt":"2026-10-26T22:00:00.654321Z"}
                """);
        try {
            subscribe(socket, "demo-2026");
            assertThat(readUpdate(updates)).isEqualTo(json.readTree("""
                    {"type":"fixtures","fixturesRevision":0,"fixturesCapturedAt":null,"standingsCapturedAt":null}
                    """));

            owner.update("""
                    INSERT INTO lmuml.api_football_snapshots (endpoint, league_id, season, captured_at, payload)
                    SELECT endpoint, league_id, season, captured_at::timestamptz,
                        jsonb_build_object('get', endpoint, 'errors', '[]'::jsonb, 'privateMarker', true)
                    FROM (VALUES ('fixtures', 9001, 2026, '2026-10-26T21:15:00.123456+01:00'),
                                 ('fixtures', 9001, 2027, '2026-10-26T21:30:00Z'),
                                 ('fixtures', 9003, 2026, '2026-10-26T21:45:00Z'),
                                 ('standings', 9001, 2026, '2026-10-26T22:00:00Z'))
                        AS snapshots(endpoint, league_id, season, captured_at)
                    """);
            assertThat(readUpdate(updates)).isEqualTo(fixtureRevision);

            owner.update("""
                    INSERT INTO lmuml.season_fixture_refresh_times (season_id, captured_at, revision)
                    SELECT season_id, '2026-10-26T20:14:00Z', 1 FROM lmuml.matches WHERE id = ?
                    """, UUID.fromString(FIRST_MATCH));
            var delayed = readUpdate(updates);
            assertThat(delayed.path("fixturesCapturedAt")).isEqualTo(fixtureRevision.path("fixturesCapturedAt"));
            assertThat(delayed.path("fixturesRevision").asLong()).isOne();
            var rounds = json.readTree(get("demo-2026", "betting-rounds").body());
            assertThat(rounds.path("fixturesCapturedAt")).isEqualTo(delayed.path("fixturesCapturedAt"));
            assertThat(rounds.path("fixturesRevision")).isEqualTo(delayed.path("fixturesRevision"));

            owner.update("""
                    INSERT INTO lmuml.season_standings
                        (season_id, team_id, position, played, won, drawn, lost, goals_for, goals_against,
                         goal_difference, points, captured_at)
                    SELECT season_id, home_team_id, 1, 1, 1, 0, 0, 1, 0, 1, 3,
                           '2026-10-26T23:00:00.654321+01:00'::timestamptz
                    FROM lmuml.matches WHERE id = ?
                    """, UUID.fromString(FIRST_MATCH));
            assertThat(readUpdate(updates)).isEqualTo(catalogRevision);
            var catalog = json.readTree(get("demo-2026").body());
            assertThat(catalog.path("fixturesCapturedAt")).isEqualTo(catalogRevision.path("fixturesCapturedAt"));
            assertThat(catalog.path("fixturesRevision")).isEqualTo(catalogRevision.path("fixturesRevision"));
            assertThat(catalog.path("standings").path("capturedAt"))
                    .isEqualTo(catalogRevision.path("standingsCapturedAt"));
        } finally {
            socket.abort();
        }

        var reconnected = new UpdateListener();
        var newSocket = connectToUpdates(reconnected);
        try {
            subscribe(newSocket, "demo-2026");
            assertThat(readUpdate(reconnected)).isEqualTo(catalogRevision);
            subscribe(newSocket, "demo-2027");
            assertThat(readUpdate(reconnected)).isEqualTo(json.readTree("""
                    {"type":"fixtures","fixturesRevision":0,"fixturesCapturedAt":"2026-10-26T21:30:00Z","standingsCapturedAt":null}
                    """));
        } finally {
            newSocket.abort();
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {"not-json", "{\"type\":\"subscribe\",\"seasonCode\":\"missing\"}"})
    void closesInvalidSeasonSubscriptions(String message) throws Exception {
        var updates = new UpdateListener();
        var socket = connectToUpdates(updates);
        try {
            socket.sendText(message, true).get(5, TimeUnit.SECONDS);
            assertThat(updates.closeCode.get(5, TimeUnit.SECONDS)).isEqualTo(1008);
            assertThat(updates.messages).isEmpty();
        } finally {
            socket.abort();
        }
    }

    @Test
    void rejectsWebSocketHandshakesFromOtherOrigins() {
        assertThatThrownBy(() -> http.newWebSocketBuilder()
                .connectTimeout(Duration.ofSeconds(5))
                .header("Origin", "https://example.org")
                .buildAsync(updatesUri(), new UpdateListener())
                .get(5, TimeUnit.SECONDS))
                .hasCauseInstanceOf(WebSocketHandshakeException.class)
                .satisfies(failure -> assertThat(((WebSocketHandshakeException) failure.getCause())
                        .getResponse().statusCode()).isEqualTo(403));
    }

    private WebSocket connectToUpdates(UpdateListener listener) throws Exception {
        return http.newWebSocketBuilder()
                .connectTimeout(Duration.ofSeconds(5))
                .header("Origin", "http://127.0.0.1:" + port)
                .buildAsync(updatesUri(), listener)
                .get(5, TimeUnit.SECONDS);
    }

    private URI updatesUri() {
        return URI.create("ws://127.0.0.1:" + port + "/api/v1/season-updates");
    }

    private void subscribe(WebSocket socket, String seasonCode) throws Exception {
        socket.sendText(json.writeValueAsString(Map.of("type", "subscribe", "seasonCode", seasonCode)), true)
                .get(5, TimeUnit.SECONDS);
    }

    private JsonNode readUpdate(UpdateListener listener) throws InterruptedException {
        String message = listener.messages.poll(8, TimeUnit.SECONDS);
        assertThat(message).as("fixture revision received over WebSocket").isNotNull();
        return json.readTree(message);
    }

    private static final class UpdateListener implements WebSocket.Listener {
        private final BlockingQueue<String> messages = new LinkedBlockingQueue<>();
        private final CompletableFuture<Integer> closeCode = new CompletableFuture<>();
        private final StringBuilder text = new StringBuilder();

        @Override
        public CompletionStage<?> onText(WebSocket socket, CharSequence data, boolean last) {
            text.append(data);
            if (last) {
                messages.add(text.toString());
                text.setLength(0);
            }
            socket.request(1);
            return null;
        }

        @Override
        public CompletionStage<?> onClose(WebSocket socket, int statusCode, String reason) {
            closeCode.complete(statusCode);
            return null;
        }
    }

    @Test
    void returnsImportedStandingsInProviderOrderWithoutRecalculatingPoints() throws Exception {
        owner.update("""
                INSERT INTO lmuml.season_standings
                    (season_id, team_id, position, played, won, drawn, lost, goals_for, goals_against,
                     goal_difference, points, form, captured_at)
                SELECT s.id, t.id, row.position, 2, row.won, 1, row.lost, row.goals_for, row.goals_against,
                    row.goal_difference, row.points, row.form, '2026-10-30T15:00:00Z'
                FROM lmuml.seasons s
                JOIN (VALUES (201, 2, 0, 1, 1, 3, -2, -1, NULL),
                             (202, 1, 1, 0, 3, 1, 2, 4, 'WD'))
                    AS row(provider_id, position, won, lost, goals_for, goals_against, goal_difference, points, form)
                    ON TRUE
                JOIN lmuml.teams t ON t.api_football_id = row.provider_id
                WHERE s.code = 'demo-2026'
                """);
        HttpResponse<String> response = get("demo-2026");
        assertThat(response.statusCode()).isEqualTo(200);
        JsonNode standings = json.readTree(response.body()).path("standings");
        assertThat(standings.path("capturedAt").asString()).isEqualTo("2026-10-30T15:00:00Z");
        JsonNode rows = standings.path("rows");
        assertThat(rows.size()).isEqualTo(2);
        assertThat(rows.get(0).path("position").asInt()).isEqualTo(1);
        assertThat(rows.get(0).path("team").path("name").asString()).isEqualTo("KS Południe");
        assertThat(rows.get(0).path("form").asString()).isEqualTo("WD");
        assertThat(rows.get(0).path("goalsFor").asInt()).isEqualTo(3);
        assertThat(rows.get(1).path("position").asInt()).isEqualTo(2);
        assertThat(rows.get(1).path("points").asInt()).isEqualTo(-1);
        assertThat(rows.get(1).path("goalDifference").asInt()).isEqualTo(-2);
        assertThat(rows.get(1).path("form").isNull()).isTrue();
        assertThat(json.readTree(get("demo-2027").body()).path("standings").isNull()).isTrue();
        assertThatThrownBy(() -> runtime.update("DELETE FROM lmuml.season_standings"))
                .isInstanceOf(DataAccessException.class);
    }

    @Test
    void distinguishesEmptySeasonFromUnknownSeason() throws Exception {
        HttpResponse<String> empty = get("other-demo-2026");
        assertThat(empty.statusCode()).isEqualTo(200);
        JsonNode body = json.readTree(empty.body());
        assertThat(body.path("season").path("code").asString()).isEqualTo("other-demo-2026");
        assertThat(body.path("competition").path("code").asString()).isEqualTo("demo-league");
        assertThat(body.path("matches").isArray()).isTrue();
        assertThat(body.path("matches").size()).isZero();
        assertProblem(get("missing-2026"), 404, "Season not found");
    }

    @Test
    void servesOfficialHistoryForTheRequestedTeamAndSeason() throws Exception {
        String teamId = owner.queryForObject("SELECT id FROM lmuml.teams WHERE api_football_id = 201", UUID.class)
                .toString();
        owner.update("""
                INSERT INTO lmuml.season_standings_history (season_id, team_id, captured_at, position, played, points)
                SELECT season.id, team.id, snapshot.time::timestamptz, snapshot.position, snapshot.played, snapshot.points
                FROM lmuml.seasons season
                JOIN (VALUES ('demo-2026', 201, '2026-10-25T10:00:00Z', 2, 2, 3),
                             ('demo-2026', 201, '2026-10-24T10:00:00Z', 5, 1, 0),
                             ('demo-2026', 202, '2026-10-25T10:00:00Z', 4, 2, 0),
                             ('demo-2027', 201, '2026-10-25T10:00:00Z', 1, 1, 3))
                    AS snapshot(season_code, provider_team, time, position, played, points)
                    ON snapshot.season_code = season.code
                JOIN lmuml.teams team ON team.api_football_id = snapshot.provider_team
                """);
        var mvc = MockMvcBuilders.webAppContextSetup(webContext).build();
        mvc.perform(MockMvcRequestBuilders.get(PATH + "demo-2026/standings-history").param("teamId", teamId))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.seasonCode").value("demo-2026"))
                .andExpect(jsonPath("$.teamId").value(teamId))
                .andExpect(jsonPath("$.observations.length()").value(2))
                .andExpect(jsonPath("$.observations[0].capturedAt").value("2026-10-24T10:00:00Z"))
                .andExpect(jsonPath("$.observations[0].position").value(5))
                .andExpect(jsonPath("$.observations[1].position").value(2))
                .andExpect(jsonPath("$.observations[1].played").value(2))
                .andExpect(jsonPath("$.observations[1].points").value(3));
        mvc.perform(MockMvcRequestBuilders.get(PATH + "demo-2026/standings-history").param("teamId", "bad"))
                .andExpect(status().isBadRequest());
        mvc.perform(MockMvcRequestBuilders.get(PATH + "missing-2026/standings-history").param("teamId", teamId))
                .andExpect(status().isNotFound());
        mvc.perform(MockMvcRequestBuilders.get(PATH + "other-demo-2026/standings-history").param("teamId", teamId))
                .andExpect(status().isOk()).andExpect(jsonPath("$.observations").isEmpty());
    }

    @Test
    void returnsOnlyPublishedRoundsWithTheirSavedMatchesAndFinalReservation() throws Exception {
        String firstRound = "50000000-0000-0000-0000-000000000001";
        String latestRound = "50000000-0000-0000-0000-000000000002";
        String draftRound = "50000000-0000-0000-0000-000000000003";
        String draftMatch = "30000000-0000-0000-0000-000000000004";
        owner.update("""
                INSERT INTO lmuml.matches (id, season_id, api_football_id, api_round, provider_status, home_team_id, away_team_id)
                SELECT ?, season_id, 7004, 'League Stage - 2', 'TBD', home_team_id, away_team_id
                FROM lmuml.matches WHERE id = ?
                """, UUID.fromString(draftMatch), UUID.fromString(FIRST_MATCH));
        owner.update("""
                INSERT INTO lmuml.betting_rounds (id, season_id, number, published_at)
                VALUES (?, '10000000-0000-0000-0000-000000000001', 1, '2026-10-10T12:00:00Z'),
                       (?, '10000000-0000-0000-0000-000000000001', 2, '2026-10-20T12:00:00Z'),
                       (?, '10000000-0000-0000-0000-000000000001', 3, NULL)
                """, UUID.fromString(firstRound), UUID.fromString(latestRound), UUID.fromString(draftRound));
        owner.update("""
                INSERT INTO lmuml.betting_round_groups (season_id, group_key, tournament_round, betting_round_id)
                VALUES ('10000000-0000-0000-0000-000000000001', 'round:League Stage - 1', 'League Stage - 1', ?),
                       ('10000000-0000-0000-0000-000000000001', 'quarter-final:first-leg', 'Quarter-finals', ?),
                       ('10000000-0000-0000-0000-000000000001', 'final', 'Final', ?),
                       ('10000000-0000-0000-0000-000000000001', 'round:League Stage - 2', 'League Stage - 2', ?)
                """, UUID.fromString(firstRound), UUID.fromString(latestRound), UUID.fromString(latestRound),
                UUID.fromString(draftRound));
        owner.update("""
                INSERT INTO lmuml.betting_round_matches (match_id, season_id, group_key)
                VALUES (?, '10000000-0000-0000-0000-000000000001', 'round:League Stage - 1'),
                       (?, '10000000-0000-0000-0000-000000000001', 'quarter-final:first-leg'),
                       (?, '10000000-0000-0000-0000-000000000001', 'round:League Stage - 2')
                """, UUID.fromString(FIRST_MATCH), UUID.fromString(SECOND_MATCH), UUID.fromString(draftMatch));

        var response = get("demo-2026", "betting-rounds");
        assertThat(response.statusCode()).isEqualTo(200);
        var body = json.readTree(response.body());
        var catalog = json.readTree(get("demo-2026").body());
        assertThat(body.path("season")).isEqualTo(catalog.path("season"));
        assertThat(body.path("competition")).isEqualTo(catalog.path("competition"));
        var rounds = body.path("rounds");
        assertThat(rounds.size()).isEqualTo(2);
        assertThat(rounds.get(0).path("id").asString()).isEqualTo(latestRound);
        assertThat(rounds.get(0).path("number").asInt()).isEqualTo(2);
        assertThat(rounds.get(0).path("name").asString()).isEqualTo("Runda 2");
        assertThat(rounds.get(0).path("publishedAt").asString()).isEqualTo("2026-10-20T12:00:00Z");
        assertThat(rounds.get(0).path("awaitingFinal").asBoolean()).isTrue();
        assertThat(rounds.get(0).path("matches").size()).isEqualTo(1);
        assertThat(rounds.get(0).path("matches").get(0)).isEqualTo(catalog.path("matches").get(1));
        assertThat(rounds.get(1).path("id").asString()).isEqualTo(firstRound);
        assertThat(rounds.get(1).path("awaitingFinal").asBoolean()).isFalse();
        assertThat(rounds.get(1).path("matches").size()).isEqualTo(1);
        assertThat(rounds.get(1).path("matches").get(0)).isEqualTo(catalog.path("matches").get(0));
        assertThat(response.body()).doesNotContain(draftRound, draftMatch, "Runda 3", "groupKey");

        // The provider cancelled the final and listed it again; the second one decides whether it can still be added.
        for (var status : List.of("CANC", "NS")) {
            owner.update("""
                    INSERT INTO lmuml.matches (id, season_id, api_football_id, api_round, provider_status,
                        home_team_id, away_team_id, kickoff_at)
                    SELECT gen_random_uuid(), season_id, ?, 'Final', ?, home_team_id, away_team_id, now() + interval '1 day'
                    FROM lmuml.matches WHERE id = ?
                    """, status.equals("CANC") ? 7104 : 7105, status, UUID.fromString(FIRST_MATCH));
            assertThat(json.readTree(get("demo-2026", "betting-rounds").body()).path("rounds").get(0)
                    .path("awaitingFinal").asBoolean()).as(status).isEqualTo(status.equals("NS"));
        }
        owner.update("UPDATE lmuml.matches SET provider_status = '1H' WHERE api_football_id = 7105");
        assertThat(json.readTree(get("demo-2026", "betting-rounds").body()).path("rounds").get(0)
                .path("awaitingFinal").asBoolean()).isFalse();

        // An old entry with other teams, which the last full import no longer listed, does not reopen the question.
        owner.update("UPDATE lmuml.matches SET provider_observed_at = '2026-10-21T04:00:00Z'");
        owner.update("""
                UPDATE lmuml.matches SET provider_status = 'NS', provider_observed_at = '2026-10-20T04:00:00Z',
                    away_team_id = (SELECT id FROM lmuml.teams WHERE id NOT IN (home_team_id, away_team_id) ORDER BY id LIMIT 1)
                WHERE api_football_id = 7104
                """);
        assertThat(json.readTree(get("demo-2026", "betting-rounds").body()).path("rounds").get(0)
                .path("awaitingFinal").asBoolean()).isFalse();
    }

    @Test
    void revealsOnlyPregameForecastsForStartedFixturesWithTheirOriginalTeamsAndKickoff() throws Exception {
        publishPreviewRound();
        owner.update("""
                INSERT INTO lmuml.match_model_forecasts
                    (match_id, home_team_id, away_team_id, kickoff_at, captured_at, home_percent, draw_percent, away_percent)
                SELECT id, home_team_id, away_team_id, kickoff_at, kickoff_at - interval '1 hour', 46, 26, 28
                FROM lmuml.matches WHERE id IN (?, ?)
                """, UUID.fromString(FIRST_MATCH), UUID.fromString(SECOND_MATCH));
        var capturedAt = owner.queryForObject("""
                SELECT captured_at FROM lmuml.match_model_forecasts WHERE match_id = ?
                """, OffsetDateTime.class, UUID.fromString(SECOND_MATCH)).toInstant();

        var response = get("demo-2026", "betting-rounds");
        assertThat(response.statusCode()).isEqualTo(200);
        var forecasts = json.readTree(response.body()).at("/rounds/0/modelForecasts");
        assertThat(forecasts.size()).isOne();
        assertThat(forecasts.get(0)).isEqualTo(json.readTree("""
                {"matchId":"%s","capturedAt":"%s","home":46,"draw":26,"away":28}
                """.formatted(SECOND_MATCH, capturedAt)));

        owner.update("UPDATE lmuml.matches SET provider_status = 'PST' WHERE id = ?", UUID.fromString(SECOND_MATCH));
        assertThat(json.readTree(get("demo-2026", "betting-rounds").body()).at("/rounds/0/modelForecasts").isMissingNode())
                .isTrue();

        owner.update("""
                UPDATE lmuml.matches SET provider_status = 'FT', kickoff_at = kickoff_at + interval '1 hour'
                WHERE id = ?
                """, UUID.fromString(SECOND_MATCH));
        assertThat(json.readTree(get("demo-2026", "betting-rounds").body()).at("/rounds/0/modelForecasts").isMissingNode())
                .isTrue();

        owner.update("""
                UPDATE lmuml.matches m
                SET kickoff_at = f.kickoff_at, away_team_id = '20000000-0000-0000-0000-000000000001'
                FROM lmuml.match_model_forecasts f WHERE m.id = f.match_id AND m.id = ?
                """, UUID.fromString(SECOND_MATCH));
        assertThat(json.readTree(get("demo-2026", "betting-rounds").body()).at("/rounds/0/modelForecasts").isMissingNode())
                .isTrue();
    }

    @Test
    void includesCompactContextForOpenMatchesWithoutReturningPlayerDetails() throws Exception {
        publishPreviewRound();
        owner.update("""
                INSERT INTO lmuml.match_preview_team_form (season_id, team_provider_id, captured_at, recent_form)
                VALUES ('10000000-0000-0000-0000-000000000001', 201, statement_timestamp(), 'WWD'),
                       ('10000000-0000-0000-0000-000000000001', 202, statement_timestamp() + interval '2 days', 'LD'),
                       ('10000000-0000-0000-0000-000000000001', 203, statement_timestamp() - interval '2 days', 'D'),
                       ('10000000-0000-0000-0000-000000000003', 202, statement_timestamp(), 'WL')
                """);
        owner.update("""
                INSERT INTO lmuml.match_preview_absences
                    (match_id, home_team_provider_id, away_team_provider_id, captured_at, items)
                VALUES (?, 201, 202, statement_timestamp(), '[
                    {"side":"HOME","status":"MISSING","playerName":"Detailed player one"},
                    {"side":"HOME","status":"MISSING","playerName":"Detailed player two"},
                    {"side":"AWAY","status":"QUESTIONABLE","playerName":"Detailed player three"},
                    {"side":"AWAY","status":"UNKNOWN","playerName":"Detailed player four"}
                ]')
                """, UUID.fromString(FIRST_MATCH));

        var response = get("demo-2026", "betting-rounds");
        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(response.body()).doesNotContain("Detailed player");
        var summaries = json.readTree(response.body()).at("/rounds/0/previewSummaries");
        assertThat(summaries.size()).isOne();
        assertThat(summaries.get(0)).isEqualTo(json.readTree("""
                {"matchId":"%s","lineupsAvailable":false,
                 "home":{"form":"WWD","leaguePosition":null,"missing":2,"questionable":0,"recentMatches":[]},
                 "away":{"form":null,"leaguePosition":null,"missing":0,"questionable":1,"recentMatches":[]}}
                """.formatted(FIRST_MATCH)));

        owner.update("""
                UPDATE lmuml.matches SET away_team_id = '20000000-0000-0000-0000-000000000004' WHERE id = ?
                """, UUID.fromString(FIRST_MATCH));
        var corrected = json.readTree(get("demo-2026", "betting-rounds").body()).at("/rounds/0/previewSummaries/0");
        assertThat(corrected.at("/home/form").asString()).isEqualTo("WWD");
        assertThat(corrected.at("/home/missing").isNull()).isTrue();
        assertThat(corrected.at("/away/questionable").isNull()).isTrue();

        owner.update("UPDATE lmuml.matches SET provider_status = '1H' WHERE id = ?", UUID.fromString(FIRST_MATCH));
        var active = json.readTree(get("demo-2026", "betting-rounds").body());
        assertThat(active.at("/rounds/0").has("previewSummaries")).isFalse();
    }

    @Test
    void includesRecentMatchesWithoutTournamentFormAndExcludesInapplicableSnapshots() throws Exception {
        publishPreviewRound();
        var first = new RecentTeamMatch(8001, "League Rival", "https://example.test/crest.png", "Domestic League",
                Instant.parse("2025-11-06T18:30:00Z"), 2, 1, RecentTeamMatch.Result.WIN, null, null);
        var second = new RecentTeamMatch(8002, "Cup Rival", null, "Domestic Cup",
                Instant.parse("2025-11-09T19:00:00Z"), 2, 2, RecentTeamMatch.Result.LOSS, 3, 4);
        var future = new RecentTeamMatch(8003, "Future opponent", null, "Champions League",
                Instant.now().plus(Duration.ofDays(3)), 1, 0, RecentTeamMatch.Result.WIN, null, null);
        owner.update("""
                INSERT INTO lmuml.match_preview_team_recent_matches (season_id, team_provider_id, captured_at, items)
                VALUES ('10000000-0000-0000-0000-000000000001', 201, statement_timestamp(), CAST(? AS jsonb)),
                       ('10000000-0000-0000-0000-000000000001', 202, statement_timestamp() + interval '2 days', CAST(? AS jsonb)),
                       ('10000000-0000-0000-0000-000000000003', 202, statement_timestamp(), CAST(? AS jsonb)),
                       ('10000000-0000-0000-0000-000000000001', 203, statement_timestamp() - interval '2 days', CAST(? AS jsonb))
                """, json.writeValueAsString(List.of(first, second, future)), json.writeValueAsString(List.of(first)),
                json.writeValueAsString(List.of(first)), json.writeValueAsString(List.of(first)));

        var response = get("demo-2026", "betting-rounds");
        assertThat(response.statusCode()).isEqualTo(200);
        var summaries = json.readTree(response.body()).at("/rounds/0/previewSummaries");
        assertThat(summaries.size()).isOne();
        var summary = summaries.get(0);
        assertThat(summary.path("matchId").asString()).isEqualTo(FIRST_MATCH);
        assertThat(summary.at("/home/form").isNull()).isTrue();
        assertThat(summary.at("/away/recentMatches").isEmpty()).isTrue();
        assertThat(summary.at("/home/recentMatches")).isEqualTo(json.readTree("""
                [{"fixtureId":8001,"opponentName":"League Rival","opponentLogoUrl":"https://example.test/crest.png",
                  "competition":"Domestic League","kickoffAt":"2025-11-06T18:30:00Z","goalsFor":2,"goalsAgainst":1,
                  "result":"W","penaltyGoalsFor":null,"penaltyGoalsAgainst":null},
                 {"fixtureId":8002,"opponentName":"Cup Rival","opponentLogoUrl":null,"competition":"Domestic Cup",
                  "kickoffAt":"2025-11-09T19:00:00Z","goalsFor":2,"goalsAgainst":2,
                  "result":"L","penaltyGoalsFor":3,"penaltyGoalsAgainst":4}]
                """));
    }

    @Test
    void announcesLineupsBeforeKickoffOnlyWhenBothStartingElevensMatchTheCurrentTeams() throws Exception {
        publishPreviewRound();
        var match = UUID.fromString(FIRST_MATCH);
        owner.update("""
                INSERT INTO lmuml.match_lineups (match_id, side, team_id, captured_at)
                SELECT id, 'HOME', home_team_id, TIMESTAMPTZ '2026-10-25 04:43:00+01' FROM lmuml.matches WHERE id = ?
                UNION ALL
                SELECT id, 'AWAY', away_team_id, TIMESTAMPTZ '2026-10-25 04:43:00+01' FROM lmuml.matches WHERE id = ?
                """, match, match);
        owner.update("""
                INSERT INTO lmuml.match_lineup_players (match_id, side, starter, position_index, player_name, position)
                VALUES (?, 'HOME', TRUE, 0, 'Adrian Lis', 'GOALKEEPER'), (?, 'AWAY', FALSE, 0, 'Adam Pawlak', 'UNKNOWN')
                """, match, match);
        assertThat(firstPublishedRound().has("previewSummaries")).isFalse();

        owner.update("""
                INSERT INTO lmuml.match_lineup_players (match_id, side, starter, position_index, player_name, position)
                VALUES (?, 'AWAY', TRUE, 0, 'Jan Sowa', 'GOALKEEPER')
                """, match);
        var summaries = firstPublishedRound().path("previewSummaries");
        assertThat(summaries.size()).isOne();
        assertThat(summaries.at("/0/matchId").asString()).isEqualTo(FIRST_MATCH);
        assertThat(summaries.at("/0/lineupsAvailable").asBoolean()).isTrue();

        owner.update("UPDATE lmuml.matches SET away_team_id = '20000000-0000-0000-0000-000000000004' WHERE id = ?", match);
        assertThat(firstPublishedRound().has("previewSummaries")).isFalse();
    }

    @Test
    void showsARecentDomesticLeaguePositionAndHidesAnOutdatedOne() throws Exception {
        publishPreviewRound();
        owner.update("""
                INSERT INTO lmuml.match_preview_team_league_positions
                    (season_id, team_provider_id, captured_at, league_name, position)
                VALUES ('10000000-0000-0000-0000-000000000001', 201, statement_timestamp() - interval '2 days', 'La Liga', 3),
                       ('10000000-0000-0000-0000-000000000001', 202, statement_timestamp() - interval '4 days', 'Serie A', 1)
                """);

        var summary = firstPublishedRound().at("/previewSummaries/0");
        assertThat(summary.path("matchId").asString()).isEqualTo(FIRST_MATCH);
        assertThat(summary.at("/home/leaguePosition"))
                .isEqualTo(json.readTree("{\"leagueName\":\"La Liga\",\"position\":3}"));
        assertThat(summary.at("/away/leaguePosition").isNull()).isTrue();
    }

    private JsonNode firstPublishedRound() throws Exception {
        return json.readTree(get("demo-2026", "betting-rounds").body()).at("/rounds/0");
    }

    private void publishPreviewRound() {
        owner.update("""
                INSERT INTO lmuml.betting_rounds (id, season_id, number, published_at)
                VALUES ('50000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001',
                        1, statement_timestamp())
                """);
        owner.update("""
                INSERT INTO lmuml.betting_round_groups (season_id, group_key, tournament_round, betting_round_id)
                VALUES ('10000000-0000-0000-0000-000000000001', 'round:League Stage - 1', 'League Stage - 1',
                        '50000000-0000-0000-0000-000000000001'),
                       ('10000000-0000-0000-0000-000000000001', 'quarter-final:first-leg', 'Quarter-finals',
                        '50000000-0000-0000-0000-000000000001')
                """);
        owner.update("""
                INSERT INTO lmuml.betting_round_matches (match_id, season_id, group_key)
                VALUES (?, '10000000-0000-0000-0000-000000000001', 'round:League Stage - 1'),
                       (?, '10000000-0000-0000-0000-000000000001', 'quarter-final:first-leg')
                """, UUID.fromString(FIRST_MATCH), UUID.fromString(SECOND_MATCH));
        owner.update("""
                UPDATE lmuml.matches SET kickoff_at = statement_timestamp() + interval '1 day' WHERE id = ?
                """, UUID.fromString(FIRST_MATCH));
        owner.update("""
                UPDATE lmuml.matches SET kickoff_at = statement_timestamp() - interval '1 day' WHERE id = ?
                """, UUID.fromString(SECOND_MATCH));
    }

    @Test
    void distinguishesSeasonWithoutPublishedRoundsFromUnknownOrMalformedSeason() throws Exception {
        var empty = get("demo-2027", "betting-rounds");
        assertThat(empty.statusCode()).isEqualTo(200);
        var body = json.readTree(empty.body());
        assertThat(body.path("season").path("code").asString()).isEqualTo("demo-2027");
        assertThat(body.path("rounds").isArray()).isTrue();
        assertThat(body.path("rounds").size()).isZero();
        assertProblem(get("missing-2026", "betting-rounds"), 404, "Season not found");
        assertProblem(get("INVALID", "betting-rounds"), 400, "Invalid season code");
    }

    @Test
    void rejectsMalformedSeasonCodesBeforeQuerying() throws Exception {
        for (String code : new String[] {"DEMO", "demo_2026", "demo--2026", "-demo", "a".repeat(65), "demo%27"}) {
            assertProblem(get(code), 400, "Invalid season code");
        }
        assertProblem(get("a".repeat(64)), 404, "Season not found");
    }

    @Test
    void sortsEqualKickoffsByUuidAndUnknownKickoffsLast() throws Exception {
        owner.update("UPDATE lmuml.matches SET kickoff_at = '2026-10-25T00:30:00Z' WHERE id = ?", UUID.fromString(SECOND_MATCH));
        owner.update("""
                INSERT INTO lmuml.matches (id, season_id, api_football_id, provider_status, home_team_id, away_team_id, kickoff_at)
                SELECT '30000000-0000-0000-0000-000000000005', season_id, 7005, 'NS', home_team_id, away_team_id, kickoff_at
                FROM lmuml.matches WHERE id = ?
                """, UUID.fromString(FIRST_MATCH));
        owner.update("""
                INSERT INTO lmuml.matches (id, season_id, api_football_id, provider_status, home_team_id, away_team_id)
                SELECT '30000000-0000-0000-0000-000000000004', season_id, 7004, 'TBD', home_team_id, away_team_id
                FROM lmuml.matches WHERE id = ?
                """, UUID.fromString(FIRST_MATCH));
        JsonNode matches = json.readTree(get("demo-2026").body()).path("matches");
        assertThat(matches.size()).isEqualTo(4);
        assertThat(matches.get(0).path("id").asString()).isEqualTo(FIRST_MATCH);
        assertThat(matches.get(1).path("id").asString()).isEqualTo(SECOND_MATCH);
        assertThat(matches.get(2).path("id").asString()).endsWith("000005");
        assertThat(matches.get(3).path("id").asString()).endsWith("000004");
        assertThat(matches.get(3).path("kickoffAt").isNull()).isTrue();
        assertThat(matches.get(3).path("status").path("state").asString()).isEqualTo("TIME_UNCONFIRMED");
    }

    @Test
    void preservesUnknownStatusNullableTimeAndPartialScoreWithoutInventingZeros() throws Exception {
        owner.update("""
                UPDATE lmuml.matches SET kickoff_at = NULL, api_round = NULL,
                    provider_status = 'FUTURE_PROVIDER_STATE', fulltime_home = 1, fulltime_away = NULL
                WHERE id = ?
                """, UUID.fromString(FIRST_MATCH));
        JsonNode match = json.readTree(get("demo-2026").body()).path("matches").get(1);
        assertThat(match.path("id").asString()).isEqualTo(FIRST_MATCH);
        assertThat(match.path("kickoffAt").isNull()).isTrue();
        assertThat(match.path("tournamentRound").isNull()).isTrue();
        assertThat(match.path("status").path("state").asString()).isEqualTo("UNKNOWN");
        assertThat(match.path("status").path("finishType").isNull()).isTrue();
        assertThat(match.path("status").path("elapsedMinutes").isNull()).isTrue();
        assertThat(match.path("homeWinner").isNull()).isTrue();
        assertThat(match.path("scores").path("regulationTime").path("home").asInt()).isEqualTo(1);
        assertThat(match.path("scores").path("regulationTime").path("away").isNull()).isTrue();
        assertThat(match.path("scores").path("total").path("home").isNull()).isTrue();
    }

    @Test
    void distinguishesRealScorelessDrawFromMissingScore() throws Exception {
        owner.update("""
                UPDATE lmuml.matches SET provider_status = 'FT', home_goals = 0, away_goals = 0,
                    fulltime_home = 0, fulltime_away = 0 WHERE id = ?
                """, UUID.fromString(FIRST_MATCH));
        JsonNode matches = json.readTree(get("demo-2026").body()).path("matches");
        assertThat(matches.get(0).path("scores").path("total").path("home").isInt()).isTrue();
        assertThat(matches.get(0).path("scores").path("total").path("home").asInt()).isZero();
        assertThat(matches.get(0).path("scores").path("total").path("away").asInt()).isZero();
        assertThat(matches.get(0).path("status").path("finishType").asString()).isEqualTo("REGULATION_TIME");
        assertThat(matches.get(1).path("scores").path("total").path("home").isNull()).isTrue();
    }

    @ParameterizedTest
    @ValueSource(strings = {"AET", "PEN"})
    void keepsRegulationTimeExtraTimePenaltiesAndReportedWinnerSeparate(String providerStatus) throws Exception {
        owner.update("""
                UPDATE lmuml.matches SET provider_status = ?, home_goals = 1, away_goals = 1,
                    halftime_home = 0, halftime_away = 0, fulltime_home = 1, fulltime_away = 0,
                    extratime_home = 0, extratime_away = 1, penalty_home = 5, penalty_away = 4,
                    elapsed_minutes = 120, extra_minutes = 7, home_winner = true, away_winner = false
                WHERE id = ?
                """, providerStatus, UUID.fromString(FIRST_MATCH));
        JsonNode match = json.readTree(get("demo-2026").body()).path("matches").get(0);
        JsonNode scores = match.path("scores");
        assertThat(scores.path("total").path("home").asInt()).isEqualTo(1);
        assertThat(scores.path("total").path("away").asInt()).isEqualTo(1);
        assertThat(scores.path("halfTime").path("home").asInt()).isZero();
        assertThat(scores.path("regulationTime").path("home").asInt()).isEqualTo(1);
        assertThat(scores.path("regulationTime").path("away").asInt()).isZero();
        assertThat(scores.path("extraTime").path("home").asInt()).isZero();
        assertThat(scores.path("extraTime").path("away").asInt()).isEqualTo(1);
        assertThat(scores.path("penalties").path("home").asInt()).isEqualTo(5);
        assertThat(scores.path("penalties").path("away").asInt()).isEqualTo(4);
        assertThat(match.path("homeWinner").asBoolean()).isTrue();
        assertThat(match.path("awayWinner").asBoolean()).isFalse();
        assertThat(match.path("status").path("state").asString()).isEqualTo("FINISHED");
        assertThat(match.path("status").path("finishType").asString())
                .isEqualTo(providerStatus.equals("AET") ? "EXTRA_TIME" : "PENALTIES");
        assertThat(match.path("status").path("elapsedMinutes").asInt()).isEqualTo(120);
        assertThat(match.path("status").path("extraMinutes").asInt()).isEqualTo(7);
    }

    @Test
    void returnsSafeServiceUnavailableDuringDatabaseOutageAndRecovers() throws Exception {
        assertThat(get("demo-2026").statusCode()).isEqualTo(200);
        POSTGRES.getDockerClient().pauseContainerCmd(POSTGRES.getContainerId()).exec();
        try {
            // Validation is independent of database availability.
            assertProblem(get("INVALID"), 400, "Invalid season code");
            assertProblem(get("demo-2026"), 503, "Match data unavailable");
        } finally {
            POSTGRES.getDockerClient().unpauseContainerCmd(POSTGRES.getContainerId()).exec();
            await().atMost(Duration.ofSeconds(30)).pollInterval(Duration.ofMillis(250))
                    .untilAsserted(() -> assertThat(get("demo-2026").statusCode()).isEqualTo(200));
        }
    }

    @Test
    void returnsSafeInternalErrorForBrokenSchemaInsteadOfClaimingTemporaryOutage() throws Exception {
        owner.execute("ALTER TABLE lmuml.matches RENAME COLUMN api_round TO temporarily_missing_round");
        try {
            assertProblem(get("demo-2026"), 500, "Match data could not be read");
        } finally {
            owner.execute("ALTER TABLE lmuml.matches RENAME COLUMN temporarily_missing_round TO api_round");
        }
    }

    private void assertProblem(HttpResponse<String> response, int status, String title) {
        assertThat(response.statusCode()).isEqualTo(status);
        assertThat(response.headers().firstValue("content-type").orElseThrow()).startsWith("application/problem+json");
        JsonNode problem = json.readTree(response.body());
        assertThat(problem.path("status").asInt()).isEqualTo(status);
        assertThat(problem.path("title").asString()).isEqualTo(title);
        assertThat(problem.path("detail").asString()).isNotBlank();
        assertThat(response.body()).doesNotContain("SELECT ", "lmuml_app", "jdbc:", "password", "PSQLException",
                "stackTrace", "test-only-", "api_round", "Connection refused");
    }

    private HttpResponse<String> get(String seasonCode) throws Exception {
        return get(seasonCode, "matches");
    }

    private HttpResponse<String> get(String seasonCode, String resource) throws Exception {
        return getPath(PATH + seasonCode + "/" + resource);
    }

    private HttpResponse<String> getStatistics(String matchId) throws Exception {
        return getPath("/api/v1/matches/" + matchId + "/statistics");
    }

    private HttpResponse<String> getEvents(String matchId) throws Exception {
        return getPath("/api/v1/matches/" + matchId + "/events");
    }

    private HttpResponse<String> getLineups(String matchId) throws Exception {
        return getPath("/api/v1/matches/" + matchId + "/lineups");
    }

    private HttpResponse<String> getPlayerStatistics(String matchId) throws Exception {
        return getPath("/api/v1/matches/" + matchId + "/player-statistics");
    }

    private HttpResponse<String> getPath(String path) throws Exception {
        HttpRequest request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path))
                .timeout(Duration.ofSeconds(8)).GET().build();
        return http.send(request, HttpResponse.BodyHandlers.ofString());
    }

    private static DriverManagerDataSource migrationDataSource() {
        return new DriverManagerDataSource(POSTGRES.getJdbcUrl(), "lmuml_migrator_test", "test-only-migrator-password");
    }
}

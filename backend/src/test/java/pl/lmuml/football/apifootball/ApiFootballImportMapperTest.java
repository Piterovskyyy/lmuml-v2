package pl.lmuml.football.apifootball;

import java.time.Instant;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import tools.jackson.databind.json.JsonMapper;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class ApiFootballImportMapperTest {
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final Instant NOW = Instant.parse("2026-12-08T03:00:00Z");
    private static final String VALID = """
            {"fixture":{"id":7001,"date":"2026-12-08T20:00:00Z","timestamp":1796760000,
             "status":{"short":"NS","elapsed":null},"venue":{"id":5}},"league":{"id":2,"season":2026},
             "teams":{"home":{"id":201,"name":"Home"},"away":{"id":202,"name":"Away"}},"goals":{"home":null,"away":null}}
            """;

    @ParameterizedTest
    @CsvSource(delimiter = '|', quoteCharacter = '`', textBlock = """
            "venue":{"id":5}       | "venue":{"id":0}
            "timestamp":1796760000 | "timestamp":5
            "timestamp":1796760000 | "timestamp":99999999999999999
            "league":{"id":2,"season":2026} | "league":null
            "league":{"id":2,"season":2026} | "league":{"id":null,"season":2026}
            "league":{"id":2,"season":2026} | "league":{"id":2}
            "date":"2026           | "date":"soon 2026
            "short":"NS"           | "short":null
            "elapsed":null         | "elapsed":-1
            "goals":{"home":null   | "goals":{"home":"two"
            "away":{"id":202,"name":"Away"} | "away":{"id":null,"name":null}
            "away":{"id":202,"name":"Away"} | "away":null
            "id":7001              | "id":null
            """)
    void skipsOnlyTheInvalidFixture(String field, String invalid) {
        assertThat(VALID).contains(field);
        var batch = map(VALID.replace(field, invalid), other(7002));

        assertThat(batch.matches()).extracting(ApiFootballImportBatch.Match::providerId).containsExactly(7002L);
        assertThat(batch.teams()).extracting(ApiFootballImportBatch.Team::providerId).containsExactly(203L, 204L);
        assertThat(batch.skippedFixtures()).containsExactly(field.equals("\"id\":7001") ? 0L : 7001L);
    }

    @Test
    void keepsEveryKickoffWhenATeamHasTwoNamesOrLogos() {
        var batch = map(VALID, VALID.replace("7001", "7002").replace("\"name\":\"Away\"",
                "\"name\":\"Away FC\",\"logo\":\"https://example.test/away.png\""));

        assertThat(batch.matches()).hasSize(2);
        assertThat(batch.skippedFixtures()).isEmpty();
        assertThat(batch.teams()).extracting(ApiFootballImportBatch.Team::name).containsExactly("Home", "Away");
    }

    @Test
    void storesOneSpellingOfTheRoundName() {
        var batch = map(VALID.replace("\"season\":2026", "\"season\":2026,\"round\":\"Semi-Finals \""));

        assertThat(batch.matches()).extracting(ApiFootballImportBatch.Match::apiRound).containsExactly("Semi-finals");
    }

    @Test
    void rejectsARepeatedFixtureAndAResponseWithoutUsableFixtures() {
        var invalid = VALID.replace("\"short\":\"NS\"", "\"short\":null");
        assertThatThrownBy(() -> map(VALID, VALID)).hasMessageContaining("Duplicate");
        assertThatThrownBy(() -> map(VALID, invalid)).hasMessageContaining("Duplicate");
        assertThatThrownBy(() -> map(invalid)).hasMessageContaining("no usable fixtures");
        assertThat(map().matches()).isEmpty();
    }

    @ParameterizedTest
    @ValueSource(strings = {"{\"id\":3,\"season\":2026}", "{\"id\":2,\"season\":2025}", "{\"id\":3}",
            "{\"id\":\"2\",\"season\":2026}"})
    void rejectsAResponseWithAFixtureFromAnotherLeagueOrSeason(String league) {
        assertThatThrownBy(() -> map(VALID.replace("{\"id\":2,\"season\":2026}", league), other(7002)))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("does not match its request scope");
    }

    private static String other(long id) {
        return VALID.replace("7001", Long.toString(id)).replace("201", "203").replace("202,", "204,");
    }

    private static ApiFootballImportBatch map(String... fixtures) {
        var leagues = JSON.readTree("""
                {"get":"leagues","parameters":{"id":"2","season":"2026"},"errors":[],"results":1,
                 "paging":{"current":1,"total":1},"response":[{"league":{"id":2,"name":"Example cup"},
                 "seasons":[{"year":2026}]}]}
                """);
        var schedule = JSON.readTree("""
                {"get":"fixtures","parameters":{"league":"2","season":"2026"},"errors":[],"results":%d,
                 "paging":{"current":1,"total":1},"response":[%s]}
                """.formatted(fixtures.length, String.join(",", fixtures)));
        return new ApiFootballImportMapper(JSON).map(
                new ApiFootballSnapshot(ApiFootballSnapshot.Endpoint.LEAGUES, 2, 2026, NOW, leagues),
                new ApiFootballSnapshot(ApiFootballSnapshot.Endpoint.FIXTURES, 2, 2026, NOW, schedule));
    }
}

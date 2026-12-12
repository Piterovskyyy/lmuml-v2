package pl.lmuml.football.apifootball;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Map;

import org.junit.jupiter.api.Test;
import pl.lmuml.football.apifootball.ApiFootballFixtureStatisticsSample.Half;
import pl.lmuml.football.apifootball.dto.ApiFootballEnvelope;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class ApiFootballFixtureHalfStatisticsTest {
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final Instant CAPTURED_AT = Instant.parse("2026-11-24T10:00:00Z");
    private static final long FIXTURE = 701;

    @Test
    void decodesReportedHalvesWithoutUsingOrSubtractingTheFullMatch() {
        var periods = decode("""
                {"team":{"id":202},
                    "statistics":[{"type":"Total Shots","value":12}],
                    "statistics_1h":[{"type":"Total Shots","value":0},{"type":"Ball Possession","value":"35%"}],
                    "statistics_2h":[{"type":"Total Shots","value":3}]},
                {"team":{"id":201},
                    "statistics":[{"type":"Total Shots","value":14}],
                    "statistics_1h":[{"type":"Total Shots","value":7},{"type":"Ball Possession","value":"65%"}],
                    "statistics_2h":[{"type":"Total Shots","value":4}]}
                """);

        assertThat(periods).containsOnlyKeys(Half.FIRST_HALF, Half.SECOND_HALF);
        assertThat(periods.get(Half.FIRST_HALF).teams()).extracting(team -> team.statistics().shotsTotal())
                .containsExactly(0, 7);
        assertThat(periods.get(Half.FIRST_HALF).teams().getFirst().statistics().possessionPercent())
                .isEqualByComparingTo("35");
        assertThat(periods.get(Half.SECOND_HALF).teams()).extracting(team -> team.statistics().shotsTotal())
                .containsExactly(3, 4);
    }

    @Test
    void ignoresAbsentIncompleteOrEmptyHalvesAndRejectsDuplicateTeams() {
        var periods = decode("""
                {"team":{"id":201},
                    "statistics_1h":[{"type":"Total Shots","value":3}],
                    "statistics_2h":[{"type":"Total Shots","value":8}]},
                {"team":{"id":202},
                    "statistics_1h":[{"type":"Total Shots","value":2}],
                    "statistics_2h":null}
                """);
        assertThat(periods).containsOnlyKeys(Half.FIRST_HALF);
        assertThat(decode("""
                {"team":{"id":201},"statistics_1h":[]},
                {"team":{"id":202},"statistics_1h":[]}
                """)).isEmpty();
        assertThatThrownBy(() -> decode("""
                {"team":{"id":201}}, {"team":{"id":201}}
                """)).isInstanceOf(IllegalArgumentException.class);
    }

    private static Map<Half, ApiFootballFixtureStatisticsSample> decode(String teams) {
        String body = """
                {"get":"fixtures/statistics","parameters":{"fixture":"701","half":"true"},
                 "errors":[],"results":2,"paging":{"current":1,"total":1},"response":[%s]}
                """.formatted(teams);
        var envelope = JSON.readValue(body, new TypeReference<ApiFootballEnvelope<JsonNode>>() {});
        var payload = new ApiFootballPayload(body.getBytes(StandardCharsets.UTF_8), envelope, null);
        return ApiFootballFixtureStatisticsSample.decodeHalves(FIXTURE, CAPTURED_AT, payload, JSON);
    }
}

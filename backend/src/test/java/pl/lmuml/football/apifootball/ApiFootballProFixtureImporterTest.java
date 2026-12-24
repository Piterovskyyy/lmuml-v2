package pl.lmuml.football.apifootball;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import java.util.stream.Stream;
import javax.sql.DataSource;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.transaction.CannotCreateTransactionException;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.web.client.RestClient;
import pl.lmuml.football.apifootball.ApiFootballProRefreshStore.Season;
import tools.jackson.databind.json.JsonMapper;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.spy;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class ApiFootballProFixtureImporterTest {
    private static final Season SEASON =
            new Season(UUID.randomUUID(), 2, 2026, false, false, false, false, false, false);
    private static final String FIRST = fixture(7001);
    private static final String SECOND = fixture(7002);
    private static final String THIRD = fixture(7003);

    private final JsonMapper json = JsonMapper.builder().build();
    private final PlatformTransactionManager transactions = mock(PlatformTransactionManager.class);
    private final ApiFootballClient client = spy(new ApiFootballClient(RestClient.create(), json));
    private final ApiFootballProFixtureImporter importer =
            new ApiFootballProFixtureImporter(mock(DataSource.class), transactions, json);

    @ParameterizedTest(name = "{0}")
    @MethodSource("responsesWithOneUnusableFixture")
    void writesTheOtherResultsAndRecordsTheSkippedFixture(String description, List<String> fixtures) {
        when(transactions.getTransaction(any())).thenThrow(new CannotCreateTransactionException("Reached the write."));

        assertThatThrownBy(() -> refresh(fixtures)).isInstanceOf(CannotCreateTransactionException.class);
        verify(client, times(1)).recordImportError("fixture_details");
    }

    private static Stream<Arguments> responsesWithOneUnusableFixture() {
        return Stream.of(
                Arguments.of("omitted", List.of(FIRST, THIRD)),
                Arguments.of("negative goals", List.of(FIRST, SECOND.replace("\"home\":1", "\"home\":-1"), THIRD)),
                Arguments.of("unreadable goals", List.of(FIRST, SECOND.replace("\"home\":1", "\"home\":{}"), THIRD)),
                Arguments.of("another season", List.of(FIRST, SECOND.replace("2026", "2025"), THIRD)),
                Arguments.of("no fixture ID", List.of(FIRST, SECOND.replace("7002", "null"), THIRD)),
                Arguments.of("empty item", List.of(FIRST, "null", THIRD)));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("rejectedResponses")
    void rejectsTheWholeResponseBeforeWriting(String description, List<String> fixtures) {
        assertThatThrownBy(() -> refresh(fixtures)).isInstanceOf(IllegalArgumentException.class);

        verifyNoInteractions(transactions);
        verify(client, never()).recordImportError(any());
    }

    private static Stream<Arguments> rejectedResponses() {
        return Stream.of(
                Arguments.of("unexpected fixture", List.of(FIRST, SECOND, fixture(7004))),
                Arguments.of("unexpected fixture next to an omitted one", List.of(FIRST, fixture(7004))),
                Arguments.of("duplicate fixture", List.of(FIRST, SECOND, SECOND)),
                Arguments.of("duplicate of an unusable fixture",
                        List.of(FIRST, SECOND.replace("\"home\":1", "\"home\":-1"), SECOND)),
                Arguments.of("extra fixture", List.of(FIRST, SECOND, THIRD, fixture(7004))),
                Arguments.of("no usable fixture", List.of(FIRST.replace("\"home\":1", "\"home\":-1"))),
                Arguments.of("empty response", List.of()));
    }

    @Test
    void writesACompleteResponseWithoutAnImportError() {
        when(transactions.getTransaction(any())).thenThrow(new CannotCreateTransactionException("Reached the write."));

        assertThatThrownBy(() -> refresh(Arrays.asList(THIRD, FIRST, SECOND)))
                .isInstanceOf(CannotCreateTransactionException.class);
        verify(client, never()).recordImportError(any());
    }

    private void refresh(List<String> fixtures) {
        var body = """
                {"get":"fixtures","parameters":{"ids":"7001-7002-7003"},"errors":[],"results":%d,
                 "paging":{"current":1,"total":1},"response":[%s]}
                """.formatted(fixtures.size(), String.join(",", fixtures));
        importer.refresh(SEASON, List.of(7001L, 7002L, 7003L), Instant.parse("2026-11-24T21:11:00Z"),
                new ApiFootballPayload(body.getBytes(StandardCharsets.UTF_8), null, null), client);
    }

    private static String fixture(int id) {
        return """
                {"fixture":{"id":%d,"date":"2026-11-24T20:00:00Z","status":{"short":"2H","elapsed":71}},
                 "league":{"id":2,"season":2026},"teams":{"home":{"id":201},"away":{"id":202}},
                 "goals":{"home":1,"away":0}}
                """.formatted(id);
    }
}

package pl.lmuml.football.apifootball;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.stubbing.Answer;
import pl.lmuml.football.seasons.ManualSeasonSyncStore;
import pl.lmuml.football.seasons.ManualSeasonSyncStore.Job;
import pl.lmuml.football.seasons.ManualSeasonSyncStore.Kind;
import tools.jackson.databind.json.JsonMapper;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class ApiFootballManualSyncWorkerTest {
    private final ManualSeasonSyncStore queue = mock(ManualSeasonSyncStore.class);
    private final ApiFootballClient client = mock(ApiFootballClient.class);
    private final ApiFootballCatalogImporter catalog = mock(ApiFootballCatalogImporter.class);
    private final ApiFootballStandingsImporter standings = mock(ApiFootballStandingsImporter.class);
    private final ApiFootballManualSyncConfiguration.Worker worker = new ApiFootballManualSyncConfiguration.Worker(
            queue, client, JsonMapper.builder().build(), catalog, standings, mock(FixtureBackfill.class));
    private final List<Instant> requestedAt = new ArrayList<>();

    @Test
    void datesResultsBeforeTheRequestsSoThatALateResponseCannotReplaceNewerScores() {
        queued(Kind.RESULTS);
        when(client.fetchLeagues(2, 2026)).thenAnswer(slowly("leagues", "id", """
                {"league":{"id":2},"seasons":[{"year":2026}]}"""));
        when(client.fetchFixtures(2, 2026)).thenAnswer(slowly("fixtures", "league", """
                {"league":{"id":2,"season":2026}}"""));

        worker.process();

        var leagues = ArgumentCaptor.forClass(ApiFootballSnapshot.class);
        var fixtures = ArgumentCaptor.forClass(ApiFootballSnapshot.class);
        verify(catalog).prepare(leagues.capture(), fixtures.capture());
        assertThat(leagues.getValue().capturedAt()).isBeforeOrEqualTo(requestedAt.getFirst());
        assertThat(fixtures.getValue().capturedAt()).isBeforeOrEqualTo(requestedAt.getLast());
    }

    @Test
    void datesStandingsBeforeTheRequest() {
        queued(Kind.STANDINGS);
        when(client.fetchStandings(2, 2026)).thenAnswer(slowly("standings", "league", """
                {"league":{"id":2,"season":2026}}"""));

        worker.process();

        var snapshot = ArgumentCaptor.forClass(ApiFootballSnapshot.class);
        verify(standings).prepare(snapshot.capture());
        assertThat(snapshot.getValue().capturedAt()).isBeforeOrEqualTo(requestedAt.getFirst());
    }

    private void queued(Kind kind) {
        when(queue.claim()).thenReturn(Optional.of(new Job(UUID.randomUUID(), kind, 2, 2026)));
    }

    private Answer<ApiFootballPayload> slowly(String endpoint, String leagueParameter, String item) {
        return call -> {
            requestedAt.add(Instant.now());
            Thread.sleep(20);
            var payload = mock(ApiFootballPayload.class);
            when(payload.json()).thenReturn("""
                    {"get":"%s","parameters":{"%s":"2","season":"2026"},"errors":[],"results":1,
                     "paging":{"current":1,"total":1},"response":[%s]}
                    """.formatted(endpoint, leagueParameter, item).getBytes(StandardCharsets.UTF_8));
            return payload;
        };
    }
}

package pl.lmuml.football.apifootball;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.stream.LongStream;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.HttpHeaders;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.json.JsonMapper;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatExceptionOfType;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.junit.jupiter.api.Assertions.assertTimeoutPreemptively;
import static pl.lmuml.football.apifootball.ApiFootballException.Kind.*;

class ApiFootballClientTest {

    private static final String KEY = "synthetic-test-key";
    private static final String EMPTY = """
            {"get":"fixtures","errors":[],"results":0,"paging":{"current":1,"total":1},"response":[]}
            """;

    private final List<Request> requests = new CopyOnWriteArrayList<>();
    private HttpServer server;
    private ExecutorService executor;
    private HttpClient transport;
    private ApiFootballClient client;

    @BeforeEach
    void startServer() throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        executor = Executors.newCachedThreadPool();
        server.setExecutor(executor);
        server.start();
        transport = new ApiFootballConfiguration().apiFootballTransport();
        client = client(Duration.ofSeconds(3));
    }

    @AfterEach
    void stopServer() {
        server.stop(0);
        executor.shutdownNow();
        transport.close();
    }

    @Test
    void readsFixturesWithQueryParametersHeaderAndQuota() throws IOException {
        String body = new ClassPathResource("apifootball/fixture-envelope.json")
                .getContentAsString(StandardCharsets.UTF_8);
        respond(200, body);

        var result = client.fixtures(9001, 2026);

        assertThat(result.items()).hasSize(1);
        assertThat(result.items().getFirst().fixture().id()).isEqualTo(7001L);
        assertThat(result.paging().current()).isEqualTo(1);
        assertThat(result.quota()).isEqualTo(new ApiFootballResponse.Quota(100, 98, 10, 8));
        assertThat(requests).containsExactly(new Request("GET", "/fixtures?league=9001&season=2026", KEY));
        assertThatThrownBy(() -> result.items().clear()).isInstanceOf(UnsupportedOperationException.class);
    }

    @Test
    void requestsFixtureHalfStatisticsExplicitly() {
        respond(200, """
                {"get":"fixtures/statistics","parameters":{"fixture":"1374812","half":"true"},
                 "errors":[],"results":0,"paging":{"current":1,"total":1},"response":[]}
                """);

        assertThat(client.fetchFixtureHalfStatistics(1374812).envelope().response()).isEmpty();
        assertThatThrownBy(() -> client.fetchFixtureHalfStatistics(0)).isInstanceOf(IllegalArgumentException.class);
        assertThat(requests).containsExactly(
                new Request("GET", "/fixtures/statistics?fixture=1374812&half=true", KEY));
    }

    @Test
    void requestsCalendarDatesInTheApplicationTimeZone() {
        respond(200, """
                {"get":"fixtures/rounds","errors":[],"results":1,"paging":{"current":1,"total":1},
                 "parameters":{"league":"2","season":"2024","dates":"true","timezone":"Europe/Warsaw"},
                 "response":[{"round":"League Stage - 1","dates":["2024-09-17","2024-09-18"]}]}
                """);

        assertThat(client.fetchFixtureRounds(2, 2024).envelope().response()).hasSize(1);
        assertThatThrownBy(() -> client.fetchFixtureRounds(0, 2024)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> client.fetchFixtureRounds(2, 24)).isInstanceOf(IllegalArgumentException.class);

        assertThat(requests).hasSize(1);
        var request = requests.getFirst();
        assertThat(request.method()).isEqualTo("GET");
        var uri = URI.create(request.uri());
        assertThat(uri.getPath()).isEqualTo("/fixtures/rounds");
        assertThat(uri.getQuery()).isEqualTo("league=2&season=2024&dates=true&timezone=Europe/Warsaw");
    }

    @Test
    void requestsCurrentSquadByTeamOnly() {
        respond(200, """
                {"get":"players/squads","errors":[],"results":1,"paging":{"current":1,"total":1},
                 "parameters":{"team":"541"},"response":[{"team":{"id":541},"players":[]}]}
                """);

        assertThat(client.fetchTeamSquad(541).envelope().response()).hasSize(1);
        assertThatThrownBy(() -> client.fetchTeamSquad(0)).isInstanceOf(IllegalArgumentException.class);
        assertThat(requests).containsExactly(new Request("GET", "/players/squads?team=541", KEY));
    }

    @Test
    void requestsAvailableStatisticsSeasonsByPlayer() {
        respond(200, """
                {"get":"players/seasons","parameters":{"player":"278"},"errors":[],"results":2,
                 "paging":{"current":1,"total":1},"response":[2022,2023]}
                """);

        assertThat(client.fetchPlayerStatisticsSeasons(278).envelope().response()).hasSize(2);
        assertThatThrownBy(() -> client.fetchPlayerStatisticsSeasons(0))
                .isInstanceOf(IllegalArgumentException.class);
        assertThat(requests).containsExactly(new Request("GET", "/players/seasons?player=278", KEY));
    }

    @Test
    void requestsHistoricalStatisticsInOneCompetitionAndSeason() {
        respond(200, """
                {"get":"players","parameters":{"id":"278","league":"2","season":"2023"},
                 "errors":[],"results":0,"paging":{"current":1,"total":1},"response":[]}
                """);

        assertThat(client.fetchHistoricalPlayerStatistics(278, 2, 2023).envelope().response()).isEmpty();
        assertThatThrownBy(() -> client.fetchHistoricalPlayerStatistics(0, 2, 2023))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> client.fetchHistoricalPlayerStatistics(278, 2, 23))
                .isInstanceOf(IllegalArgumentException.class);
        assertThat(requests).containsExactly(new Request("GET", "/players?id=278&league=2&season=2023", KEY));
    }

    @Test
    void readsLeagueCoverageUsingIdRatherThanLeagueParameter() {
        respond(200, """
                {"get":"leagues","errors":{},"results":1,"paging":{"current":1,"total":1},
                 "response":[{"league":{"id":9001},"seasons":[{"year":2024,"coverage":{"standings":true}}]}]}
                """);

        var result = client.leagues(9001, 2024);

        assertThat(result.items().getFirst().seasons().getFirst().coverage().standings()).isTrue();
        assertThat(requests).containsExactly(new Request("GET", "/leagues?id=9001&season=2024", KEY));
    }

    @Test
    void extractsOnlyQuotaFieldsFromAccountInformation() {
        respond(200, """
                {"get":"status","parameters":[],"errors":[],"results":0,"paging":{"current":1,"total":1},
                 "response":{"account":{"email":"private@example.test"},"subscription":{"active":true},
                           "requests":{"current":42,"limit_day":7500}}}
                """);

        assertThat(client.accountUsage()).isEqualTo(new ApiFootballClient.AccountUsage(true, 42, 7500));
        assertThat(requests).containsExactly(new Request("GET", "/status", KEY));
    }

    @Test
    void acceptsTeamStatisticsAsAnObjectAndRequestsThePreciseSeasonScope() {
        respond(200, """
                {"get":"teams/statistics","parameters":{"league":"2","season":"2024","team":"44"},
                 "errors":[],"results":2,"paging":{"current":1,"total":1},
                 "response":{"league":{"id":2,"season":2024},"team":{"id":44}}}
                """);

        assertThat(client.fetchTeamStatistics(2, 2024, 44).envelope().response().isObject()).isTrue();
        assertThat(requests).containsExactly(new Request("GET", "/teams/statistics?league=2&season=2024&team=44", KEY));
    }

    @Test
    void requestsPlayerStatisticsForOneClubCompetitionSeasonAndPage() {
        respond(200, """
                {"get":"players","parameters":{"league":"2","season":"2024","team":"44","page":2},
                 "errors":[],"results":0,"paging":{"current":2,"total":2},"response":[]}
                """);

        var payload = client.fetchSeasonTeamPlayers(2, 2024, 44, 2);

        assertThat(payload.envelope().paging().current()).isEqualTo(2);
        assertThat(requests).containsExactly(new Request("GET", "/players?league=2&season=2024&team=44&page=2", KEY));
        assertThatThrownBy(() -> client.fetchSeasonTeamPlayers(2, 2024, 44, 7))
                .isInstanceOf(IllegalArgumentException.class);
        assertThat(requests).hasSize(1);
    }

    @Test
    void requestsTeamProfilesInOneSeasonScopedCall() {
        respond(200, """
                {"get":"teams","parameters":{"league":"2","season":"2024"},"errors":[],
                 "results":1,"paging":{"current":1,"total":1},
                 "response":[{"team":{"id":42,"name":"Club"},"venue":{"name":"Ground"}}]}
                """);

        assertThat(client.fetchTeams(2, 2024).envelope().response()).hasSize(1);
        assertThat(requests).containsExactly(new Request("GET", "/teams?league=2&season=2024", KEY));
    }

    @Test
    void fetchesClubCoachesAndCoachTrophiesByTheirOwnIdentifiers() {
        respond(200, EMPTY.replace("\"get\":\"fixtures\"", "\"get\":\"coachs\""));
        client.fetchTeamCoaches(541);
        server.removeContext("/");
        respond(200, EMPTY.replace("\"get\":\"fixtures\"", "\"get\":\"trophies\""));
        client.fetchCoachTrophies(2407);

        assertThatThrownBy(() -> client.fetchTeamCoaches(0)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> client.fetchCoachTrophies(0)).isInstanceOf(IllegalArgumentException.class);
        assertThat(requests).containsExactly(new Request("GET", "/coachs?team=541", KEY),
                new Request("GET", "/trophies?coach=2407", KEY));
    }

    @Test
    void fetchesPlayerTrophiesWithTheDocumentedSingleAndBatchParameters() {
        respond(200, EMPTY.replace("\"get\":\"fixtures\"", "\"get\":\"trophies\""));
        client.fetchPlayerTrophies(List.of(278L));
        client.fetchPlayerTrophies(List.of(278L, 153L, 217L));

        assertThatThrownBy(() -> client.fetchPlayerTrophies(List.of())).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> client.fetchPlayerTrophies(List.of(278L, 278L)))
                .isInstanceOf(IllegalArgumentException.class);
        assertThat(requests).containsExactly(new Request("GET", "/trophies?player=278", KEY),
                new Request("GET", "/trophies?players=278-153-217", KEY));
    }

    @Test
    void fetchesPlayerAbsencesWithTheDocumentedSingleAndBatchParameters() {
        respond(200, EMPTY.replace("\"get\":\"fixtures\"", "\"get\":\"sidelined\""));
        client.fetchPlayerAbsences(List.of(278L));
        client.fetchPlayerAbsences(List.of(278L, 153L, 217L));

        var oversizedBatch = LongStream.rangeClosed(1, 21).boxed().toList();
        assertThatThrownBy(() -> client.fetchPlayerAbsences(oversizedBatch))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> client.fetchPlayerAbsences(List.of(0L)))
                .isInstanceOf(IllegalArgumentException.class);
        assertThat(requests).containsExactly(new Request("GET", "/sidelined?player=278", KEY),
                new Request("GET", "/sidelined?players=278-153-217", KEY));
    }

    @Test
    void fetchesBothCareerResourcesByPlayerId() {
        respond(200, EMPTY.replace("\"get\":\"fixtures\"", "\"get\":\"players/teams\""));
        client.fetchPlayerCareerTeams(278);
        server.removeContext("/");
        respond(200, EMPTY.replace("\"get\":\"fixtures\"", "\"get\":\"transfers\""));
        client.fetchPlayerTransfers(278);

        assertThatThrownBy(() -> client.fetchPlayerCareerTeams(0)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> client.fetchPlayerTransfers(-1)).isInstanceOf(IllegalArgumentException.class);
        assertThat(requests).containsExactly(new Request("GET", "/players/teams?player=278", KEY),
                new Request("GET", "/transfers?player=278", KEY));
    }

    @Test
    void fetchesFinishedHeadToHeadInCanonicalTeamOrder() {
        respond(200, EMPTY.replace("\"get\":\"fixtures\"", "\"get\":\"fixtures/headtohead\""));

        client.fetchHeadToHead(85, 42);

        assertThat(requests).containsExactly(
                new Request("GET", "/fixtures/headtohead?h2h=42-85&last=10&status=FT-AET-PEN", KEY));
    }

    @Test
    void fetchesRecentCompletedTeamMatchesAcrossCompetitions() {
        respond(200, EMPTY);

        client.fetchRecentTeamMatches(42);

        assertThat(requests).containsExactly(
                new Request("GET", "/fixtures?team=42&last=5&status=FT-AET-PEN", KEY));
    }

    @Test
    void fetchesEveryTableOfOneClubWithoutNamingALeague() {
        respond(200, EMPTY.replace("\"get\":\"fixtures\"", "\"get\":\"standings\""));

        client.fetchTeamStandings(42, 2026);

        assertThat(requests).containsExactly(new Request("GET", "/standings?team=42&season=2026", KEY));
    }

    @Test
    void fetchesInjuriesInBatchesWithoutAPerFixtureRequest() {
        respond(200, EMPTY.replace("\"get\":\"fixtures\"", "\"get\":\"injuries\""));

        client.fetchFixtureInjuries(List.of(7001L, 7002L));

        assertThat(requests).containsExactly(new Request("GET", "/injuries?ids=7001-7002", KEY));
    }

    @Test
    void acceptsExplicitEmptyResultsAndDoesNotFetchOtherPages() {
        respond(200, EMPTY.replace("\"total\":1", "\"total\":2").replace("\"errors\":[]", "\"errors\":{}"));

        var result = client.fixtures(9001, 2024);

        assertThat(result.items()).isEmpty();
        assertThat(result.paging().total()).isEqualTo(2);
        assertThat(requests).hasSize(1);
    }

    @ParameterizedTest
    @ValueSource(strings = {"{\"plan\":\"synthetic-test-key\"}", "[\"synthetic-test-key\"]"})
    void rejectsApiErrorsEvenWithHttp200AndUnusablePayload(String errors) {
        respond(200, "{\"errors\":" + errors + ",\"response\":{\"unexpected\":true}}");

        assertFailure(API_ERROR, 200);
    }

    @ParameterizedTest
    @ValueSource(ints = {204, 302, 401, 403, 429, 499, 500, 503})
    void rejectsNon200StatusWithoutRetryOrFollowingRedirects(int status) {
        server.createContext("/destination", exchange -> {
            capture(exchange);
            exchange.sendResponseHeaders(200, -1);
            exchange.close();
        });
        respond(status, KEY);

        assertFailure(HTTP_ERROR, status);
        assertThat(requests).hasSize(1);
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "not-json", "null", "{}", "[]",
            "{\"errors\":null}", "{\"errors\":false}", "{\"errors\":\"\"}",
            "{\"get\":\"fixtures\",\"errors\":[],\"results\":0,\"paging\":{\"current\":1,\"total\":1},\"response\":{}}",
            "{\"get\":\"fixtures\",\"errors\":[],\"results\":1,\"paging\":{\"current\":1,\"total\":1},\"response\":[]}",
            "{\"get\":\"fixtures\",\"errors\":[],\"results\":1,\"paging\":{\"current\":1,\"total\":1},\"response\":[null]}"})
    void rejectsMalformedResponsesRatherThanReturningEmptySchedule(String body) {
        respond(200, body);
        assertFailure(INVALID_RESPONSE, 200);
    }

    @Test
    void rejectsWrongEndpointPagingAndTrailingJson() {
        List<String> bodies = List.of(EMPTY.replace("fixtures", "leagues"),
                EMPTY.replace("\"current\":1", "\"current\":0"),
                EMPTY.replace("\"total\":1", "\"total\":0"), EMPTY + "{}");
        for (int index = 0; index < bodies.size(); index++) {
            if (index > 0) server.removeContext("/");
            respond(200, bodies.get(index));
            assertFailure(INVALID_RESPONSE, 200);
        }
    }

    @Test
    void rejectsOversizedBody() {
        respond(200, " ".repeat(ApiFootballClient.MAX_RESPONSE_BYTES + 1));
        assertFailure(INVALID_RESPONSE, 200);
    }

    @Test
    void doesNotSilentlyTruncateFractionalIdentifiers() {
        respond(200, """
                {"get":"fixtures","errors":[],"results":1,"paging":{"current":1,"total":1},
                 "response":[{"fixture":{"id":7001.5}}]}
                """);
        assertFailure(INVALID_RESPONSE, 200);
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void boundsWaitingForHeadersAndBodyWithoutRetry(boolean headersSent) {
        CountDownLatch release = new CountDownLatch(1);
        server.createContext("/", exchange -> {
            capture(exchange);
            try {
                if (headersSent) {
                    exchange.sendResponseHeaders(200, 100);
                    exchange.getResponseBody().write('{');
                    exchange.getResponseBody().flush();
                }
                release.await();
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
            } finally {
                exchange.close();
            }
        });
        client = client(Duration.ofMillis(150));
        try {
            assertTimeoutPreemptively(Duration.ofSeconds(3), () ->
                    assertThatExceptionOfType(ApiFootballException.class)
                            .isThrownBy(() -> client.fixtures(9001, 2024))
                            .satisfies(failure -> {
                                assertThat(failure.kind()).isEqualTo(TRANSPORT_ERROR);
                                assertThat(failure.httpStatus()).isNull();
                                assertThat(failure.getCause()).isNull();
                            }));
            assertThat(requests).hasSize(1);
        } finally {
            release.countDown();
        }
    }

    @Test
    void refusesInvalidParametersBeforeMakingARequest() {
        assertThatThrownBy(() -> client.fixtures(0, 2024)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> client.leagues(9001, -1)).isInstanceOf(IllegalArgumentException.class);
        assertThat(requests).isEmpty();
    }

    @Test
    void toleratesUnavailableQuotaMetadata() {
        HttpHeaders headers = new HttpHeaders();
        headers.add("x-ratelimit-requests-limit", "invalid");
        headers.add("x-ratelimit-requests-remaining", "-1");
        headers.add("x-ratelimit-limit", "999999999999999999999");
        assertThat(ApiFootballResponse.Quota.from(headers))
                .isEqualTo(new ApiFootballResponse.Quota(null, null, null, null));
    }

    private ApiFootballClient client(Duration timeout) {
        RestClient http = RestClient.builder()
                .baseUrl("http://127.0.0.1:" + server.getAddress().getPort())
                .requestFactory(ApiFootballConfiguration.requestFactory(transport, timeout))
                .defaultHeader("x-apisports-key", KEY)
                .build();
        return new ApiFootballClient(http, JsonMapper.builder().build());
    }

    private void respond(int status, String body) {
        // The broader context captures all client paths; no external API is contacted.
        server.createContext("/", exchange -> {
            capture(exchange);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.getResponseHeaders().add("Location", "/destination");
            exchange.getResponseHeaders().add("x-ratelimit-requests-limit", "100");
            exchange.getResponseHeaders().add("x-ratelimit-requests-remaining", "98");
            exchange.getResponseHeaders().add("x-ratelimit-limit", "10");
            exchange.getResponseHeaders().add("x-ratelimit-remaining", "8");
            byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(status, status == 204 || bytes.length == 0 ? -1 : bytes.length);
            if (status != 204 && bytes.length > 0) exchange.getResponseBody().write(bytes);
            exchange.close();
        });
    }

    private void capture(HttpExchange exchange) {
        requests.add(new Request(exchange.getRequestMethod(), exchange.getRequestURI().toString(),
                exchange.getRequestHeaders().getFirst("x-apisports-key")));
    }

    private void assertFailure(ApiFootballException.Kind kind, int status) {
        assertThatExceptionOfType(ApiFootballException.class)
                .isThrownBy(() -> client.fixtures(9001, 2024))
                .satisfies(failure -> {
                    assertThat(failure.kind()).isEqualTo(kind);
                    assertThat(failure.httpStatus()).isEqualTo(status);
                    assertThat(failure.quota()).isEqualTo(new ApiFootballResponse.Quota(100, 98, 10, 8));
                    assertThat(failure.getMessage()).doesNotContain(KEY, "response", "unexpected");
                    assertThat(failure.getCause()).isNull();
                });
    }

    private record Request(String method, String uri, String key) {}
}

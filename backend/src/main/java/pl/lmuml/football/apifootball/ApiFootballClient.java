package pl.lmuml.football.apifootball;

import java.io.IOException;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.function.UnaryOperator;
import java.util.stream.Collectors;

import org.springframework.http.client.ClientHttpResponse;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.util.UriBuilder;
import pl.lmuml.football.apifootball.dto.ApiFootballEnvelope;
import pl.lmuml.football.apifootball.dto.ApiFootballFixture;
import pl.lmuml.football.apifootball.dto.ApiFootballLeague;
import pl.lmuml.football.apifootball.dto.ApiFootballStanding;
import tools.jackson.core.JacksonException;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import static pl.lmuml.football.apifootball.ApiFootballException.Kind.*;

public final class ApiFootballClient {

    // Bounds memory even if the upstream server returns an unexpectedly large payload.
    static final int MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
    static final String FIXTURES_ENDPOINT = "fixtures";
    static final String FIXTURE_ROUNDS_ENDPOINT = "fixtures/rounds";
    static final String FIXTURE_ROUNDS_TIME_ZONE = "Europe/Warsaw";
    static final String FIXTURE_STATISTICS_ENDPOINT = "fixtures/statistics";
    static final String FIXTURE_EVENTS_ENDPOINT = "fixtures/events";
    static final String FIXTURE_LINEUPS_ENDPOINT = "fixtures/lineups";
    static final String FIXTURE_PLAYERS_ENDPOINT = "fixtures/players";
    static final String HEAD_TO_HEAD_ENDPOINT = "fixtures/headtohead";
    static final String STANDINGS_ENDPOINT = "standings";
    static final String TEAMS_ENDPOINT = "teams";
    static final String VENUES_ENDPOINT = "venues";
    static final String PLAYERS_ENDPOINT = "players";
    static final String TEAM_SQUAD_ENDPOINT = "players/squads";
    static final String PLAYER_PROFILES_ENDPOINT = "players/profiles";
    static final String PLAYER_STATISTICS_SEASONS_ENDPOINT = "players/seasons";
    static final String PLAYER_CAREER_TEAMS_ENDPOINT = "players/teams";
    static final String PLAYER_TRANSFERS_ENDPOINT = "transfers";
    static final String TEAM_STATISTICS_ENDPOINT = "teams/statistics";
    static final String COACHES_ENDPOINT = "coachs";
    static final String TROPHIES_ENDPOINT = "trophies";
    static final String SIDELINED_ENDPOINT = "sidelined";
    static final String INJURIES_ENDPOINT = "injuries";
    static final String PREDICTIONS_ENDPOINT = "predictions";
    static final String COMPLETED_FIXTURE_STATUSES = "FT-AET-PEN";
    static final int HEAD_TO_HEAD_LIMIT = 10;
    static final int RECENT_TEAM_MATCH_LIMIT = 5;
    static final int TEAM_PLAYER_PAGE_LIMIT = 6;
    static final int PLAYER_BATCH_LIMIT = 20;
    private static final TypeReference<ApiFootballEnvelope<JsonNode>> ENVELOPE = new TypeReference<>() {};
    private static final TypeReference<List<ApiFootballLeague>> LEAGUES = new TypeReference<>() {};
    private static final TypeReference<List<ApiFootballFixture>> FIXTURES = new TypeReference<>() {};
    private static final TypeReference<List<ApiFootballStanding>> STANDINGS = new TypeReference<>() {};

    private final RestClient http;
    private final FootballRequestJournal journal;
    private final JsonMapper json;

    ApiFootballClient(RestClient http, JsonMapper json) {
        this(http, json, null);
    }

    ApiFootballClient(RestClient http, JsonMapper json, FootballRequestJournal journal) {
        this.journal = journal;
        this.http = http;
        this.json = json.rebuild()
                .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
                .disable(DeserializationFeature.ACCEPT_FLOAT_AS_INT)
                .build();
    }

    public ApiFootballResponse<ApiFootballLeague> leagues(long leagueId, int season) {
        return decodeLeagues(fetchLeagues(leagueId, season));
    }

    public ApiFootballResponse<ApiFootballFixture> fixtures(long leagueId, int season) {
        return decodeFixtures(fetchFixtures(leagueId, season));
    }

    public ApiFootballResponse<ApiFootballStanding> standings(long leagueId, int season) {
        return decodeStandings(fetchStandings(leagueId, season));
    }

    AccountUsage accountUsage() {
        var account = get("status", UnaryOperator.identity()).envelope().response();
        var subscription = account.path("subscription");
        var requests = account.path("requests");
        var used = requests.path("current");
        var limit = requests.path("limit_day");
        if (!subscription.path("active").isBoolean() || !used.isInt() || !limit.isInt()
                || used.asInt() < 0 || limit.asInt() <= 0) {
            throw new ApiFootballException(INVALID_RESPONSE, 200, null);
        }
        return new AccountUsage(subscription.path("active").asBoolean(), used.asInt(), limit.asInt());
    }

    record AccountUsage(boolean active, int used, int dailyLimit) {}

    ApiFootballPayload fetchLeagues(long leagueId, int season) {
        return get("leagues", "id", leagueId, season);
    }

    ApiFootballPayload fetchFixtures(long leagueId, int season) {
        return get(FIXTURES_ENDPOINT, "league", leagueId, season);
    }

    ApiFootballPayload fetchFixtureRounds(long leagueId, int season) {
        requireSeason(leagueId, season);
        return get(FIXTURE_ROUNDS_ENDPOINT, uri -> uri.queryParam("league", leagueId)
                .queryParam("season", season).queryParam("dates", true)
                .queryParam("timezone", FIXTURE_ROUNDS_TIME_ZONE));
    }

    ApiFootballPayload fetchFixtureDetails(long fixtureId) {
        if (fixtureId <= 0) {
            throw new IllegalArgumentException("A positive fixture ID is required.");
        }
        return get(FIXTURES_ENDPOINT, uri -> uri.queryParam("id", fixtureId));
    }

    ApiFootballPayload fetchFixtureDetails(List<Long> fixtureIds) {
        String ids = ApiFootballFixturePayload.batchIds(fixtureIds);
        return get(FIXTURES_ENDPOINT, uri -> uri.queryParam("ids", ids));
    }

    ApiFootballPayload fetchStandings(long leagueId, int season) {
        return get(STANDINGS_ENDPOINT, "league", leagueId, season);
    }

    /** Returns the club's own rows from every table it appears in during the season. */
    ApiFootballPayload fetchTeamStandings(long teamId, int season) {
        if (teamId <= 0 || season < 1000 || season > 9999) {
            throw new IllegalArgumentException("A positive team ID and four-digit season are required.");
        }
        return get(STANDINGS_ENDPOINT, uri -> uri.queryParam("team", teamId).queryParam("season", season));
    }

    ApiFootballPayload fetchPlayerLeaderboard(ApiFootballSnapshot.Endpoint endpoint, long leagueId, int season) {
        if (endpoint.leaderboardCategory() == null) {
            throw new IllegalArgumentException("A player leaderboard endpoint is required.");
        }
        return get(endpoint.path(), "league", leagueId, season);
    }

    ApiFootballPayload fetchFixtureStatistics(long fixtureId) {
        return getFixture(FIXTURE_STATISTICS_ENDPOINT, fixtureId);
    }

    ApiFootballPayload fetchFixtureHalfStatistics(long fixtureId) {
        if (fixtureId <= 0) throw new IllegalArgumentException("A positive fixture ID is required.");
        return get(FIXTURE_STATISTICS_ENDPOINT, uri -> uri.queryParam("fixture", fixtureId).queryParam("half", true));
    }

    ApiFootballPayload fetchFixtureEvents(long fixtureId) {
        return getFixture(FIXTURE_EVENTS_ENDPOINT, fixtureId);
    }

    ApiFootballPayload fetchFixtureLineups(long fixtureId) {
        return getFixture(FIXTURE_LINEUPS_ENDPOINT, fixtureId);
    }

    ApiFootballPayload fetchFixturePlayers(long fixtureId) {
        return getFixture(FIXTURE_PLAYERS_ENDPOINT, fixtureId);
    }

    ApiFootballPayload fetchHeadToHead(long firstTeam, long secondTeam) {
        return get(HEAD_TO_HEAD_ENDPOINT, uri -> uri.queryParam("h2h", teamPair(firstTeam, secondTeam))
                .queryParam("last", HEAD_TO_HEAD_LIMIT).queryParam("status", COMPLETED_FIXTURE_STATUSES));
    }

    static String teamPair(long firstTeam, long secondTeam) {
        if (firstTeam <= 0 || secondTeam <= 0 || firstTeam == secondTeam) {
            throw new IllegalArgumentException("Two distinct positive team IDs are required.");
        }
        return Math.min(firstTeam, secondTeam) + "-" + Math.max(firstTeam, secondTeam);
    }

    ApiFootballPayload fetchTeamStatistics(long leagueId, int season, long teamId) {
        requireSeason(leagueId, season);
        if (teamId <= 0) throw new IllegalArgumentException("A positive team ID is required.");
        return get(TEAM_STATISTICS_ENDPOINT,
                uri -> uri.queryParam("league", leagueId).queryParam("season", season).queryParam("team", teamId));
    }

    ApiFootballPayload fetchTeams(long leagueId, int season) {
        return get(TEAMS_ENDPOINT, "league", leagueId, season);
    }

    ApiFootballPayload fetchVenue(long venueId) {
        if (venueId <= 0) throw new IllegalArgumentException("A positive venue ID is required.");
        return get(VENUES_ENDPOINT, uri -> uri.queryParam("id", venueId));
    }

    ApiFootballPayload fetchTeamCoaches(long teamId) {
        if (teamId <= 0) throw new IllegalArgumentException("A positive team ID is required.");
        return get(COACHES_ENDPOINT, uri -> uri.queryParam("team", teamId));
    }

    ApiFootballPayload fetchCoachTrophies(long coachId) {
        if (coachId <= 0) throw new IllegalArgumentException("A positive coach ID is required.");
        return get(TROPHIES_ENDPOINT, uri -> uri.queryParam("coach", coachId));
    }

    ApiFootballPayload fetchPlayerTrophies(List<Long> playerIds) {
        return getPlayerBatch(TROPHIES_ENDPOINT, playerIds);
    }

    ApiFootballPayload fetchPlayerAbsences(List<Long> playerIds) {
        return getPlayerBatch(SIDELINED_ENDPOINT, playerIds);
    }

    private ApiFootballPayload getPlayerBatch(String endpoint, List<Long> playerIds) {
        var parameter = playerBatchParameter(playerIds);
        return get(endpoint, uri -> uri.queryParam(parameter.getKey(), parameter.getValue()));
    }

    static Map.Entry<String, String> playerBatchParameter(List<Long> playerIds) {
        if (playerIds.isEmpty() || playerIds.size() > PLAYER_BATCH_LIMIT
                || playerIds.stream().anyMatch(id -> id == null || id <= 0)
                || new HashSet<>(playerIds).size() != playerIds.size()) {
            throw new IllegalArgumentException("At least one and up to 20 unique positive player IDs are required.");
        }
        return playerIds.size() == 1
                ? Map.entry("player", playerIds.getFirst().toString())
                : Map.entry("players", playerIds.stream().map(Object::toString).collect(Collectors.joining("-")));
    }

    ApiFootballPayload fetchSeasonTeamPlayers(long leagueId, int season, long teamId, int page) {
        requireSeason(leagueId, season);
        if (teamId <= 0 || page < 1 || page > TEAM_PLAYER_PAGE_LIMIT) {
            throw new IllegalArgumentException("A positive team ID and supported page are required.");
        }
        return get(PLAYERS_ENDPOINT, uri -> uri.queryParam("league", leagueId)
                .queryParam("season", season).queryParam("team", teamId).queryParam("page", page));
    }

    ApiFootballPayload fetchTeamSquad(long teamId) {
        if (teamId <= 0) throw new IllegalArgumentException("A positive team ID is required.");
        return get(TEAM_SQUAD_ENDPOINT, uri -> uri.queryParam("team", teamId));
    }

    ApiFootballPayload fetchPlayerProfile(long playerId) {
        return getPlayer(PLAYER_PROFILES_ENDPOINT, playerId);
    }

    ApiFootballPayload fetchPlayerStatisticsSeasons(long playerId) {
        return getPlayer(PLAYER_STATISTICS_SEASONS_ENDPOINT, playerId);
    }

    ApiFootballPayload fetchHistoricalPlayerStatistics(long playerId, long leagueId, int year) {
        requireSeason(leagueId, year);
        if (playerId <= 0) throw new IllegalArgumentException("A positive player ID is required.");
        return get(PLAYERS_ENDPOINT, uri -> uri.queryParam("id", playerId)
                .queryParam("league", leagueId).queryParam("season", year));
    }

    ApiFootballPayload fetchPlayerCareerTeams(long playerId) {
        return getPlayer(PLAYER_CAREER_TEAMS_ENDPOINT, playerId);
    }

    ApiFootballPayload fetchPlayerTransfers(long playerId) {
        return getPlayer(PLAYER_TRANSFERS_ENDPOINT, playerId);
    }

    ApiFootballPayload fetchRecentTeamMatches(long teamId) {
        if (teamId <= 0) throw new IllegalArgumentException("A positive team ID is required.");
        return get(FIXTURES_ENDPOINT, uri -> uri.queryParam("team", teamId)
                .queryParam("last", RECENT_TEAM_MATCH_LIMIT).queryParam("status", COMPLETED_FIXTURE_STATUSES));
    }

    ApiFootballPayload fetchFixtureInjuries(long fixtureId) {
        return getFixture(INJURIES_ENDPOINT, fixtureId);
    }

    ApiFootballPayload fetchFixtureForecast(long fixtureId) {
        return getFixture(PREDICTIONS_ENDPOINT, fixtureId);
    }

    ApiFootballPayload fetchFixtureInjuries(List<Long> fixtureIds) {
        String ids = ApiFootballFixturePayload.batchIds(fixtureIds);
        return get(INJURIES_ENDPOINT, uri -> uri.queryParam("ids", ids));
    }

    ApiFootballResponse<ApiFootballLeague> decodeLeagues(ApiFootballPayload payload) {
        return decode(payload, LEAGUES);
    }

    // Optional reports have their own validation and must never reject a batch of scores.
    ApiFootballFixture decodeFixtureResult(JsonNode item) {
        var result = json.createObjectNode();
        for (var field : List.of("fixture", "league", "teams", "goals", "score")) {
            if (item.has(field)) result.set(field, item.get(field));
        }
        return json.convertValue(result, ApiFootballFixture.class);
    }

    ApiFootballResponse<ApiFootballFixture> decodeFixtures(ApiFootballPayload payload) {
        return decode(payload, FIXTURES);
    }

    ApiFootballResponse<ApiFootballStanding> decodeStandings(ApiFootballPayload payload) {
        return decode(payload, STANDINGS);
    }

    private ApiFootballPayload getFixture(String endpoint, long fixtureId) {
        if (fixtureId <= 0) {
            throw new IllegalArgumentException("A positive fixture ID is required.");
        }
        return get(endpoint, uri -> uri.queryParam("fixture", fixtureId));
    }

    private ApiFootballPayload getPlayer(String endpoint, long playerId) {
        if (playerId <= 0) throw new IllegalArgumentException("A positive player ID is required.");
        return get(endpoint, uri -> uri.queryParam("player", playerId));
    }

    private ApiFootballPayload get(String endpoint, String leagueParameter, long leagueId, int season) {
        requireSeason(leagueId, season);
        return get(endpoint, uri -> uri.queryParam(leagueParameter, leagueId).queryParam("season", season));
    }

    private static void requireSeason(long leagueId, int season) {
        if (leagueId <= 0 || season < 1000 || season > 9999) {
            throw new IllegalArgumentException("A positive league ID and a four-digit season are required.");
        }
    }

    private ApiFootballPayload get(String endpoint, UnaryOperator<UriBuilder> parameters) {
        return journal == null ? exchange(endpoint, parameters)
                : journal.track(endpoint, parameters, () -> exchange(endpoint, parameters));
    }

    void recordImportError(String operation) {
        if (journal != null) journal.importError(operation);
    }

    private ApiFootballPayload exchange(String endpoint, UnaryOperator<UriBuilder> parameters) {
        try {
            return http.get()
                    .uri(uri -> parameters.apply(uri.path("/" + endpoint)).build())
                    .exchange((request, response) -> read(response, endpoint));
        } catch (RestClientException ignored) {
            throw new ApiFootballException(TRANSPORT_ERROR, null, null);
        }
    }

    private ApiFootballPayload read(ClientHttpResponse response, String endpoint) throws IOException {
        int status = response.getStatusCode().value();
        ApiFootballResponse.Quota quota = ApiFootballResponse.Quota.from(response.getHeaders());
        if (status != 200) {
            throw new ApiFootballException(HTTP_ERROR, status, quota);
        }
        byte[] body = response.getBody().readNBytes(MAX_RESPONSE_BYTES + 1);
        if (body.length == 0 || body.length > MAX_RESPONSE_BYTES) {
            throw new ApiFootballException(INVALID_RESPONSE, status, quota);
        }
        try {
            ApiFootballEnvelope<JsonNode> envelope = json.readValue(body, ENVELOPE);
            if (envelope == null || envelope.errors() == null
                    || !(envelope.errors().isArray() || envelope.errors().isObject())) {
                throw new ApiFootballException(INVALID_RESPONSE, status, quota);
            }
            // API errors take priority over parsing an otherwise unusable response payload.
            if (!envelope.errors().isEmpty()) {
                throw new ApiFootballException(API_ERROR, status, quota);
            }
            if (!endpoint.equals(envelope.get()) || envelope.response() == null
                    || !matchesResponseShape(endpoint, envelope)
                    || envelope.paging() == null || envelope.paging().current() == null
                    || envelope.paging().total() == null || envelope.paging().current() < 1
                    || envelope.paging().total() < envelope.paging().current()) {
                throw new ApiFootballException(INVALID_RESPONSE, status, quota);
            }
            return new ApiFootballPayload(body, envelope, quota);
        } catch (JacksonException | IllegalArgumentException ignored) {
            throw new ApiFootballException(INVALID_RESPONSE, status, quota);
        }
    }

    private static boolean matchesResponseShape(String endpoint, ApiFootballEnvelope<JsonNode> envelope) {
        if ("status".equals(endpoint)) return envelope.response().isObject();
        boolean correctShape = envelope.response().isArray();
        if (TEAM_STATISTICS_ENDPOINT.equals(endpoint)) {
            correctShape = envelope.response().isObject() || (correctShape && envelope.response().isEmpty());
        }
        return correctShape && envelope.results() != null && envelope.results() == envelope.response().size();
    }

    private <T> ApiFootballResponse<T> decode(ApiFootballPayload payload, TypeReference<List<T>> type) {
        try {
            List<T> items = json.convertValue(payload.envelope().response(), type);
            if (items.contains(null)) {
                throw new ApiFootballException(INVALID_RESPONSE, 200, payload.quota());
            }
            return new ApiFootballResponse<>(items, payload.envelope().paging(), payload.quota());
        } catch (JacksonException | IllegalArgumentException ignored) {
            throw new ApiFootballException(INVALID_RESPONSE, 200, payload.quota());
        }
    }
}

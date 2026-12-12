package pl.lmuml.football.apifootball;

import java.util.Map;

import pl.lmuml.football.apifootball.dto.ApiFootballEnvelope;
import tools.jackson.databind.JsonNode;

// Internal transport snapshot; never a response of the application's public API.
record ApiFootballPayload(byte[] json, ApiFootballEnvelope<JsonNode> envelope,
                          ApiFootballResponse.Quota quota) {

    ApiFootballPayload {
        json = json.clone();
    }

    @Override
    public byte[] json() {
        return json.clone();
    }

    JsonNode requireCompleteResponse(String endpoint, Map<String, String> expected) {
        return requirePage(endpoint, expected, 1, 1);
    }

    JsonNode requirePage(String endpoint, Map<String, String> expected, int page, int pageLimit) {
        var response = envelope.response();
        var parameters = envelope.parameters();
        if (!endpoint.equals(envelope.get()) || envelope.paging() == null
                || !Integer.valueOf(page).equals(envelope.paging().current())
                || envelope.paging().total() == null || envelope.paging().total() < page
                || envelope.paging().total() > pageLimit
                || envelope.errors() == null || !(envelope.errors().isArray() || envelope.errors().isObject())
                || !envelope.errors().isEmpty() || response == null
                || !Integer.valueOf(response.size()).equals(envelope.results())
                || parameters == null || !parameters.isObject() || parameters.size() != expected.size()
                || expected.entrySet().stream().anyMatch(entry ->
                        !entry.getValue().equals(parameters.path(entry.getKey()).asString()))) {
            throw new IllegalArgumentException("Invalid or incomplete API-Football response for " + endpoint + ".");
        }
        return response;
    }
}

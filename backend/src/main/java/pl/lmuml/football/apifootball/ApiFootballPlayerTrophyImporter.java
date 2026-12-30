package pl.lmuml.football.apifootball;

import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import javax.sql.DataSource;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import pl.lmuml.errors.FailureSummary;
import pl.lmuml.football.apifootball.dto.ApiFootballTrophy;
import pl.lmuml.football.matches.FootballTrophy;
import tools.jackson.core.JacksonException;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.MapperFeature;
import tools.jackson.databind.json.JsonMapper;

import static pl.lmuml.football.apifootball.ApiFootballClient.TROPHIES_ENDPOINT;

final class ApiFootballPlayerTrophyImporter {
    private static final Logger LOG = LoggerFactory.getLogger(ApiFootballPlayerTrophyImporter.class);
    private static final TypeReference<List<ApiFootballTrophy>> TROPHIES = new TypeReference<>() {};
    private final JdbcClient jdbc;
    private final JsonMapper json;

    ApiFootballPlayerTrophyImporter(DataSource source, JsonMapper json) {
        jdbc = JdbcClient.create(source);
        this.json = json.rebuild().disable(MapperFeature.ALLOW_COERCION_OF_SCALARS)
                .disable(DeserializationFeature.ACCEPT_FLOAT_AS_INT).build();
    }

    int importTrophies(UUID seasonId, List<Long> playerIds, Instant capturedAt, ApiFootballPayload payload,
            ApiFootballClient client) {
        var parameter = ApiFootballClient.playerBatchParameter(playerIds);
        var response = payload.requireCompleteResponse(TROPHIES_ENDPOINT, Map.ofEntries(parameter));
        if (!response.isArray()) throw invalidResponse();

        var snapshots = snapshots(playerIds, response, client);
        if (snapshots.isEmpty()) return 0;

        return jdbc.sql("""
                INSERT INTO lmuml.football_player_trophies AS stored (player_provider_id, captured_at, items)
                SELECT sample."playerId", :at, sample.items
                FROM jsonb_to_recordset(CAST(:snapshots AS jsonb)) sample("playerId" BIGINT, items JSONB)
                WHERE EXISTS (SELECT 1 FROM lmuml.season_team_player_entries member
                              WHERE member.season_id = :season AND member.player_provider_id = sample."playerId")
                ORDER BY sample."playerId"
                ON CONFLICT (player_provider_id) DO UPDATE
                SET captured_at = EXCLUDED.captured_at, items = EXCLUDED.items
                WHERE stored.captured_at < EXCLUDED.captured_at
                  AND (jsonb_array_length(EXCLUDED.items) > 0 OR jsonb_array_length(stored.items) = 0)
                """).param("season", seasonId).param("at", capturedAt.atOffset(ZoneOffset.UTC))
                .param("snapshots", json.writeValueAsString(snapshots)).update();
    }

    private List<TrophySnapshot> snapshots(List<Long> playerIds, JsonNode response, ApiFootballClient client) {
        if (playerIds.size() == 1) {
            return List.of(new TrophySnapshot(playerIds.getFirst(),
                    ApiFootballTrophyDecoder.winners(json.convertValue(response, TROPHIES))));
        }

        var missing = new HashSet<>(playerIds);
        var snapshots = new ArrayList<TrophySnapshot>();
        for (var player : response) {
            // An unknown or repeated player means the response cannot be trusted at all.
            var id = player.path("id");
            if (!id.isIntegralNumber() || !missing.remove(id.asLong())) throw invalidResponse();
            try {
                snapshots.add(new TrophySnapshot(id.asLong(),
                        ApiFootballTrophyDecoder.winners(json.convertValue(player.get("trophies"), TROPHIES))));
            } catch (JacksonException | IllegalArgumentException unusable) {
                LOG.warn("Skipped unusable API-Football trophies of player {} ({})", id.asLong(), FailureSummary.of(unusable));
                client.recordImportError("player_trophies");
            }
        }
        return snapshots;
    }

    private static IllegalArgumentException invalidResponse() {
        return new IllegalArgumentException("Invalid API-Football player trophy response.");
    }

    private record TrophySnapshot(long playerId, List<FootballTrophy> items) {}
}

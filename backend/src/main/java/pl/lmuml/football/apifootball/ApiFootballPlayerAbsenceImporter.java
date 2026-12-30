package pl.lmuml.football.apifootball;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import javax.sql.DataSource;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import pl.lmuml.errors.FailureSummary;
import pl.lmuml.football.apifootball.dto.ApiFootballPlayerAbsence;
import pl.lmuml.football.matches.PlayerCareer.Absence;
import tools.jackson.core.JacksonException;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.MapperFeature;
import tools.jackson.databind.json.JsonMapper;

import static pl.lmuml.football.apifootball.ApiFootballClient.SIDELINED_ENDPOINT;

final class ApiFootballPlayerAbsenceImporter {
    private static final Logger LOG = LoggerFactory.getLogger(ApiFootballPlayerAbsenceImporter.class);
    private static final TypeReference<List<ApiFootballPlayerAbsence>> ABSENCES = new TypeReference<>() {};
    private static final Comparator<Absence> ABSENCE_ORDER = Comparator.comparing(Absence::startDate).reversed()
            .thenComparing(Absence::endDate, Comparator.nullsLast(Comparator.reverseOrder()))
            .thenComparing(Absence::reason);

    private final JdbcClient jdbc;
    private final JsonMapper json;

    ApiFootballPlayerAbsenceImporter(DataSource source, JsonMapper json) {
        this.jdbc = JdbcClient.create(source);
        this.json = json.rebuild().disable(MapperFeature.ALLOW_COERCION_OF_SCALARS)
                .disable(DeserializationFeature.ACCEPT_FLOAT_AS_INT).build();
    }

    int importAbsences(UUID seasonId, List<Long> playerIds, Instant capturedAt, ApiFootballPayload payload,
            ApiFootballClient client) {
        var parameter = ApiFootballClient.playerBatchParameter(playerIds);
        var response = payload.requireCompleteResponse(SIDELINED_ENDPOINT, Map.ofEntries(parameter));
        if (!response.isArray()) throw invalidResponse();

        var snapshots = snapshots(playerIds, response, client);
        if (snapshots.isEmpty()) return 0;

        return jdbc.sql("""
                INSERT INTO lmuml.football_player_absences AS stored (player_provider_id, captured_at, items)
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

    private List<AbsenceSnapshot> snapshots(List<Long> playerIds, JsonNode response, ApiFootballClient client) {
        if (playerIds.size() == 1) {
            return List.of(new AbsenceSnapshot(playerIds.getFirst(), decode(json.convertValue(response, ABSENCES))));
        }

        var missing = new HashSet<>(playerIds);
        var snapshots = new ArrayList<AbsenceSnapshot>();
        for (var player : response) {
            // An unknown or repeated player means the response cannot be trusted at all.
            var id = player.path("id");
            if (!id.isIntegralNumber() || !missing.remove(id.asLong())) throw invalidResponse();
            try {
                snapshots.add(new AbsenceSnapshot(id.asLong(),
                        decode(json.convertValue(player.get("sidelined"), ABSENCES))));
            } catch (JacksonException | IllegalArgumentException unusable) {
                LOG.warn("Skipped unusable API-Football absences of player {} ({})", id.asLong(), FailureSummary.of(unusable));
                client.recordImportError("player_absences");
            }
        }
        return snapshots;
    }

    private static List<Absence> decode(List<ApiFootballPlayerAbsence> rows) {
        if (rows == null) throw invalidResponse();

        var items = new HashSet<Absence>();
        for (var row : rows) {
            if (row == null || row.type() == null || row.type().isBlank() || row.start() == null) {
                throw invalidResponse();
            }
            var reason = row.type().strip();
            if (reason.length() > 200) throw invalidResponse();
            var start = date(row.start());
            var endText = row.end() == null ? "" : row.end().strip();
            var end = endText.isEmpty() || "Unknown".equalsIgnoreCase(endText) ? null : date(endText);
            if (end != null && end.isBefore(start)) throw invalidResponse();
            items.add(new Absence(reason, start, end));
        }
        return items.stream().sorted(ABSENCE_ORDER).toList();
    }

    private static LocalDate date(String raw) {
        try {
            var date = LocalDate.parse(raw.strip());
            if (date.getYear() < 1000 || date.getYear() > 9999) throw invalidResponse();
            return date;
        } catch (DateTimeParseException ignored) {
            throw invalidResponse();
        }
    }

    private static IllegalArgumentException invalidResponse() {
        return new IllegalArgumentException("Invalid API-Football player absence response.");
    }

    private record AbsenceSnapshot(long playerId, List<Absence> items) {}
}

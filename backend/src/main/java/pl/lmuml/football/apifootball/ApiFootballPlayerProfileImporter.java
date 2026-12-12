package pl.lmuml.football.apifootball;

import java.sql.Types;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.format.DateTimeParseException;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;
import javax.sql.DataSource;

import org.springframework.jdbc.core.simple.JdbcClient;
import pl.lmuml.football.apifootball.dto.ApiFootballPlayerProfile;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.MapperFeature;
import tools.jackson.databind.json.JsonMapper;

final class ApiFootballPlayerProfileImporter {
    private static final Pattern HEIGHT = Pattern.compile("([1-9][0-9]{0,2})(?:\\s*cm)?", Pattern.CASE_INSENSITIVE);
    private static final Pattern WEIGHT = Pattern.compile("([1-9][0-9]{0,2})(?:\\s*kg)?", Pattern.CASE_INSENSITIVE);
    private final JdbcClient jdbc;
    private final JsonMapper json;

    ApiFootballPlayerProfileImporter(DataSource source, JsonMapper json) {
        jdbc = JdbcClient.create(source);
        this.json = json.rebuild().disable(MapperFeature.ALLOW_COERCION_OF_SCALARS)
                .disable(DeserializationFeature.ACCEPT_FLOAT_AS_INT).build();
    }

    int importProfile(UUID seasonId, long playerId, Instant capturedAt, ApiFootballPayload payload) {
        if (playerId <= 0) throw new IllegalArgumentException("A positive player ID is required.");
        var response = payload.requireCompleteResponse(ApiFootballClient.PLAYER_PROFILES_ENDPOINT,
                Map.of("player", Long.toString(playerId)));
        if (!response.isArray() || response.size() > 1) throw invalidProfile();
        if (response.isEmpty()) return 0;

        var profile = json.convertValue(response.get(0), ApiFootballPlayerProfile.class);
        if (profile == null || profile.player() == null || !Long.valueOf(playerId).equals(profile.player().id())) {
            throw invalidProfile();
        }
        var player = profile.player();
        var birth = player.birth();
        var at = capturedAt.atOffset(ZoneOffset.UTC);
        var firstName = text(player.firstname());
        var lastName = text(player.lastname());
        var birthDate = birth == null ? null : birthDate(birth.date(), at.toLocalDate());
        var birthPlace = birth == null ? null : text(birth.place());
        var birthCountry = birth == null ? null : text(birth.country());
        var height = measurement(player.height(), HEIGHT);
        var weight = measurement(player.weight(), WEIGHT);
        if (firstName == null && lastName == null && birthDate == null && birthPlace == null
                && birthCountry == null && height == null && weight == null) return 0;

        return jdbc.sql("""
                INSERT INTO lmuml.football_player_profiles AS stored
                    (player_provider_id, first_name, last_name, birth_date, birth_place, birth_country,
                     height_cm, weight_kg, captured_at)
                SELECT :player, :firstName, :lastName, :birthDate, :birthPlace, :birthCountry, :height, :weight, :at
                WHERE EXISTS (SELECT 1 FROM lmuml.season_team_player_entries member
                              WHERE member.season_id = :season AND member.player_provider_id = :player)
                ON CONFLICT (player_provider_id) DO UPDATE
                SET first_name = coalesce(EXCLUDED.first_name, stored.first_name),
                    last_name = coalesce(EXCLUDED.last_name, stored.last_name),
                    birth_date = coalesce(EXCLUDED.birth_date, stored.birth_date),
                    birth_place = coalesce(EXCLUDED.birth_place, stored.birth_place),
                    birth_country = coalesce(EXCLUDED.birth_country, stored.birth_country),
                    height_cm = coalesce(EXCLUDED.height_cm, stored.height_cm),
                    weight_kg = coalesce(EXCLUDED.weight_kg, stored.weight_kg),
                    captured_at = EXCLUDED.captured_at
                WHERE stored.captured_at < EXCLUDED.captured_at
                """).param("player", playerId).param("season", seasonId).param("at", at)
                .param("firstName", firstName, Types.VARCHAR).param("lastName", lastName, Types.VARCHAR)
                .param("birthDate", birthDate, Types.DATE).param("birthPlace", birthPlace, Types.VARCHAR)
                .param("birthCountry", birthCountry, Types.VARCHAR).param("height", height, Types.INTEGER)
                .param("weight", weight, Types.INTEGER).update();
    }

    private static String text(String raw) {
        if (raw == null) return null;
        var value = raw.strip();
        return value.isEmpty() || value.length() > 120 ? null : value;
    }

    private static LocalDate birthDate(String raw, LocalDate today) {
        if (raw == null) return null;
        try {
            var date = LocalDate.parse(raw.strip());
            return date.getYear() >= 1000 && !date.isAfter(today) ? date : null;
        } catch (DateTimeParseException ignored) {
            return null;
        }
    }

    private static Integer measurement(String raw, Pattern format) {
        if (raw == null) return null;
        var matcher = format.matcher(raw.strip());
        return matcher.matches() ? Integer.valueOf(matcher.group(1)) : null;
    }

    private static IllegalArgumentException invalidProfile() {
        return new IllegalArgumentException("Invalid API-Football player profile response.");
    }
}

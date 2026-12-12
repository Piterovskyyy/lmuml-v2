package pl.lmuml.football.apifootball;

import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import javax.sql.DataSource;

import org.springframework.jdbc.core.simple.JdbcClient;
import pl.lmuml.football.apifootball.dto.ApiFootballTeam;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.MapperFeature;
import tools.jackson.databind.json.JsonMapper;

final class ApiFootballTeamProfileImporter {
    private static final TypeReference<List<ApiFootballTeam>> TEAMS = new TypeReference<>() {};

    private final JdbcClient jdbc;
    private final JsonMapper json;

    ApiFootballTeamProfileImporter(DataSource source, JsonMapper json) {
        jdbc = JdbcClient.create(source);
        this.json = json.rebuild().disable(MapperFeature.ALLOW_COERCION_OF_SCALARS)
                .disable(DeserializationFeature.ACCEPT_FLOAT_AS_INT).build();
    }

    int importProfiles(UUID seasonId, long leagueId, int year, Instant capturedAt, ApiFootballPayload payload) {
        var profiles = profiles(leagueId, year, payload);
        if (profiles.isEmpty()) return 0;

        return jdbc.sql("""
                WITH participants AS (
                    SELECT home_team_id AS team_id FROM lmuml.matches WHERE season_id = :season
                    UNION
                    SELECT away_team_id FROM lmuml.matches WHERE season_id = :season
                    UNION
                    SELECT team_id FROM lmuml.season_standings WHERE season_id = :season
                )
                INSERT INTO lmuml.season_team_profiles AS stored (
                    season_id, team_id, captured_at, code, country, founded, stadium_name,
                    stadium_city, stadium_capacity, stadium_image_url, stadium_api_football_id
                )
                SELECT season.id, team.id, :at, profile.code, profile.country, profile.founded,
                    profile."stadiumName", profile."stadiumCity", profile."stadiumCapacity", profile."stadiumImageUrl",
                    profile."stadiumId"
                FROM jsonb_to_recordset(CAST(:profiles AS jsonb)) AS profile (
                    "providerTeamId" BIGINT, code TEXT, country TEXT, founded INTEGER,
                    "stadiumName" TEXT, "stadiumCity" TEXT, "stadiumCapacity" INTEGER, "stadiumImageUrl" TEXT,
                    "stadiumId" BIGINT
                )
                JOIN lmuml.teams team ON team.api_football_id = profile."providerTeamId"
                JOIN participants ON participants.team_id = team.id
                JOIN lmuml.seasons season ON season.id = :season AND season.start_year = :year
                JOIN lmuml.competitions competition ON competition.id = season.competition_id
                    AND competition.api_football_id = :league
                ORDER BY team.id
                ON CONFLICT (season_id, team_id) DO UPDATE SET captured_at = EXCLUDED.captured_at,
                    code = EXCLUDED.code, country = EXCLUDED.country, founded = EXCLUDED.founded,
                    stadium_name = EXCLUDED.stadium_name, stadium_city = EXCLUDED.stadium_city,
                    stadium_capacity = EXCLUDED.stadium_capacity, stadium_image_url = EXCLUDED.stadium_image_url,
                    stadium_api_football_id = EXCLUDED.stadium_api_football_id
                WHERE stored.captured_at < EXCLUDED.captured_at
                   OR (stored.captured_at = EXCLUDED.captured_at AND stored.stadium_api_football_id IS NULL
                       AND EXCLUDED.stadium_api_football_id IS NOT NULL
                       AND (stored.code, stored.country, stored.founded, stored.stadium_name, stored.stadium_city,
                            stored.stadium_capacity, stored.stadium_image_url)
                       IS NOT DISTINCT FROM
                           (EXCLUDED.code, EXCLUDED.country, EXCLUDED.founded, EXCLUDED.stadium_name, EXCLUDED.stadium_city,
                            EXCLUDED.stadium_capacity, EXCLUDED.stadium_image_url))
                """).param("season", seasonId).param("league", leagueId).param("year", year)
                .param("at", capturedAt.atOffset(ZoneOffset.UTC)).param("profiles", json.writeValueAsString(profiles))
                .update();
    }

    private List<Profile> profiles(long leagueId, int year, ApiFootballPayload payload) {
        var response = payload.requireCompleteResponse(ApiFootballClient.TEAMS_ENDPOINT,
                Map.of("league", Long.toString(leagueId), "season", Integer.toString(year)));
        if (!response.isArray()) throw invalidProfiles();

        var profiles = new ArrayList<Profile>();
        var seen = new HashSet<Long>();
        for (var item : json.convertValue(response, TEAMS)) {
            var team = item == null ? null : item.team();
            if (team == null || team.id() == null || team.id() <= 0 || !seen.add(team.id())) {
                throw invalidProfiles();
            }
            var venue = item.venue();
            var profile = new Profile(team.id(), text(team.code(), 12), text(team.country(), 120),
                    founded(team.founded()), venue == null ? null : text(venue.name(), 200),
                    venue == null ? null : text(venue.city(), 120), venue == null ? null : capacity(venue.capacity()),
                    venue == null ? null : ApiFootballMedia.imageUrl(venue.image()),
                    venue != null && venue.id() != null && venue.id() > 0 ? venue.id() : null);
            if (profile.hasFacts()) profiles.add(profile);
        }
        return profiles;
    }

    private static String text(String raw, int limit) {
        if (raw == null) return null;
        var value = raw.strip();
        return value.isEmpty() || value.length() > limit ? null : value;
    }

    private static Integer founded(Integer year) {
        return year != null && year >= 1000 && year <= 9999 ? year : null;
    }

    private static Integer capacity(Integer value) {
        return value != null && value > 0 ? value : null;
    }

    private static IllegalArgumentException invalidProfiles() {
        return new IllegalArgumentException("Invalid API-Football team profiles.");
    }

    private record Profile(long providerTeamId, String code, String country, Integer founded, String stadiumName,
                           String stadiumCity, Integer stadiumCapacity, String stadiumImageUrl, Long stadiumId) {
        boolean hasFacts() {
            return code != null || country != null || founded != null || stadiumName != null
                    || stadiumCity != null || stadiumCapacity != null || stadiumImageUrl != null || stadiumId != null;
        }
    }
}

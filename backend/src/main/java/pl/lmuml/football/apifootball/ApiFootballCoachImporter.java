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
import pl.lmuml.football.apifootball.dto.ApiFootballCoach;
import pl.lmuml.football.apifootball.dto.ApiFootballTrophy;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.MapperFeature;
import tools.jackson.databind.json.JsonMapper;

final class ApiFootballCoachImporter {
    private static final TypeReference<List<ApiFootballCoach>> COACHES = new TypeReference<>() {};
    private static final TypeReference<List<ApiFootballTrophy>> TROPHIES = new TypeReference<>() {};

    private final JdbcClient jdbc;
    private final JsonMapper json;

    ApiFootballCoachImporter(DataSource source, JsonMapper json) {
        this.jdbc = JdbcClient.create(source);
        this.json = json.rebuild().disable(MapperFeature.ALLOW_COERCION_OF_SCALARS)
                .disable(DeserializationFeature.ACCEPT_FLOAT_AS_INT).build();
    }

    int importCoaches(UUID seasonId, long leagueId, int year, long teamId, Instant capturedAt,
                     ApiFootballPayload payload) {
        var tenures = teamTenures(teamId, payload);
        if (tenures.isEmpty()) return 0;
        var at = capturedAt.atOffset(ZoneOffset.UTC);

        return jdbc.sql("""
                WITH target_club AS (
                    SELECT s.id AS season_id, t.id AS team_id,
                           coalesce(s.starts_on, dates.first_day) AS season_start,
                           least(coalesce(s.ends_on, dates.last_day), :day) AS tenure_limit
                    FROM lmuml.seasons s
                    JOIN lmuml.competitions c ON c.id = s.competition_id
                    JOIN lmuml.teams t ON t.api_football_id = :providerTeam
                    CROSS JOIN LATERAL (
                        SELECT min(m.kickoff_at AT TIME ZONE 'UTC')::date AS first_day,
                               max(m.kickoff_at AT TIME ZONE 'UTC')::date AS last_day
                        FROM lmuml.matches m WHERE m.season_id = s.id
                    ) dates
                    WHERE s.id = :season AND s.start_year = :year AND c.api_football_id = :league
                      AND (EXISTS (SELECT 1 FROM lmuml.matches m
                              WHERE m.season_id = s.id AND t.id IN (m.home_team_id, m.away_team_id))
                           OR EXISTS (SELECT 1 FROM lmuml.season_standings st
                              WHERE st.season_id = s.id AND st.team_id = t.id))
                ), matching_tenures AS (
                    SELECT DISTINCT ON (p."coachId")
                           club.season_id, club.team_id, p."coachId" AS coach_provider_id,
                           p.name, p."photoUrl" AS photo_url, p.nationality,
                           p."startedOn" AS started_on, p."endedOn" AS ended_on
                    FROM target_club club
                    CROSS JOIN jsonb_to_recordset(CAST(:tenures AS jsonb)) AS p(
                        "coachId" BIGINT, name TEXT, "photoUrl" TEXT, nationality TEXT, "startedOn" DATE, "endedOn" DATE
                    )
                    WHERE p."startedOn" <= club.tenure_limit
                      AND (p."endedOn" IS NULL OR p."endedOn" >= club.season_start)
                      AND club.season_start <= club.tenure_limit
                    ORDER BY p."coachId", p."startedOn" DESC, p."endedOn" DESC NULLS LAST
                ), upserted_profiles AS (
                    INSERT INTO lmuml.football_coaches AS stored
                        (api_football_id, name, photo_url, nationality, profile_captured_at)
                    SELECT coach_provider_id, name, photo_url, nationality, :at
                    FROM matching_tenures
                    ORDER BY coach_provider_id
                    ON CONFLICT (api_football_id) DO UPDATE
                    SET name = EXCLUDED.name,
                        photo_url = coalesce(EXCLUDED.photo_url, stored.photo_url),
                        nationality = coalesce(EXCLUDED.nationality, stored.nationality),
                        profile_captured_at = EXCLUDED.profile_captured_at
                    WHERE stored.profile_captured_at IS NULL OR stored.profile_captured_at < EXCLUDED.profile_captured_at
                    RETURNING api_football_id
                )
                INSERT INTO lmuml.season_team_coaches AS stored
                    (season_id, team_id, coach_provider_id, captured_at, started_on, ended_on)
                SELECT tenure.season_id, tenure.team_id, coalesce(profile.api_football_id, tenure.coach_provider_id),
                       :at, tenure.started_on, tenure.ended_on
                FROM matching_tenures tenure
                -- A historical tenure can be new even when its shared profile is fresher.
                LEFT JOIN upserted_profiles profile ON profile.api_football_id = tenure.coach_provider_id
                ORDER BY tenure.coach_provider_id
                ON CONFLICT (season_id, team_id, coach_provider_id) DO UPDATE
                SET captured_at = EXCLUDED.captured_at,
                    started_on = EXCLUDED.started_on,
                    ended_on = CASE WHEN stored.started_on = EXCLUDED.started_on
                        THEN coalesce(EXCLUDED.ended_on, stored.ended_on) ELSE EXCLUDED.ended_on END
                WHERE stored.captured_at < EXCLUDED.captured_at
                """).param("season", seasonId).param("league", leagueId).param("year", year)
                .param("providerTeam", teamId).param("day", at.toLocalDate()).param("at", at)
                .param("tenures", json.writeValueAsString(tenures)).update();
    }

    int importTrophies(long coachId, Instant capturedAt, ApiFootballPayload payload) {
        var rows = payload.requireCompleteResponse(ApiFootballClient.TROPHIES_ENDPOINT,
                Map.of("coach", Long.toString(coachId)));
        if (!rows.isArray()) throw invalidResponse();

        var trophies = ApiFootballTrophyDecoder.winners(json.convertValue(rows, TROPHIES));

        return jdbc.sql("""
                INSERT INTO lmuml.coach_trophies AS stored (coach_provider_id, captured_at, items)
                SELECT :coach, :at, CAST(:items AS jsonb)
                WHERE EXISTS (SELECT 1 FROM lmuml.season_team_coaches WHERE coach_provider_id = :coach)
                ON CONFLICT (coach_provider_id) DO UPDATE
                SET captured_at = EXCLUDED.captured_at, items = EXCLUDED.items
                WHERE stored.captured_at < EXCLUDED.captured_at
                  AND (jsonb_array_length(EXCLUDED.items) > 0 OR jsonb_array_length(stored.items) = 0)
                """).param("coach", coachId).param("at", capturedAt.atOffset(ZoneOffset.UTC))
                .param("items", json.writeValueAsString(trophies))
                .update();
    }

    private List<CoachTenure> teamTenures(long teamId, ApiFootballPayload payload) {
        var rows = payload.requireCompleteResponse(ApiFootballClient.COACHES_ENDPOINT,
                Map.of("team", Long.toString(teamId)));
        if (!rows.isArray()) throw invalidResponse();

        var tenures = new ArrayList<CoachTenure>();
        var seen = new HashSet<Long>();
        for (var coach : json.convertValue(rows, COACHES)) {
            if (coach == null || coach.id() == null || coach.id() <= 0 || !seen.add(coach.id())) {
                throw invalidResponse();
            }
            if (coach.career() == null) continue;

            var name = required(coach.name(), 200);
            for (var stint : coach.career()) {
                if (stint == null) throw invalidResponse();
                if (stint.team() == null || !Long.valueOf(teamId).equals(stint.team().id())
                        || stint.start() == null) continue;
                if (stint.end() != null && stint.end().isBefore(stint.start())) throw invalidResponse();
                tenures.add(new CoachTenure(coach.id(), name, ApiFootballMedia.imageUrl(coach.photo()),
                        text(coach.nationality(), 120), stint.start().toString(),
                        stint.end() == null ? null : stint.end().toString()));
            }
        }
        return tenures;
    }

    private static String text(String raw, int limit) {
        if (raw == null) return null;
        var value = raw.strip();
        return value.isEmpty() || value.length() > limit ? null : value;
    }

    private static String required(String raw, int limit) {
        var value = text(raw, limit);
        if (value == null) throw invalidResponse();
        return value;
    }

    private static IllegalArgumentException invalidResponse() {
        return new IllegalArgumentException("Invalid API-Football coach response.");
    }

    private record CoachTenure(long coachId, String name, String photoUrl, String nationality,
                               String startedOn, String endedOn) {}

}

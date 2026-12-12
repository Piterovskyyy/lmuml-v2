package pl.lmuml.football.apifootball;

import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.TreeSet;
import java.util.UUID;
import javax.sql.DataSource;

import org.springframework.jdbc.core.simple.JdbcClient;
import pl.lmuml.football.apifootball.dto.ApiFootballSeasonPlayer;
import pl.lmuml.football.matches.PlayerCareer.Club;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.MapperFeature;
import tools.jackson.databind.json.JsonMapper;

import static pl.lmuml.football.apifootball.ApiFootballClient.PLAYERS_ENDPOINT;
import static pl.lmuml.football.apifootball.ApiFootballClient.PLAYER_STATISTICS_SEASONS_ENDPOINT;

final class ApiFootballPlayerPerformanceImporter {
    private final JdbcClient jdbc;
    private final JsonMapper json;

    ApiFootballPlayerPerformanceImporter(DataSource source, JsonMapper json) {
        this.jdbc = JdbcClient.create(source);
        this.json = json.rebuild().disable(MapperFeature.ALLOW_COERCION_OF_SCALARS)
                .disable(DeserializationFeature.ACCEPT_FLOAT_AS_INT).build();
    }

    int importAvailableSeasons(UUID activeSeasonId, long playerId, Instant capturedAt, ApiFootballPayload payload) {
        if (playerId <= 0) throw new IllegalArgumentException("A positive player ID is required.");
        var response = payload.requireCompleteResponse(PLAYER_STATISTICS_SEASONS_ENDPOINT,
                Map.of("player", Long.toString(playerId)));
        if (!response.isArray()) throw invalidPerformance();

        var years = new TreeSet<Integer>(Comparator.reverseOrder());
        for (var entry : response) {
            if (!entry.isIntegralNumber() || !entry.canConvertToInt()) throw invalidPerformance();
            int year = entry.asInt();
            if (year < 1000 || year > 9999) throw invalidPerformance();
            years.add(year);
        }
        if (years.isEmpty()) return 0;

        return jdbc.sql("""
                INSERT INTO lmuml.football_player_statistics_seasons AS stored (player_provider_id, captured_at, years)
                SELECT :player, :at, CAST(:years AS jsonb)
                WHERE EXISTS (SELECT 1 FROM lmuml.season_team_player_entries member
                              WHERE member.season_id = :season AND member.player_provider_id = :player)
                ON CONFLICT (player_provider_id) DO UPDATE
                SET captured_at = EXCLUDED.captured_at, years = EXCLUDED.years
                WHERE stored.captured_at < EXCLUDED.captured_at
                """).param("player", playerId).param("season", activeSeasonId)
                .param("at", capturedAt.atOffset(ZoneOffset.UTC)).param("years", json.writeValueAsString(years))
                .update();
    }

    int importPerformance(UUID activeSeasonId, long playerId, long leagueId, int year, Instant capturedAt,
            ApiFootballPayload payload) {
        if (playerId <= 0 || leagueId <= 0 || year < 1000 || year > 9999) throw invalidPerformance();
        var performances = readPerformance(playerId, leagueId, year, payload);
        return jdbc.sql("""
                INSERT INTO lmuml.football_player_season_statistics AS stored
                    (player_provider_id, competition_id, season_year, captured_at, items)
                SELECT :player, competition.id, :year, :at, CAST(:items AS jsonb)
                FROM lmuml.seasons season
                JOIN lmuml.competitions competition ON competition.id = season.competition_id
                WHERE season.id = :season AND competition.api_football_id = :league
                  AND season.start_year >= :year
                  AND season.code = concat('api-football-', competition.api_football_id, '-', season.start_year)
                  AND EXISTS (SELECT 1 FROM lmuml.season_team_player_entries member
                              WHERE member.season_id = season.id AND member.player_provider_id = :player)
                ON CONFLICT (player_provider_id, competition_id, season_year) DO UPDATE
                SET captured_at = EXCLUDED.captured_at, items = EXCLUDED.items
                WHERE (stored.captured_at IS NULL OR stored.captured_at < EXCLUDED.captured_at)
                  AND (jsonb_array_length(stored.items) = 0 OR jsonb_array_length(EXCLUDED.items) > 0)
                """).param("player", playerId).param("season", activeSeasonId).param("league", leagueId)
                .param("year", year).param("at", capturedAt.atOffset(ZoneOffset.UTC))
                .param("items", json.writeValueAsString(performances)).update();
    }

    private List<Performance> readPerformance(long playerId, long leagueId, int year, ApiFootballPayload payload) {
        var response = payload.requireCompleteResponse(PLAYERS_ENDPOINT, Map.of(
                "id", Long.toString(playerId), "league", Long.toString(leagueId), "season", Integer.toString(year)));
        if (!response.isArray() || response.size() > 1) throw invalidPerformance();
        if (response.isEmpty()) return List.of();

        var player = json.convertValue(response.get(0), ApiFootballSeasonPlayer.class);
        if (player == null || player.player() == null || !Long.valueOf(playerId).equals(player.player().id())
                || player.statistics() == null) {
            throw invalidPerformance();
        }

        var teams = new HashSet<Long>();
        var performances = new ArrayList<Performance>();
        for (var row : player.statistics()) {
            if (row == null || row.league() == null || !Long.valueOf(leagueId).equals(row.league().id())
                    || !Integer.valueOf(year).equals(row.league().season()) || row.team() == null
                    || row.team().id() == null || row.team().id() <= 0 || !teams.add(row.team().id())
                    || row.team().name() == null || row.team().name().isBlank()
                    || row.team().name().strip().length() > 200 || row.games() == null) {
                throw invalidPerformance();
            }
            var club = new Club(row.team().id(), row.team().name().strip(), ApiFootballMedia.imageUrl(row.team().logo()));
            var appearances = count(row.games().appearances());
            var minutes = count(row.games().minutes());
            var goals = row.goals() == null ? null : count(row.goals().total());
            var assists = row.goals() == null ? null : count(row.goals().assists());
            if (appearances != null || minutes != null || goals != null || assists != null) {
                performances.add(new Performance(club, appearances, goals, assists, minutes));
            }
        }
        return performances.stream().sorted(Comparator.comparingLong(row -> row.team().id())).toList();
    }

    private static Integer count(Integer value) {
        if (value != null && value < 0) throw invalidPerformance();
        return value;
    }

    private static IllegalArgumentException invalidPerformance() {
        return new IllegalArgumentException("Invalid API-Football player season statistics.");
    }

    private record Performance(Club team, Integer appearances, Integer goals, Integer assists, Integer minutes) {}
}

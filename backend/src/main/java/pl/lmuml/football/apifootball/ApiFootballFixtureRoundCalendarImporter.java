package pl.lmuml.football.apifootball;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.format.DateTimeParseException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeSet;
import javax.sql.DataSource;

import org.springframework.jdbc.core.simple.JdbcClient;
import pl.lmuml.football.apifootball.ApiFootballProRefreshStore.Season;
import pl.lmuml.football.apifootball.dto.ApiFootballFixtureRound;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.MapperFeature;
import tools.jackson.databind.json.JsonMapper;

import static pl.lmuml.football.apifootball.ApiFootballClient.FIXTURE_ROUNDS_ENDPOINT;
import static pl.lmuml.football.apifootball.ApiFootballClient.FIXTURE_ROUNDS_TIME_ZONE;

final class ApiFootballFixtureRoundCalendarImporter {
    private static final TypeReference<List<ApiFootballFixtureRound>> ROUNDS = new TypeReference<>() {};

    private final JdbcClient jdbc;
    private final JsonMapper json;

    ApiFootballFixtureRoundCalendarImporter(DataSource source, JsonMapper json) {
        this.jdbc = JdbcClient.create(source);
        this.json = json.rebuild().disable(MapperFeature.ALLOW_COERCION_OF_SCALARS).build();
    }

    int importCalendar(Season season, Instant capturedAt, ApiFootballPayload payload) {
        var rounds = decode(season, payload);
        if (rounds.isEmpty()) return 0;

        return jdbc.sql("""
                INSERT INTO lmuml.season_fixture_round_calendars AS stored (season_id, captured_at, rounds)
                SELECT season.id, :at, CAST(:rounds AS jsonb)
                FROM lmuml.seasons season
                JOIN lmuml.competitions competition ON competition.id = season.competition_id
                WHERE season.id = :season AND season.start_year = :year
                  AND competition.api_football_id = :league
                  AND season.code = concat('api-football-', competition.api_football_id, '-', season.start_year)
                ON CONFLICT (season_id) DO UPDATE
                SET captured_at = EXCLUDED.captured_at, rounds = EXCLUDED.rounds
                WHERE stored.captured_at < EXCLUDED.captured_at
                """).param("season", season.id()).param("league", season.leagueId()).param("year", season.year())
                .param("at", capturedAt.atOffset(ZoneOffset.UTC)).param("rounds", json.writeValueAsString(rounds))
                .update();
    }

    private List<RoundDates> decode(Season season, ApiFootballPayload payload) {
        var response = payload.requireCompleteResponse(FIXTURE_ROUNDS_ENDPOINT, Map.of(
                "league", Long.toString(season.leagueId()), "season", Integer.toString(season.year()),
                "dates", "true", "timezone", FIXTURE_ROUNDS_TIME_ZONE));
        if (!response.isArray()) throw invalidCalendar();

        // The provider can list one round twice, under two spellings of its name.
        var rounds = new LinkedHashMap<String, TreeSet<String>>();
        for (var item : json.convertValue(response, ROUNDS)) {
            if (item == null || item.dates() == null) throw invalidCalendar();
            var name = ApiFootballRoundName.normalize(item.round());
            if (name == null || name.length() > 200) throw invalidCalendar();

            var dates = rounds.computeIfAbsent(name, round -> new TreeSet<>());
            for (var date : item.dates()) {
                dates.add(requireDate(date));
            }
        }
        return rounds.entrySet().stream().filter(round -> !round.getValue().isEmpty())
                .map(round -> new RoundDates(round.getKey(), List.copyOf(round.getValue()))).toList();
    }

    private static String requireDate(String raw) {
        if (raw == null || raw.length() != 10) throw invalidCalendar();
        try {
            if (LocalDate.parse(raw).getYear() < 1000) throw invalidCalendar();
            return raw;
        } catch (DateTimeParseException ignored) {
            throw invalidCalendar();
        }
    }

    private static IllegalArgumentException invalidCalendar() {
        return new IllegalArgumentException("Invalid API-Football fixture round calendar.");
    }

    private record RoundDates(String tournamentRound, List<String> dates) {}
}

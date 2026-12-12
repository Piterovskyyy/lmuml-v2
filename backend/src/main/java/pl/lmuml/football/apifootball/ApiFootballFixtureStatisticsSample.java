package pl.lmuml.football.apifootball;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.regex.Pattern;

import pl.lmuml.football.apifootball.dto.ApiFootballHalfStatistics;
import pl.lmuml.football.apifootball.dto.ApiFootballStatistics;
import pl.lmuml.football.apifootball.dto.ApiFootballStatistics.Statistic;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

record ApiFootballFixtureStatisticsSample(long fixtureId, Instant capturedAt, List<TeamStatistics> teams) {

    private static final TypeReference<List<ApiFootballStatistics>> TEAMS = new TypeReference<>() {};
    private static final TypeReference<List<ApiFootballHalfStatistics>> HALF_TEAMS = new TypeReference<>() {};
    private static final Pattern PERCENTAGE = Pattern.compile("[0-9]{1,3}(?:\\.[0-9]{1,2})?%");

    ApiFootballFixtureStatisticsSample {
        // PostgreSQL stores timestamps with microsecond precision.
        capturedAt = Objects.requireNonNull(capturedAt).truncatedTo(ChronoUnit.MICROS);
        teams = List.copyOf(teams);
        if (fixtureId <= 0 || teams.size() != 2 || teams.get(0).teamId() == teams.get(1).teamId()
                || !teams.get(0).statistics().comparableWith(teams.get(1).statistics())) {
            throw new IllegalArgumentException("Expected two distinct fixture teams with comparable statistics.");
        }
    }

    static ApiFootballFixtureStatisticsSample decode(long fixtureId, Instant capturedAt, JsonNode payload,
            JsonMapper json) {
        var response = ApiFootballFixturePayload.response(fixtureId, ApiFootballClient.FIXTURE_STATISTICS_ENDPOINT,
                "fixture", payload);
        return decodeSection(fixtureId, capturedAt, response, json);
    }

    static ApiFootballFixtureStatisticsSample decodeSection(long fixtureId, Instant capturedAt, JsonNode items,
            JsonMapper json) {
        var teams = ApiFootballFixturePayload.decodeArray(items, json, TEAMS).stream()
                .map(ApiFootballFixtureStatisticsSample::decodeTeam)
                .toList();
        return new ApiFootballFixtureStatisticsSample(fixtureId, capturedAt, teams);
    }

    static Map<Half, ApiFootballFixtureStatisticsSample> decodeHalves(long fixtureId, Instant capturedAt,
            ApiFootballPayload payload, JsonMapper json) {
        if (fixtureId <= 0) throw new IllegalArgumentException("A positive fixture ID is required.");
        var response = payload.requireCompleteResponse(ApiFootballClient.FIXTURE_STATISTICS_ENDPOINT,
                Map.of("fixture", Long.toString(fixtureId), "half", "true"));
        var teams = ApiFootballFixturePayload.decodeArray(response, json, HALF_TEAMS);
        if (teams.isEmpty()) return Map.of();
        if (teams.size() != 2 || teams.stream().anyMatch(team ->
                team == null || team.team() == null || team.team().id() == null || team.team().id() <= 0)
                || teams.getFirst().team().id().equals(teams.getLast().team().id())) {
            throw new IllegalArgumentException("Expected two distinct fixture teams for statistics by half.");
        }

        var first = teams.getFirst();
        var second = teams.getLast();
        var halves = new EnumMap<Half, ApiFootballFixtureStatisticsSample>(Half.class);
        addHalf(halves, Half.FIRST_HALF, fixtureId, capturedAt, first.team().id(), second.team().id(),
                first.firstHalf(), second.firstHalf());
        addHalf(halves, Half.SECOND_HALF, fixtureId, capturedAt, first.team().id(), second.team().id(),
                first.secondHalf(), second.secondHalf());
        return halves;
    }

    private static void addHalf(Map<Half, ApiFootballFixtureStatisticsSample> halves, Half half, long fixtureId,
            Instant capturedAt, long firstTeam, long secondTeam, List<Statistic> first, List<Statistic> second) {
        if (first == null || second == null || first.isEmpty() || second.isEmpty()) return;

        var firstStats = decodeMetrics(first);
        var secondStats = decodeMetrics(second);
        if (firstStats.comparableWith(secondStats)) {
            halves.put(half, new ApiFootballFixtureStatisticsSample(fixtureId, capturedAt,
                    List.of(new TeamStatistics(firstTeam, firstStats), new TeamStatistics(secondTeam, secondStats))));
        }
    }

    private static TeamStatistics decodeTeam(ApiFootballStatistics item) {
        if (item == null || item.team() == null || item.team().id() == null || item.team().id() <= 0
                || item.statistics() == null) {
            throw new IllegalArgumentException("Fixture statistics require a team ID and a list of metrics.");
        }
        return new TeamStatistics(item.team().id(), decodeMetrics(item.statistics()));
    }

    private static Statistics decodeMetrics(List<Statistic> entries) {
        var known = new EnumMap<Metric, JsonNode>(Metric.class);
        for (var entry : entries) {
            if (entry == null || entry.type() == null || entry.type().isBlank()) {
                throw new IllegalArgumentException("Invalid fixture statistics metric.");
            }
            var metric = Metric.fromProviderName(entry.type());
            if (metric != null) {
                if (known.containsKey(metric)) {
                    throw new IllegalArgumentException("Duplicate fixture statistics metric.");
                }
                known.put(metric, entry.value());
            }
        }
        return new Statistics(
                count(known.get(Metric.SHOTS_TOTAL)),
                count(known.get(Metric.SHOTS_ON_TARGET)),
                percentage(known.get(Metric.POSSESSION)),
                count(known.get(Metric.CORNERS)),
                count(known.get(Metric.FOULS)),
                count(known.get(Metric.SAVES)));
    }

    private static Integer count(JsonNode value) {
        if (value == null || value.isNull()) return null;
        if (!value.isIntegralNumber() || !value.canConvertToInt() || value.asInt() < 0) {
            throw new IllegalArgumentException("Expected a non-negative metric count.");
        }
        return value.asInt();
    }

    private static BigDecimal percentage(JsonNode value) {
        if (value == null || value.isNull()) return null;
        BigDecimal percent;
        if (value.isNumber()) {
            percent = value.decimalValue();
        } else if (value.isString() && PERCENTAGE.matcher(value.asString()).matches()) {
            String text = value.asString();
            percent = new BigDecimal(text.substring(0, text.length() - 1));
        } else {
            throw new IllegalArgumentException("Expected a ball possession percentage.");
        }
        if (percent.signum() < 0 || percent.compareTo(BigDecimal.valueOf(100)) > 0
                || percent.stripTrailingZeros().scale() > 2) {
            throw new IllegalArgumentException("Ball possession percentage is outside its range or precision.");
        }
        return percent.setScale(2, RoundingMode.UNNECESSARY);
    }

    private enum Metric {
        SHOTS_TOTAL, SHOTS_ON_TARGET, POSSESSION, CORNERS, FOULS, SAVES;

        static Metric fromProviderName(String name) {
            return switch (name) {
                case "Total Shots" -> SHOTS_TOTAL;
                case "Shots on Goal" -> SHOTS_ON_TARGET;
                case "Ball Possession" -> POSSESSION;
                case "Corner Kicks" -> CORNERS;
                case "Fouls" -> FOULS;
                case "Goalkeeper Saves" -> SAVES;
                default -> null;
            };
        }
    }

    enum Half { FIRST_HALF, SECOND_HALF }

    record TeamStatistics(long teamId, Statistics statistics) {}

    record Statistics(Integer shotsTotal, Integer shotsOnTarget, BigDecimal possessionPercent, Integer corners,
                      Integer fouls, Integer saves) {
        boolean comparableWith(Statistics other) {
            return presentOnBoth(shotsTotal, other.shotsTotal)
                    || presentOnBoth(shotsOnTarget, other.shotsOnTarget)
                    || presentOnBoth(possessionPercent, other.possessionPercent)
                    || presentOnBoth(corners, other.corners)
                    || presentOnBoth(fouls, other.fouls)
                    || presentOnBoth(saves, other.saves);
        }

        private static boolean presentOnBoth(Number home, Number away) {
            return home != null && away != null;
        }
    }
}

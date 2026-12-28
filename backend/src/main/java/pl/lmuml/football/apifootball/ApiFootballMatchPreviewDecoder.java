package pl.lmuml.football.apifootball;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.regex.Pattern;

import pl.lmuml.football.apifootball.dto.ApiFootballFixture;
import pl.lmuml.football.apifootball.dto.ApiFootballFixture.ScorePair;
import pl.lmuml.football.apifootball.dto.ApiFootballForecast;
import pl.lmuml.football.apifootball.dto.ApiFootballInjuryReport;
import pl.lmuml.football.apifootball.dto.ApiFootballStanding;
import pl.lmuml.football.apifootball.dto.ApiFootballTeamStatistics;
import pl.lmuml.football.apifootball.dto.ApiFootballTeamStatistics.GoalCount;
import pl.lmuml.football.apifootball.dto.ApiFootballTeamStatistics.Total;
import pl.lmuml.football.matches.MatchPreview.Availability;
import pl.lmuml.football.matches.MatchPreview.PastMatch;
import pl.lmuml.football.matches.MatchPreview.TeamForm;
import pl.lmuml.football.matches.RecentTeamMatch;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.MapperFeature;
import tools.jackson.databind.json.JsonMapper;

import static pl.lmuml.football.apifootball.ApiFootballClient.*;

final class ApiFootballMatchPreviewDecoder {
    private static final Set<String> FINAL_STATUSES = Set.of(COMPLETED_FIXTURE_STATUSES.split("-"));
    private static final TypeReference<List<ApiFootballFixture>> FIXTURES = new TypeReference<>() {};
    private static final TypeReference<List<ApiFootballInjuryReport>> INJURIES = new TypeReference<>() {};
    private static final TypeReference<List<ApiFootballStanding>> STANDINGS = new TypeReference<>() {};
    private static final String INTERNATIONAL_COMPETITIONS = "World";
    private static final Pattern FORECAST_PERCENT = Pattern.compile("(100|[1-9]?[0-9])%");

    private final JsonMapper json;

    ApiFootballMatchPreviewDecoder(JsonMapper json) {
        this.json = json.rebuild().disable(MapperFeature.ALLOW_COERCION_OF_SCALARS)
                .disable(DeserializationFeature.ACCEPT_FLOAT_AS_INT).build();
    }

    Optional<ForecastPercentages> forecast(long fixture, long home, long away, ApiFootballPayload payload) {
        var response = payload.requireCompleteResponse(PREDICTIONS_ENDPOINT, Map.of("fixture", Long.toString(fixture)));
        if (!response.isArray() || response.size() > 1) throw invalid(PREDICTIONS_ENDPOINT);
        if (response.isEmpty()) return Optional.empty();

        var item = json.convertValue(response.get(0), ApiFootballForecast.class);
        if (item == null || item.teams() == null || item.teams().home() == null || item.teams().away() == null
                || !Long.valueOf(home).equals(item.teams().home().id())
                || !Long.valueOf(away).equals(item.teams().away().id())) {
            throw invalid(PREDICTIONS_ENDPOINT);
        }
        if (item.predictions() == null || item.predictions().percent() == null) return Optional.empty();

        var percent = item.predictions().percent();
        int homePercent = forecastPercent(percent.home());
        int drawPercent = forecastPercent(percent.draw());
        int awayPercent = forecastPercent(percent.away());
        int sum = homePercent + drawPercent + awayPercent;
        if (sum == 0) return Optional.empty();
        // The provider exposes percentages rounded to whole numbers.
        if (sum < 99 || sum > 101) throw invalid(PREDICTIONS_ENDPOINT);
        return Optional.of(new ForecastPercentages(homePercent, drawPercent, awayPercent));
    }

    private static int forecastPercent(String value) {
        if (value == null) throw invalid(PREDICTIONS_ENDPOINT);
        var match = FORECAST_PERCENT.matcher(value);
        if (!match.matches()) throw invalid(PREDICTIONS_ENDPOINT);
        return Integer.parseInt(match.group(1));
    }

    record ForecastPercentages(int home, int draw, int away) {}

    List<PastMatch> headToHead(long firstTeam, long secondTeam, Instant capturedAt, ApiFootballPayload payload) {
        var response = payload.requireCompleteResponse(HEAD_TO_HEAD_ENDPOINT,
                Map.of("h2h", teamPair(firstTeam, secondTeam), "last", Integer.toString(HEAD_TO_HEAD_LIMIT),
                        "status", COMPLETED_FIXTURE_STATUSES));
        if (!response.isArray() || response.size() > HEAD_TO_HEAD_LIMIT) throw invalid(HEAD_TO_HEAD_ENDPOINT);

        var seen = new HashSet<Long>();
        var expectedTeams = Set.of(firstTeam, secondTeam);
        var matches = new ArrayList<PastMatch>();
        for (var item : json.convertValue(response, FIXTURES)) {
            if (item == null || item.fixture() == null || item.teams() == null
                    || item.teams().home() == null || item.teams().away() == null
                    || item.fixture().id() == null || item.fixture().id() <= 0
                    || !seen.add(item.fixture().id())) {
                throw invalid(HEAD_TO_HEAD_ENDPOINT);
            }
            var home = item.teams().home();
            var away = item.teams().away();
            if (home.id() == null || away.id() == null || home.id().equals(away.id())
                    || !expectedTeams.contains(home.id()) || !expectedTeams.contains(away.id())) {
                throw invalid(HEAD_TO_HEAD_ENDPOINT);
            }
            var fixture = item.fixture();
            String status = fixture.status() == null ? null : fixture.status().shortCode();
            if (status == null || !FINAL_STATUSES.contains(status) || fixture.date() == null) continue;

            var kickoff = fixture.date().toInstant();
            if (!kickoff.isBefore(capturedAt)) continue;
            if (fixture.timestamp() != null && !kickoff.equals(Instant.ofEpochSecond(fixture.timestamp()))) {
                throw invalid(HEAD_TO_HEAD_ENDPOINT);
            }
            var score = item.score() == null ? null : item.score().fulltime();
            if (score == null && "FT".equals(status)) score = item.goals();
            if (score == null || score.home() == null || score.away() == null) continue;
            String competition = item.league() == null ? null : validText(item.league().name(), 200);
            String homeName = validText(home.name(), 200);
            String awayName = validText(away.name(), 200);
            if (competition == null || homeName == null || awayName == null || score.home() < 0 || score.away() < 0) {
                throw invalid(HEAD_TO_HEAD_ENDPOINT);
            }
            matches.add(new PastMatch(kickoff, competition, homeName, awayName, score.home(), score.away()));
        }
        return matches.stream().sorted(Comparator.comparing(PastMatch::kickoffAt).reversed()).toList();
    }

    List<RecentTeamMatch> recentMatches(long team, Instant capturedAt, ApiFootballPayload payload) {
        var response = payload.requireCompleteResponse(FIXTURES_ENDPOINT, Map.of(
                "team", Long.toString(team), "last", Integer.toString(RECENT_TEAM_MATCH_LIMIT),
                "status", COMPLETED_FIXTURE_STATUSES));
        if (!response.isArray() || response.size() > RECENT_TEAM_MATCH_LIMIT) throw invalid(FIXTURES_ENDPOINT);

        var seen = new HashSet<Long>();
        var matches = new ArrayList<RecentTeamMatch>();
        for (var item : json.convertValue(response, FIXTURES)) {
            var match = recentMatch(team, capturedAt, item);
            if (!seen.add(match.fixtureId())) throw invalid(FIXTURES_ENDPOINT);
            matches.add(match);
        }
        return matches.stream().sorted(Comparator.comparing(RecentTeamMatch::kickoffAt)
                .thenComparingLong(RecentTeamMatch::fixtureId)).toList();
    }

    private static RecentTeamMatch recentMatch(long team, Instant capturedAt, ApiFootballFixture item) {
        if (item == null || item.fixture() == null || item.fixture().id() == null || item.fixture().id() <= 0
                || item.teams() == null || item.teams().home() == null || item.teams().away() == null) {
            throw invalid(FIXTURES_ENDPOINT);
        }
        var home = item.teams().home();
        var away = item.teams().away();
        if (home.id() == null || home.id() <= 0 || away.id() == null || away.id() <= 0
                || home.id().equals(away.id()) || (home.id() != team && away.id() != team)) {
            throw invalid(FIXTURES_ENDPOINT);
        }
        var fixture = item.fixture();
        String status = fixture.status() == null ? null : fixture.status().shortCode();
        if (status == null || !FINAL_STATUSES.contains(status) || fixture.date() == null) throw invalid(FIXTURES_ENDPOINT);
        var kickoff = fixture.date().toInstant();
        if (!kickoff.isBefore(capturedAt)
                || (fixture.timestamp() != null && fixture.timestamp() != kickoff.getEpochSecond())) {
            throw invalid(FIXTURES_ENDPOINT);
        }

        boolean atHome = home.id() == team;
        var opponent = atHome ? away : home;
        String competition = item.league() == null ? null : validText(item.league().name(), 200);
        String opponentName = validText(opponent.name(), 200);
        if (competition == null || opponentName == null) throw invalid(FIXTURES_ENDPOINT);
        var score = recentScore(item, status);
        int scored = atHome ? score.home() : score.away();
        int conceded = atHome ? score.away() : score.home();
        var penalties = "PEN".equals(status) && item.score() != null ? item.score().penalty() : null;
        if ("PEN".equals(status) && (!hasScore(penalties) || penalties.home().equals(penalties.away()))) {
            throw invalid(FIXTURES_ENDPOINT);
        }
        Integer penaltyFor = penalties == null ? null : atHome ? penalties.home() : penalties.away();
        Integer penaltyAgainst = penalties == null ? null : atHome ? penalties.away() : penalties.home();
        int outcome = penalties == null ? Integer.compare(scored, conceded) : Integer.compare(penaltyFor, penaltyAgainst);
        var result = outcome == 0 ? RecentTeamMatch.Result.DRAW
                : outcome > 0 ? RecentTeamMatch.Result.WIN : RecentTeamMatch.Result.LOSS;
        return new RecentTeamMatch(fixture.id(), opponentName, ApiFootballMedia.imageUrl(opponent.logo()), competition,
                kickoff, scored, conceded, result, penaltyFor, penaltyAgainst);
    }

    private static ScorePair recentScore(ApiFootballFixture item, String status) {
        if (hasScore(item.goals())) return item.goals();
        var periods = item.score();
        if (periods == null || !hasScore(periods.fulltime())) throw invalid(FIXTURES_ENDPOINT);
        if ("FT".equals(status)) return periods.fulltime();
        if (!hasScore(periods.extratime())) throw invalid(FIXTURES_ENDPOINT);
        return new ScorePair(Math.addExact(periods.fulltime().home(), periods.extratime().home()),
                Math.addExact(periods.fulltime().away(), periods.extratime().away()));
    }

    private static boolean hasScore(ScorePair score) {
        return score != null && score.home() != null && score.home() >= 0 && score.away() != null && score.away() >= 0;
    }

    Optional<TeamForm> teamForm(long league, int season, long team, Instant capturedAt, ApiFootballPayload payload) {
        var response = payload.requireCompleteResponse(TEAM_STATISTICS_ENDPOINT, Map.of(
                "league", Long.toString(league), "season", Integer.toString(season), "team", Long.toString(team)));
        if (response.isEmpty()) return Optional.empty();
        if (!response.isObject()) throw invalid(TEAM_STATISTICS_ENDPOINT);

        var statistics = json.convertValue(response, ApiFootballTeamStatistics.class);
        if (statistics.league() == null || statistics.team() == null
                || !Long.valueOf(league).equals(statistics.league().id())
                || !Integer.valueOf(season).equals(statistics.league().season())
                || !Long.valueOf(team).equals(statistics.team().id())) {
            throw invalid(TEAM_STATISTICS_ENDPOINT);
        }
        var counts = statistics.fixtures();
        Integer played = counts == null ? null : total(counts.played());
        Integer won = counts == null ? null : total(counts.wins());
        Integer drawn = counts == null ? null : total(counts.draws());
        Integer lost = counts == null ? null : total(counts.loses());
        Integer scored = statistics.goals() == null ? null : total(statistics.goals().scored());
        Integer conceded = statistics.goals() == null ? null : total(statistics.goals().conceded());
        Integer cleanSheets = total(statistics.cleanSheets());
        if (played != null && won != null && drawn != null && lost != null
                && (long) won + drawn + lost != played) throw invalid(TEAM_STATISTICS_ENDPOINT);
        if (played != null && cleanSheets != null && cleanSheets > played) throw invalid(TEAM_STATISTICS_ENDPOINT);

        String form = recentForm(statistics.form());
        if (form == null && played == null && won == null && drawn == null && lost == null
                && scored == null && conceded == null && cleanSheets == null) return Optional.empty();
        return Optional.of(new TeamForm(capturedAt, form, played, won, drawn, lost, scored, conceded, cleanSheets));
    }

    /** A cup with a group stage also has tables, so the domestic league is the one with the most games played. */
    Optional<LeaguePosition> leaguePosition(long team, int season, ApiFootballPayload payload) {
        var response = payload.requireCompleteResponse(STANDINGS_ENDPOINT, Map.of(
                "team", Long.toString(team), "season", Integer.toString(season)));
        if (!response.isArray()) throw invalid(STANDINGS_ENDPOINT);

        LeaguePosition domestic = null;
        for (var item : json.convertValue(response, STANDINGS)) {
            var league = item == null ? null : item.league();
            if (league == null || league.standings() == null || !Integer.valueOf(season).equals(league.season())) {
                throw invalid(STANDINGS_ENDPOINT);
            }
            if (league.country() == null || INTERNATIONAL_COMPETITIONS.equals(league.country())) continue;

            var rows = league.standings().stream().filter(Objects::nonNull).flatMap(List::stream)
                    .filter(row -> row != null && row.team() != null && Long.valueOf(team).equals(row.team().id()))
                    .toList();
            // After a league splits into groups, one club can have two different ranks.
            if (rows.size() != 1) continue;

            var row = rows.getFirst();
            String name = validText(league.name(), 200);
            int played = row.all() == null || row.all().played() == null ? 0 : row.all().played();
            // Before the first game the order of a table means nothing.
            if (name == null || row.rank() == null || row.rank() <= 0 || played <= 0) continue;
            if (domestic == null || played > domestic.played()) {
                domestic = new LeaguePosition(name, row.rank(), played);
            }
        }
        return Optional.ofNullable(domestic);
    }

    record LeaguePosition(String leagueName, int position, int played) {}

    List<Report> injuries(List<Long> fixtureIds, ApiFootballPayload payload) {
        Map<String, String> parameters;
        if (fixtureIds.size() == 1 && fixtureIds.getFirst() != null && fixtureIds.getFirst() > 0) {
            parameters = Map.of("fixture", fixtureIds.getFirst().toString());
        } else {
            parameters = Map.of("ids", ApiFootballFixturePayload.batchIds(fixtureIds));
        }
        var response = payload.requireCompleteResponse(INJURIES_ENDPOINT, parameters);
        if (!response.isArray()) throw invalid(INJURIES_ENDPOINT);

        var expected = new HashSet<>(fixtureIds);
        var seen = new HashSet<ReportIdentity>();
        var reports = new ArrayList<Report>();
        for (var row : json.convertValue(response, INJURIES)) {
            if (row == null || row.fixture() == null || row.team() == null || row.player() == null
                    || !expected.contains(row.fixture().id()) || row.team().id() == null || row.team().id() <= 0
                    || row.player().id() == null || row.player().id() <= 0) throw invalid(INJURIES_ENDPOINT);
            var key = new ReportIdentity(row.fixture().id(), row.team().id(), row.player().id());
            if (!seen.add(key)) continue;

            String name = validText(row.player().name(), 200);
            if (name == null) throw invalid(INJURIES_ENDPOINT);
            var status = switch (row.player().type()) {
                case "Missing Fixture" -> Availability.MISSING;
                case "Questionable" -> Availability.QUESTIONABLE;
                case null, default -> Availability.UNKNOWN;
            };
            reports.add(new Report(key.fixtureId(), key.teamId(), key.playerId(), name, status,
                    validText(row.player().reason(), 300)));
        }
        return List.copyOf(reports);
    }

    private static Integer total(GoalCount goal) {
        return goal == null ? null : total(goal.total());
    }

    private static Integer total(Total value) {
        if (value == null || value.total() == null) return null;
        if (value.total() < 0) throw invalid(TEAM_STATISTICS_ENDPOINT);
        return value.total();
    }

    private static String recentForm(String value) {
        if (value == null || !value.matches("[WDL]+")) return null;
        return value.substring(Math.max(0, value.length() - 5));
    }

    private static String validText(String value, int maxLength) {
        if (value == null) return null;
        String text = value.strip();
        return text.isEmpty() || text.length() > maxLength ? null : text;
    }

    private static IllegalArgumentException invalid(String endpoint) {
        return new IllegalArgumentException("Invalid or incomplete API-Football response for " + endpoint + ".");
    }

    record Report(long fixtureId, long teamId, long playerId, String name, Availability status, String reason) {}

    private record ReportIdentity(long fixtureId, long teamId, long playerId) {}
}

package pl.lmuml.football.apifootball;

import java.net.URI;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Objects;

import pl.lmuml.football.apifootball.dto.ApiFootballPlayerLeaderboardEntry;
import pl.lmuml.football.apifootball.dto.ApiFootballPlayerLeaderboardEntry.Statistics;
import pl.lmuml.football.playerleaderboards.PlayerLeaderboard.Entry;
import pl.lmuml.football.playerleaderboards.PlayerLeaderboardCategory;
import tools.jackson.core.JacksonException;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.json.JsonMapper;

record ApiFootballPlayerLeaderboardSample(ApiFootballSnapshot snapshot, List<Entry> rows) {

    private static final TypeReference<List<ApiFootballPlayerLeaderboardEntry>> RESPONSE = new TypeReference<>() {};

    ApiFootballPlayerLeaderboardSample {
        rows = List.copyOf(rows);
    }

    PlayerLeaderboardCategory category() {
        return snapshot.endpoint().leaderboardCategory();
    }

    static ApiFootballPlayerLeaderboardSample decode(ApiFootballSnapshot snapshot, JsonMapper json) {
        var category = Objects.requireNonNull(snapshot.endpoint().leaderboardCategory());
        List<ApiFootballPlayerLeaderboardEntry> source;
        try {
            source = json.rebuild().disable(DeserializationFeature.ACCEPT_FLOAT_AS_INT).build()
                    .convertValue(snapshot.payload().get("response"), RESPONSE);
        } catch (JacksonException invalid) {
            throw invalidSample();
        }
        if (source.size() > 20) throw invalidSample();

        var seen = new HashSet<Long>();
        var rows = new ArrayList<Entry>();
        for (var item : source) {
            if (item == null || item.player() == null || !validId(item.player().id())
                    || !validName(item.player().name()) || item.statistics() == null || !seen.add(item.player().id())) {
                throw invalidSample();
            }
            // A transfer can produce multiple scoped blocks in one ranked player item.
            // Keep the first block in provider order so duplicated counts are not added together.
            var stats = item.statistics().stream()
                    .filter(stat -> belongsTo(snapshot, stat))
                    .findFirst().orElseThrow(ApiFootballPlayerLeaderboardSample::invalidSample);
            if (stats.team() == null || !validId(stats.team().id()) || !validName(stats.team().name())) {
                throw invalidSample();
            }
            var games = stats.games();
            Integer appearances = games == null ? null : games.appearances();
            Integer minutes = games == null ? null : games.minutes();
            Integer value = metric(category, stats);
            if (value == null || value < 0 || !nonnegative(appearances) || !nonnegative(minutes)) {
                throw invalidSample();
            }
            var player = item.player();
            var team = stats.team();
            rows.add(new Entry(rows.size() + 1, player.id(), player.name(), imageUrl(player.photo()),
                    team.id(), team.name(), imageUrl(team.logo()), appearances, minutes, value));
        }
        return new ApiFootballPlayerLeaderboardSample(snapshot, rows);
    }

    private static boolean belongsTo(ApiFootballSnapshot snapshot, Statistics stat) {
        return stat != null && stat.league() != null
                && Long.valueOf(snapshot.leagueId()).equals(stat.league().id())
                && Integer.valueOf(snapshot.season()).equals(stat.league().season());
    }

    private static Integer metric(PlayerLeaderboardCategory category, Statistics stat) {
        return switch (category) {
            case GOALS -> stat.goals() == null ? null : stat.goals().total();
            case ASSISTS -> stat.goals() == null ? null : stat.goals().assists();
            case YELLOW_CARDS -> stat.cards() == null ? null : stat.cards().yellow();
            case RED_CARDS -> stat.cards() == null ? null : stat.cards().red();
        };
    }

    private static boolean validId(Long id) {
        return id != null && id > 0;
    }

    private static boolean validName(String name) {
        return name != null && !name.isBlank() && name.length() <= 200;
    }

    private static boolean nonnegative(Integer value) {
        return value == null || value >= 0;
    }

    private static String imageUrl(String value) {
        if (value == null || value.length() > 1024) return null;
        try {
            URI uri = URI.create(value);
            return "https".equalsIgnoreCase(uri.getScheme()) && uri.getHost() != null
                    && uri.getRawUserInfo() == null ? value : null;
        } catch (IllegalArgumentException invalid) {
            return null;
        }
    }

    private static IllegalArgumentException invalidSample() {
        return new IllegalArgumentException("Invalid API-Football player leaderboard data.");
    }
}

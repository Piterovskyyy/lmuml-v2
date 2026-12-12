package pl.lmuml.football.apifootball;

import java.util.Comparator;
import java.util.HashSet;
import java.util.List;

import pl.lmuml.football.apifootball.dto.ApiFootballTrophy;
import pl.lmuml.football.matches.FootballTrophy;

final class ApiFootballTrophyDecoder {
    private static final Comparator<FootballTrophy> TROPHY_ORDER = Comparator.comparing(FootballTrophy::season).reversed()
            .thenComparing(FootballTrophy::competition)
            .thenComparing(FootballTrophy::country, Comparator.nullsLast(Comparator.naturalOrder()));

    private ApiFootballTrophyDecoder() {}

    static List<FootballTrophy> winners(List<ApiFootballTrophy> rows) {
        if (rows == null) throw invalidResponse();

        var trophies = new HashSet<FootballTrophy>();
        for (var entry : rows) {
            if (entry == null || text(entry.place(), 60) == null) throw invalidResponse();
            if (!"Winner".equalsIgnoreCase(entry.place().strip())) continue;

            // The provider can repeat a dated victory as an undated entry.
            if (entry.season() == null || entry.season().isBlank()) continue;
            var season = text(entry.season(), 60);
            var competition = text(entry.league(), 200);
            if (season == null || competition == null) throw invalidResponse();
            trophies.add(new FootballTrophy(competition, text(entry.country(), 120), season));
        }
        return trophies.stream().sorted(TROPHY_ORDER).toList();
    }

    private static String text(String raw, int limit) {
        if (raw == null) return null;
        var value = raw.strip();
        return value.isEmpty() || value.length() > limit ? null : value;
    }

    private static IllegalArgumentException invalidResponse() {
        return new IllegalArgumentException("Invalid API-Football trophy response.");
    }
}

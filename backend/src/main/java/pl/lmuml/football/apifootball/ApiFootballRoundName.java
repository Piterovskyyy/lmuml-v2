package pl.lmuml.football.apifootball;

import java.util.List;
import java.util.Locale;

/** Betting rounds are built from exact names, so a stage keeps one spelling whatever letter case the provider sends. */
final class ApiFootballRoundName {
    private static final String LEAGUE_ROUND = "League Stage - ";
    private static final List<String> KNOCKOUT_ROUNDS = List.of("Knockout Round Play-offs", "Round of 16",
            "Quarter-finals", "Semi-finals", "Final");

    private ApiFootballRoundName() {}

    static String normalize(String raw) {
        if (raw == null || raw.isBlank()) return null;
        var name = raw.strip();
        if (name.toLowerCase(Locale.ROOT).matches("league stage - \\d+")) {
            return LEAGUE_ROUND + name.substring(LEAGUE_ROUND.length());
        }
        return KNOCKOUT_ROUNDS.stream().filter(name::equalsIgnoreCase).findFirst().orElse(name);
    }
}

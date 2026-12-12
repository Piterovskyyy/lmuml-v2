package pl.lmuml.football.apifootball;

import pl.lmuml.football.matches.SeasonTeamPlayer.Position;

final class ApiFootballPlayerPosition {
    private ApiFootballPlayerPosition() {}

    static Position fromLabel(String label) {
        return switch (label) {
            case "Goalkeeper" -> Position.GOALKEEPER;
            case "Defender" -> Position.DEFENDER;
            case "Midfielder" -> Position.MIDFIELDER;
            case "Attacker", "Forward" -> Position.FORWARD;
            case null, default -> null;
        };
    }
}

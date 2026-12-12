package pl.lmuml.football.matches;

import java.math.BigDecimal;

import com.fasterxml.jackson.annotation.JsonInclude;

@JsonInclude(JsonInclude.Include.ALWAYS)
public record SeasonTeamPlayer(long id, String name, String photoUrl, String nationality, Position position,
                               Integer appearances, Integer starts, Integer minutes, Integer goals, Integer assists,
                               Integer yellowCards, Integer redCards, BigDecimal averageRating) {
    public enum Position { GOALKEEPER, DEFENDER, MIDFIELDER, FORWARD }
}

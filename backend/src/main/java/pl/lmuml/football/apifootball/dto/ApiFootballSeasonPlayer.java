package pl.lmuml.football.apifootball.dto;

import java.util.List;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;

@JsonIgnoreProperties(ignoreUnknown = true)
public record ApiFootballSeasonPlayer(Player player, List<Statistics> statistics) {
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Player(Long id, String name, String nationality, String photo) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Team(Long id, String name, String logo) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record League(Long id, Integer season) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Games(@JsonProperty("appearences") Integer appearances, Integer lineups,
                        Integer minutes, String position, String rating) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Goals(Integer total, Integer assists) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Cards(Integer yellow, Integer red) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Statistics(Team team, League league, Games games, Goals goals, Cards cards) {}
}

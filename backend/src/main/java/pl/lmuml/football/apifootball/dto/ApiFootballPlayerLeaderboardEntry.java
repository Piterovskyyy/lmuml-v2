package pl.lmuml.football.apifootball.dto;

import java.util.List;

import com.fasterxml.jackson.annotation.JsonProperty;

public record ApiFootballPlayerLeaderboardEntry(Player player, List<Statistics> statistics) {
    public record Player(Long id, String name, String photo) {}
    public record Team(Long id, String name, String logo) {}
    public record League(Long id, Integer season) {}
    public record Games(@JsonProperty("appearences") Integer appearances, Integer minutes) {}
    public record Goals(Integer total, Integer assists) {}
    public record Cards(Integer yellow, Integer red) {}
    public record Statistics(Team team, League league, Games games, Goals goals, Cards cards) {}
}

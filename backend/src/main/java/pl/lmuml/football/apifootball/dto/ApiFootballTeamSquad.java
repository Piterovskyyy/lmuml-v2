package pl.lmuml.football.apifootball.dto;

import java.util.List;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

@JsonIgnoreProperties(ignoreUnknown = true)
public record ApiFootballTeamSquad(Team team, List<Player> players) {
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Team(Long id) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Player(Long id, String name, Integer age, Integer number, String position) {}
}

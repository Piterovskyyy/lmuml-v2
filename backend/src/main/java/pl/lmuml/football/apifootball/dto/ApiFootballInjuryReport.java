package pl.lmuml.football.apifootball.dto;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

@JsonIgnoreProperties(ignoreUnknown = true)
public record ApiFootballInjuryReport(Player player, Identity team, Identity fixture) {
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Player(Long id, String name, String type, String reason) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Identity(Long id) {}
}

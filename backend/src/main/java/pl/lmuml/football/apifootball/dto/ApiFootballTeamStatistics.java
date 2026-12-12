package pl.lmuml.football.apifootball.dto;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;

@JsonIgnoreProperties(ignoreUnknown = true)
public record ApiFootballTeamStatistics(League league, Team team, String form, Fixtures fixtures, Goals goals,
                                        @JsonProperty("clean_sheet") Total cleanSheets) {
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record League(Long id, Integer season) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Team(Long id) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Fixtures(Total played, Total wins, Total draws, Total loses) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Goals(@JsonProperty("for") GoalCount scored, @JsonProperty("against") GoalCount conceded) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record GoalCount(Total total) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Total(Integer total) {}
}

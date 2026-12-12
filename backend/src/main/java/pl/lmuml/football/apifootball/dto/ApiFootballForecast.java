package pl.lmuml.football.apifootball.dto;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

@JsonIgnoreProperties(ignoreUnknown = true)
public record ApiFootballForecast(Predictions predictions, ApiFootballFixture.Teams teams) {
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Predictions(Percent percent) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Percent(String home, String draw, String away) {}
}

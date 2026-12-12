package pl.lmuml.football.apifootball.dto;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

@JsonIgnoreProperties(ignoreUnknown = true)
public record ApiFootballPlayerProfile(Player player) {
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Player(Long id, String firstname, String lastname, Birth birth, String height, String weight) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Birth(String date, String place, String country) {}
}

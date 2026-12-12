package pl.lmuml.football.apifootball.dto;

import java.time.LocalDate;
import java.util.List;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

@JsonIgnoreProperties(ignoreUnknown = true)
public record ApiFootballCoach(Long id, String name, String nationality, String photo, Team team,
                               List<Tenure> career) {

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Team(Long id) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Tenure(Team team, LocalDate start, LocalDate end) {}
}

package pl.lmuml.football.apifootball.dto;

import java.util.List;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

@JsonIgnoreProperties(ignoreUnknown = true)
public record ApiFootballPlayerAbsence(String type, String start, String end) {
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record PlayerHistory(Long id, List<ApiFootballPlayerAbsence> sidelined) {}
}

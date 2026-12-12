package pl.lmuml.football.matches;

import com.fasterxml.jackson.annotation.JsonInclude;

@JsonInclude(JsonInclude.Include.ALWAYS)
public record FootballTrophy(String competition, String country, String season) {}

package pl.lmuml.football.apifootball.dto;

import java.util.List;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import pl.lmuml.football.apifootball.dto.ApiFootballStatistics.Statistic;
import pl.lmuml.football.apifootball.dto.ApiFootballStatistics.Team;

@JsonIgnoreProperties(ignoreUnknown = true)
public record ApiFootballHalfStatistics(Team team, @JsonProperty("statistics_1h") List<Statistic> firstHalf,
                                        @JsonProperty("statistics_2h") List<Statistic> secondHalf) {}

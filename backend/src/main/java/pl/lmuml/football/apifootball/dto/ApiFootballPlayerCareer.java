package pl.lmuml.football.apifootball.dto;

import java.time.LocalDate;
import java.util.List;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;

public final class ApiFootballPlayerCareer {
    private ApiFootballPlayerCareer() {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record TeamHistory(Club team, List<Integer> seasons) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record TransferHistory(Player player, List<Transfer> transfers) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Player(Long id) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Club(Long id, String name, String logo) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Transfer(LocalDate date, String type, TransferClubs teams) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record TransferClubs(@JsonProperty("out") Club from, @JsonProperty("in") Club to) {}
}

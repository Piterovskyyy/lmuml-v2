package pl.lmuml.football.apifootball.dto;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

@JsonIgnoreProperties(ignoreUnknown = true)
public record ApiFootballVenue(Long id, String name, String address, String city, String country,
                               Integer capacity, String surface, String image) {}

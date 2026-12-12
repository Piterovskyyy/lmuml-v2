package pl.lmuml.football.matches;

import com.fasterxml.jackson.annotation.JsonInclude;

@JsonInclude(JsonInclude.Include.ALWAYS)
record VenueDetails(String name, String city, Integer capacity, String imageUrl,
                    String address, String country, String surface) {

    boolean hasDetails() {
        return name != null || city != null || capacity != null || imageUrl != null
                || address != null || country != null || surface != null;
    }
}

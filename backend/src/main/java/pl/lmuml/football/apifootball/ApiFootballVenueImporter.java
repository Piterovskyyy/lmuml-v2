package pl.lmuml.football.apifootball;

import java.sql.Types;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Map;
import javax.sql.DataSource;

import org.springframework.jdbc.core.simple.JdbcClient;
import pl.lmuml.football.apifootball.dto.ApiFootballVenue;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.MapperFeature;
import tools.jackson.databind.json.JsonMapper;

final class ApiFootballVenueImporter {
    private final JdbcClient jdbc;
    private final JsonMapper json;

    ApiFootballVenueImporter(DataSource source, JsonMapper json) {
        jdbc = JdbcClient.create(source);
        this.json = json.rebuild().disable(MapperFeature.ALLOW_COERCION_OF_SCALARS)
                .disable(DeserializationFeature.ACCEPT_FLOAT_AS_INT).build();
    }

    int importVenue(long venueId, Instant capturedAt, ApiFootballPayload payload) {
        if (venueId <= 0) throw new IllegalArgumentException("A positive venue ID is required.");
        var response = payload.requireCompleteResponse(ApiFootballClient.VENUES_ENDPOINT,
                Map.of("id", Long.toString(venueId)));
        if (!response.isArray() || response.size() > 1) throw invalidVenue();
        if (response.isEmpty()) return 0;

        var venue = json.convertValue(response.get(0), ApiFootballVenue.class);
        if (venue == null || !Long.valueOf(venueId).equals(venue.id())) throw invalidVenue();
        var name = text(venue.name(), 200);
        var address = text(venue.address(), 300);
        var city = text(venue.city(), 120);
        var country = text(venue.country(), 120);
        var capacity = venue.capacity() != null && venue.capacity() > 0 ? venue.capacity() : null;
        var surface = text(venue.surface(), 120);
        var image = ApiFootballMedia.imageUrl(venue.image());
        if (name == null && address == null && city == null && country == null
                && capacity == null && surface == null && image == null) return 0;

        return jdbc.sql("""
                INSERT INTO lmuml.football_venues AS stored
                    (api_football_id, name, address, city, country, capacity, surface, image_url, captured_at)
                SELECT :venue, :name, :address, :city, :country, :capacity, :surface, :image, :at
                WHERE EXISTS (SELECT 1 FROM lmuml.matches WHERE venue_api_football_id = :venue)
                   OR EXISTS (SELECT 1 FROM lmuml.season_team_profiles WHERE stadium_api_football_id = :venue)
                ON CONFLICT (api_football_id) DO UPDATE
                SET name = coalesce(EXCLUDED.name, stored.name),
                    address = coalesce(EXCLUDED.address, stored.address),
                    city = coalesce(EXCLUDED.city, stored.city),
                    country = coalesce(EXCLUDED.country, stored.country),
                    capacity = coalesce(EXCLUDED.capacity, stored.capacity),
                    surface = coalesce(EXCLUDED.surface, stored.surface),
                    image_url = coalesce(EXCLUDED.image_url, stored.image_url),
                    captured_at = EXCLUDED.captured_at
                WHERE stored.captured_at < EXCLUDED.captured_at
                """).param("venue", venueId).param("at", capturedAt.atOffset(ZoneOffset.UTC))
                .param("name", name, Types.VARCHAR).param("address", address, Types.VARCHAR)
                .param("city", city, Types.VARCHAR).param("country", country, Types.VARCHAR)
                .param("capacity", capacity, Types.INTEGER).param("surface", surface, Types.VARCHAR)
                .param("image", image, Types.VARCHAR).update();
    }

    private static String text(String raw, int limit) {
        if (raw == null) return null;
        var value = raw.strip();
        return value.isEmpty() || value.length() > limit ? null : value;
    }

    private static IllegalArgumentException invalidVenue() {
        return new IllegalArgumentException("Invalid API-Football venue response.");
    }
}

package pl.lmuml.football.matches;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.Optional;
import java.util.UUID;
import javax.sql.DataSource;

import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

@Component
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
final class VenueDetailsQuery {
    private final JdbcClient jdbc;

    VenueDetailsQuery(DataSource source) {
        jdbc = JdbcClient.create(source);
    }

    Optional<VenueDetails> findForMatch(UUID matchId) {
        return jdbc.sql("""
                SELECT coalesce(venue.name, nullif(btrim(m.venue_name), '')) AS venue_name,
                       coalesce(venue.city, nullif(btrim(m.venue_city), '')) AS venue_city,
                       venue.capacity AS venue_capacity, venue.image_url AS venue_image_url,
                       venue.address AS venue_address, venue.country AS venue_country, venue.surface AS venue_surface
                FROM lmuml.matches m
                JOIN lmuml.seasons season ON season.id = m.season_id
                JOIN lmuml.competitions competition ON competition.id = season.competition_id
                LEFT JOIN lmuml.football_venues venue
                    ON venue.api_football_id = m.venue_api_football_id AND (%s)
                WHERE m.id = :matchId
                """.formatted(MatchPlayerCatalog.PROVIDER_CATALOG))
                .param("matchId", matchId)
                .query((row, index) -> readVenue(row))
                .optional()
                .filter(VenueDetails::hasDetails);
    }

    static VenueDetails readVenue(ResultSet row) throws SQLException {
        return new VenueDetails(row.getString("venue_name"), row.getString("venue_city"),
                row.getObject("venue_capacity", Integer.class), row.getString("venue_image_url"),
                row.getString("venue_address"), row.getString("venue_country"), row.getString("venue_surface"));
    }
}

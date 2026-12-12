package pl.lmuml.football.apifootball;

import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Collection;
import java.util.TreeMap;
import javax.sql.DataSource;

import org.springframework.jdbc.core.JdbcTemplate;

final class ApiFootballPlayerCatalogWriter {
    private static final String INSERT = """
            INSERT INTO lmuml.football_players AS stored
                (api_football_id, name, nationality, profile_captured_at, photo_url)
            VALUES (?, ?, ?, ?, ?)
            """;

    private final JdbcTemplate jdbc;

    ApiFootballPlayerCatalogWriter(DataSource source) {
        jdbc = new JdbcTemplate(source);
    }

    void rememberPlayers(Collection<Identity> players) {
        save(players, null, INSERT + "ON CONFLICT (api_football_id) DO NOTHING");
    }

    void saveProfiles(Collection<Identity> players, Instant capturedAt) {
        save(players, capturedAt, INSERT + """
                ON CONFLICT (api_football_id) DO UPDATE
                SET name = EXCLUDED.name,
                    nationality = COALESCE(EXCLUDED.nationality, stored.nationality),
                    profile_captured_at = EXCLUDED.profile_captured_at
                WHERE stored.profile_captured_at IS NULL OR stored.profile_captured_at < EXCLUDED.profile_captured_at
                """);
    }

    private void save(Collection<Identity> players, Instant capturedAt, String statement) {
        // A stable order prevents imports of different matches from locking shared players in opposite orders.
        var known = new TreeMap<Long, Identity>();
        for (var player : players) {
            if (player.id() != null && player.name() != null) known.putIfAbsent(player.id(), player);
        }
        if (known.isEmpty()) return;

        jdbc.batchUpdate(statement, known.values(), known.size(), (row, player) -> {
            row.setLong(1, player.id());
            row.setString(2, player.name());
            row.setString(3, player.nationality());
            row.setObject(4, capturedAt == null ? null : capturedAt.atOffset(ZoneOffset.UTC));
            row.setString(5, "https://media.api-sports.io/football/players/" + player.id() + ".png");
        });
    }

    record Identity(Long id, String name, String nationality) {
        Identity(Long id, String name) {
            this(id, name, null);
        }
    }
}

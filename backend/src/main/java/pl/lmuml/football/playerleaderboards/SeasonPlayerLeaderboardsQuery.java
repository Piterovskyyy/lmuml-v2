package pl.lmuml.football.playerleaderboards;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.List;
import java.util.Optional;
import javax.sql.DataSource;

import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import pl.lmuml.football.playerleaderboards.PlayerLeaderboard.Entry;

@Component
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
final class SeasonPlayerLeaderboardsQuery {

    private final JdbcClient jdbc;
    private final LeagueMatchLeaders league;

    SeasonPlayerLeaderboardsQuery(DataSource source) {
        this.jdbc = JdbcClient.create(source);
        this.league = new LeagueMatchLeaders(source);
    }

    record Report(List<PlayerLeaderboard> categories, List<Integer> leagueRounds) {}

    Optional<Report> findBySeasonCode(String seasonCode) {
        return provider(seasonCode).map(categories -> {
            if (!categories.isEmpty()) return new Report(categories, List.of());
            var sample = league.find(seasonCode);
            return new Report(sample.categories(), sample.rounds());
        });
    }

    private Optional<List<PlayerLeaderboard>> provider(String seasonCode) {
        return jdbc.sql("""
                SELECT l.category, l.position, l.player_id, player.name AS player_name,
                    player.photo_url AS player_photo_url, l.team_id,
                    COALESCE(team.name, l.team_name) AS team_name,
                    COALESCE(team.logo_url, l.team_logo_url) AS team_logo_url,
                    l.appearances, l.minutes, l.value, l.captured_at
                FROM lmuml.seasons s
                LEFT JOIN (
                    lmuml.season_player_leaderboards l
                    JOIN lmuml.football_players player ON player.api_football_id = l.player_id
                ) ON l.season_id = s.id
                LEFT JOIN lmuml.teams team ON team.api_football_id = l.team_id
                WHERE s.code = :seasonCode
                ORDER BY l.category, l.position
                """)
                .param("seasonCode", seasonCode)
                .query(result -> {
                    if (!result.next()) return Optional.empty();
                    var boards = new EnumMap<PlayerLeaderboardCategory, BoardRows>(PlayerLeaderboardCategory.class);
                    do {
                        String name = result.getString("category");
                        if (name == null) break;
                        var category = PlayerLeaderboardCategory.valueOf(name);
                        var capture = result.getObject("captured_at", OffsetDateTime.class).toInstant();
                        boards.computeIfAbsent(category, key -> new BoardRows(capture, new ArrayList<>()))
                                .rows().add(new Entry(result.getInt("position"), result.getLong("player_id"),
                                        result.getString("player_name"), result.getString("player_photo_url"),
                                        result.getLong("team_id"), result.getString("team_name"),
                                        result.getString("team_logo_url"), result.getObject("appearances", Integer.class),
                                        result.getObject("minutes", Integer.class), result.getInt("value")));
                    } while (result.next());
                    return Optional.of(boards.entrySet().stream().map(board -> new PlayerLeaderboard(
                            board.getKey(), board.getValue().capturedAt(), board.getValue().rows())).toList());
                });
    }

    private record BoardRows(Instant capturedAt, List<Entry> rows) {}
}

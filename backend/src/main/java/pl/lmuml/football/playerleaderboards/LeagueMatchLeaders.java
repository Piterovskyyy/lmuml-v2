package pl.lmuml.football.playerleaderboards;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import javax.sql.DataSource;

import org.springframework.jdbc.core.simple.JdbcClient;
import pl.lmuml.football.playerleaderboards.PlayerLeaderboard.Entry;

/** Fallback for missing provider leaderboards. Compare clubs only across fully covered UCL rounds. */
final class LeagueMatchLeaders {
    private final JdbcClient jdbc;

    LeagueMatchLeaders(DataSource source) {
        jdbc = JdbcClient.create(source);
    }

    record Sample(List<Integer> rounds, List<PlayerLeaderboard> categories) {}

    Sample find(String seasonCode) {
        var rows = jdbc.sql("""
                WITH fixtures AS (
                    SELECT m.id, m.home_team_id, m.away_team_id, m.kickoff_at,
                           right(m.api_round, 1)::int AS round_no,
                           greatest(es.captured_at, ps.captured_at) AS captured_at
                    FROM lmuml.seasons s JOIN lmuml.matches m ON m.season_id = s.id
                    JOIN lmuml.finished_fixture_coverage f ON f.id = m.id AND f.players AND f.events
                    JOIN lmuml.match_event_snapshots es ON es.match_id = m.id
                    JOIN lmuml.match_player_stat_snapshots ps ON ps.match_id = m.id
                    WHERE s.code = :code AND s.code = concat('api-football-2-', s.start_year)
                      AND m.api_round ~ '^League Stage - [1-8]$' AND m.provider_status = 'FT'
                      AND least(es.captured_at, ps.captured_at) >= m.kickoff_at + interval '90 minutes'
                ), complete AS (
                    SELECT round_no FROM fixtures
                    CROSS JOIN LATERAL (VALUES (home_team_id), (away_team_id)) AS clubs(team_id)
                    GROUP BY round_no HAVING count(*) = 36 AND count(DISTINCT team_id) = 36
                ), cards AS (
                    SELECT e.match_id, e.side, e.provider_player_id,
                           count(*) FILTER (WHERE e.kind IN ('YELLOW_CARD','SECOND_YELLOW_CARD')) AS yellow,
                           count(*) FILTER (WHERE e.kind IN ('RED_CARD','SECOND_YELLOW_CARD')) AS red
                    FROM lmuml.match_events e JOIN fixtures f ON f.id = e.match_id
                    WHERE e.kind IN ('YELLOW_CARD','SECOND_YELLOW_CARD','RED_CARD')
                    GROUP BY e.match_id, e.side, e.provider_player_id
                ), totals AS (
                    SELECT p.provider_player_id, count(*) AS appearances, sum(p.minutes) AS minutes,
                           sum(p.goals) AS goals, sum(p.assists) AS assists, sum(c.yellow) AS yellow, sum(c.red) AS red,
                           (array_agg(CASE WHEN p.side = 'HOME' THEN f.home_team_id ELSE f.away_team_id END
                                      ORDER BY f.kickoff_at DESC, f.id))[1] AS team_id
                    FROM fixtures f JOIN complete USING (round_no)
                    JOIN lmuml.match_player_statistics p ON p.match_id = f.id
                    LEFT JOIN cards c USING (match_id, side, provider_player_id)
                    WHERE p.minutes IS NOT NULL GROUP BY p.provider_player_id
                )
                SELECT totals.*, player.name, player.photo_url, t.name AS team_name, t.logo_url, t.api_football_id,
                       (SELECT array_agg(round_no ORDER BY round_no) FROM complete) AS rounds,
                       (SELECT max(captured_at) FROM fixtures JOIN complete USING (round_no)) AS updated
                FROM totals JOIN lmuml.football_players player ON player.api_football_id = totals.provider_player_id
                JOIN lmuml.teams t ON t.id = totals.team_id
                WHERE goals > 0 OR assists > 0 OR yellow > 0 OR red > 0
                """).param("code", seasonCode).query((r, i) -> new Player(
                        r.getLong("provider_player_id"), r.getString("name"), r.getString("photo_url"),
                        r.getLong("api_football_id"), r.getString("team_name"), r.getString("logo_url"),
                        r.getInt("appearances"), r.getInt("minutes"), r.getInt("goals"), r.getInt("assists"),
                        r.getInt("yellow"), r.getInt("red"), r.getObject("updated", OffsetDateTime.class).toInstant(),
                        List.of((Integer[]) r.getArray("rounds").getArray()))).list();
        if (rows.isEmpty()) return new Sample(List.of(), List.of());
        return new Sample(rows.getFirst().rounds(), Arrays.stream(PlayerLeaderboardCategory.values())
                .map(category -> rank(category, rows)).toList());
    }

    private static PlayerLeaderboard rank(PlayerLeaderboardCategory category, List<Player> players) {
        var sorted = players.stream().filter(p -> p.value(category) > 0)
                .sorted(Comparator.comparingInt((Player p) -> p.value(category)).reversed()
                        .thenComparing(Player::name).thenComparingLong(Player::id)).toList();
        var entries = new ArrayList<Entry>();
        int previous = 0;
        int rank = 0;
        for (var player : sorted) {
            int value = player.value(category);
            if (value != previous) rank = entries.size() + 1;
            if (rank > 20) break;
            entries.add(new Entry(rank, player.id(), player.name(), player.photo(), player.club(), player.team(),
                    player.logo(), player.appearances(), player.minutes(), value));
            previous = value;
        }
        return new PlayerLeaderboard(category, players.getFirst().updated(), List.copyOf(entries));
    }

    private record Player(long id, String name, String photo, long club, String team, String logo, int appearances,
                          int minutes, int goals, int assists, int yellow, int red, Instant updated, List<Integer> rounds) {
        int value(PlayerLeaderboardCategory category) {
            return switch (category) {
                case GOALS -> goals;
                case ASSISTS -> assists;
                case YELLOW_CARDS -> yellow;
                case RED_CARDS -> red;
            };
        }
    }
}

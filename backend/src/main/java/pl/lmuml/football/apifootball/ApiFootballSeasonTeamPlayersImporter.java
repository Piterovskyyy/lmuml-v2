package pl.lmuml.football.apifootball;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import java.util.function.IntFunction;
import javax.sql.DataSource;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import pl.lmuml.football.apifootball.ApiFootballPlayerCatalogWriter.Identity;
import pl.lmuml.football.apifootball.dto.ApiFootballSeasonPlayer;
import pl.lmuml.football.apifootball.dto.ApiFootballSeasonPlayer.Statistics;
import pl.lmuml.football.matches.SeasonTeamPlayer;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.MapperFeature;
import tools.jackson.databind.json.JsonMapper;

import static pl.lmuml.football.apifootball.ApiFootballClient.PLAYERS_ENDPOINT;
import static pl.lmuml.football.apifootball.ApiFootballClient.TEAM_PLAYER_PAGE_LIMIT;

final class ApiFootballSeasonTeamPlayersImporter {
    private static final TypeReference<List<ApiFootballSeasonPlayer>> ROWS = new TypeReference<>() {};
    private static final int PAGE_SIZE = 20;
    private final JdbcClient jdbc;
    private final JdbcTemplate batch;
    private final JsonMapper json;
    private final TransactionTemplate transactions;
    private final ApiFootballPlayerCatalogWriter catalog;

    ApiFootballSeasonTeamPlayersImporter(DataSource source, PlatformTransactionManager manager, JsonMapper json) {
        jdbc = JdbcClient.create(source);
        batch = new JdbcTemplate(source);
        transactions = new TransactionTemplate(manager);
        catalog = new ApiFootballPlayerCatalogWriter(source);
        this.json = json.rebuild().disable(MapperFeature.ALLOW_COERCION_OF_SCALARS)
                .disable(DeserializationFeature.ACCEPT_FLOAT_AS_INT).build();
    }

    int importPlayers(UUID seasonId, long leagueId, int year, long teamId, Instant capturedAt,
                      IntFunction<Optional<ApiFootballPayload>> fetchPage) {
        var players = new ArrayList<SeasonTeamPlayer>();
        var seen = new HashSet<Long>();
        int pageCount = 1;
        for (int page = 1; page <= pageCount; page++) {
            var sample = fetchPage.apply(page);
            if (sample.isEmpty()) return 0;
            var payload = sample.orElseThrow();
            var rows = payload.requirePage(PLAYERS_ENDPOINT, Map.of(
                    "league", Long.toString(leagueId), "season", Integer.toString(year),
                    "team", Long.toString(teamId), "page", Integer.toString(page)), page, TEAM_PLAYER_PAGE_LIMIT);
            int reportedPageCount = payload.envelope().paging().total();
            if (page == 1) pageCount = reportedPageCount;
            if (reportedPageCount != pageCount || !rows.isArray() || rows.size() > PAGE_SIZE
                    || (pageCount > 1 && rows.isEmpty())) {
                throw invalidPlayers();
            }
            for (var item : json.convertValue(rows, ROWS)) {
                if (item == null || item.player() == null || item.player().id() == null
                        || item.player().id() <= 0 || !seen.add(item.player().id())) {
                    throw invalidPlayers();
                }
                mapPlayer(item, leagueId, year, teamId).ifPresent(players::add);
            }
        }
        if (players.isEmpty()) return 0;

        return transactions.execute(status -> {
            var club = saveSnapshot(seasonId, leagueId, year, teamId, capturedAt);
            if (club.isEmpty()) return 0;
            catalog.saveProfiles(players.stream().map(player ->
                    new Identity(player.id(), player.name(), player.nationality())).toList(), capturedAt);
            replaceEntries(seasonId, club.orElseThrow(), players);
            return 1;
        });
    }

    private Optional<UUID> saveSnapshot(UUID seasonId, long leagueId, int year, long teamId, Instant at) {
        return jdbc.sql("""
                INSERT INTO lmuml.season_team_players AS stored (season_id, team_id, captured_at)
                SELECT season.id, team.id, :at
                FROM lmuml.seasons season
                JOIN lmuml.competitions competition ON competition.id = season.competition_id
                JOIN lmuml.teams team ON team.api_football_id = :providerTeam
                WHERE season.id = :season AND season.start_year = :year AND competition.api_football_id = :league
                    AND (EXISTS (SELECT 1 FROM lmuml.matches m
                            WHERE m.season_id = season.id AND team.id IN (m.home_team_id, m.away_team_id))
                         OR EXISTS (SELECT 1 FROM lmuml.season_standings standings
                            WHERE standings.season_id = season.id AND standings.team_id = team.id))
                ON CONFLICT (season_id, team_id) DO UPDATE
                SET captured_at = EXCLUDED.captured_at
                WHERE stored.captured_at < EXCLUDED.captured_at
                RETURNING team_id
                """).param("season", seasonId).param("league", leagueId).param("year", year)
                .param("providerTeam", teamId).param("at", at.atOffset(ZoneOffset.UTC))
                .query(UUID.class).optional();
    }

    private void replaceEntries(UUID seasonId, UUID teamId, List<SeasonTeamPlayer> players) {
        jdbc.sql("DELETE FROM lmuml.season_team_player_entries WHERE season_id = :season AND team_id = :team")
                .param("season", seasonId).param("team", teamId).update();
        batch.batchUpdate("""
                INSERT INTO lmuml.season_team_player_entries (season_id, team_id, player_provider_id, position,
                    appearances, starts, minutes, goals, assists, yellow_cards, red_cards, average_rating)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """, players, players.size(), (row, player) -> {
            row.setObject(1, seasonId);
            row.setObject(2, teamId);
            row.setLong(3, player.id());
            row.setString(4, player.position() == null ? null : player.position().name());
            row.setObject(5, player.appearances());
            row.setObject(6, player.starts());
            row.setObject(7, player.minutes());
            row.setObject(8, player.goals());
            row.setObject(9, player.assists());
            row.setObject(10, player.yellowCards());
            row.setObject(11, player.redCards());
            row.setBigDecimal(12, player.averageRating());
        });
    }

    private static Optional<SeasonTeamPlayer> mapPlayer(ApiFootballSeasonPlayer item, long league, int year, long team) {
        var player = item.player();
        String name = text(player.name(), 200);
        if (name == null || item.statistics() == null) throw invalidPlayers();
        var selected = item.statistics().stream().filter(Objects::nonNull)
                .filter(row -> matches(row, league, year, team)).toList();
        if (selected.size() != 1 || selected.getFirst().games() == null) throw invalidPlayers();

        var statistics = selected.getFirst();
        var games = statistics.games();
        var appearances = count(games.appearances());
        var starts = count(games.lineups());
        var minutes = count(games.minutes());
        if (appearances != null && starts != null && starts > appearances) throw invalidPlayers();
        if (!somePlayed(appearances, minutes)) return Optional.empty();

        var goals = statistics.goals();
        var cards = statistics.cards();
        return Optional.of(new SeasonTeamPlayer(player.id(), name, ApiFootballMedia.imageUrl(player.photo()),
                text(player.nationality(), 120), ApiFootballPlayerPosition.fromLabel(games.position()),
                appearances, starts, minutes,
                goals == null ? null : count(goals.total()), goals == null ? null : count(goals.assists()),
                cards == null ? null : count(cards.yellow()), cards == null ? null : count(cards.red()),
                rating(games.rating())));
    }

    private static boolean matches(Statistics row, long league, int year, long team) {
        return row.team() != null && Long.valueOf(team).equals(row.team().id())
                && row.league() != null && Long.valueOf(league).equals(row.league().id())
                && Integer.valueOf(year).equals(row.league().season());
    }

    private static boolean somePlayed(Integer appearances, Integer minutes) {
        return (appearances != null && appearances > 0) || (minutes != null && minutes > 0);
    }

    private static Integer count(Integer value) {
        if (value != null && value < 0) throw invalidPlayers();
        return value;
    }

    private static String text(String raw, int limit) {
        if (raw == null) return null;
        var value = raw.strip();
        return value.isEmpty() || value.length() > limit ? null : value;
    }

    private static BigDecimal rating(String raw) {
        if (raw == null || raw.isBlank()) return null;
        if (!raw.matches("[0-9]{1,2}(\\.[0-9]{1,8})?")) throw invalidPlayers();
        var rating = new BigDecimal(raw);
        if (rating.compareTo(BigDecimal.TEN) > 0) throw invalidPlayers();
        return rating;
    }

    private static IllegalArgumentException invalidPlayers() {
        return new IllegalArgumentException("Invalid API-Football season team players.");
    }
}

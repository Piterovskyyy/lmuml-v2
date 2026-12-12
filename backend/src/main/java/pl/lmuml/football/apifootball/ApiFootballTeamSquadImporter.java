package pl.lmuml.football.apifootball;

import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import javax.sql.DataSource;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import pl.lmuml.football.apifootball.ApiFootballPlayerCatalogWriter.Identity;
import pl.lmuml.football.apifootball.ApiFootballProRefreshStore.Season;
import pl.lmuml.football.apifootball.dto.ApiFootballTeamSquad;
import pl.lmuml.football.matches.SeasonTeamPlayer.Position;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.MapperFeature;
import tools.jackson.databind.json.JsonMapper;

import static pl.lmuml.football.apifootball.ApiFootballClient.TEAM_SQUAD_ENDPOINT;

final class ApiFootballTeamSquadImporter {
    private static final int MAX_AGE = 120;
    private static final int MAX_SHIRT_NUMBER = 999;

    private final JdbcClient jdbc;
    private final JdbcTemplate batch;
    private final TransactionTemplate transactions;
    private final ApiFootballPlayerCatalogWriter catalog;
    private final JsonMapper json;

    ApiFootballTeamSquadImporter(DataSource source, PlatformTransactionManager manager, JsonMapper json) {
        jdbc = JdbcClient.create(source);
        batch = new JdbcTemplate(source);
        transactions = new TransactionTemplate(manager);
        catalog = new ApiFootballPlayerCatalogWriter(source);
        this.json = json.rebuild().disable(MapperFeature.ALLOW_COERCION_OF_SCALARS)
                .disable(DeserializationFeature.ACCEPT_FLOAT_AS_INT).build();
    }

    int importSquad(Season season, long providerTeamId, Instant capturedAt, ApiFootballPayload payload) {
        var players = decode(providerTeamId, payload);
        if (players.isEmpty()) return 0;

        return transactions.execute(status -> {
            var club = saveSnapshot(season, providerTeamId, capturedAt);
            if (club.isEmpty()) return 0;
            catalog.rememberPlayers(players.stream().map(SquadPlayer::identity).toList());
            replacePlayers(club.orElseThrow(), players);
            return 1;
        });
    }

    private List<SquadPlayer> decode(long providerTeamId, ApiFootballPayload payload) {
        if (providerTeamId <= 0) throw new IllegalArgumentException("A positive team ID is required.");
        var response = payload.requireCompleteResponse(TEAM_SQUAD_ENDPOINT,
                Map.of("team", Long.toString(providerTeamId)));
        if (!response.isArray() || response.size() > 1) throw invalidSquad();
        if (response.isEmpty()) return List.of();

        var squad = json.convertValue(response.get(0), ApiFootballTeamSquad.class);
        if (squad == null || squad.team() == null || !Long.valueOf(providerTeamId).equals(squad.team().id())
                || squad.players() == null) {
            throw invalidSquad();
        }

        var players = new ArrayList<SquadPlayer>(squad.players().size());
        var playerIds = new HashSet<Long>();
        for (var player : squad.players()) {
            if (player == null || player.id() == null || player.id() <= 0 || !playerIds.add(player.id())
                    || player.name() == null || player.name().isBlank() || player.name().strip().length() > 200
                    || (player.age() != null && (player.age() < 1 || player.age() > MAX_AGE))
                    || (player.number() != null && (player.number() < 0 || player.number() > MAX_SHIRT_NUMBER))) {
                throw invalidSquad();
            }
            players.add(new SquadPlayer(new Identity(player.id(), player.name().strip()), player.number(),
                    player.age(), ApiFootballPlayerPosition.fromLabel(player.position())));
        }
        return players;
    }

    private Optional<UUID> saveSnapshot(Season season, long providerTeamId, Instant capturedAt) {
        return jdbc.sql("""
                INSERT INTO lmuml.football_team_squads AS stored (team_id, captured_at)
                SELECT team.id, :at
                FROM lmuml.seasons season
                JOIN lmuml.competitions competition ON competition.id = season.competition_id
                JOIN lmuml.teams team ON team.api_football_id = :providerTeam
                WHERE season.id = :season AND season.start_year = :year AND competition.api_football_id = :league
                    AND season.code = concat('api-football-', competition.api_football_id, '-', season.start_year)
                    AND (EXISTS (SELECT 1 FROM lmuml.matches fixture
                            WHERE fixture.season_id = season.id AND team.id IN (fixture.home_team_id, fixture.away_team_id))
                         OR EXISTS (SELECT 1 FROM lmuml.season_standings standings
                            WHERE standings.season_id = season.id AND standings.team_id = team.id))
                ON CONFLICT (team_id) DO UPDATE SET captured_at = EXCLUDED.captured_at
                WHERE stored.captured_at < EXCLUDED.captured_at
                RETURNING team_id
                """).param("season", season.id()).param("league", season.leagueId()).param("year", season.year())
                .param("providerTeam", providerTeamId).param("at", capturedAt.atOffset(ZoneOffset.UTC))
                .query(UUID.class).optional();
    }

    private void replacePlayers(UUID teamId, List<SquadPlayer> players) {
        jdbc.sql("DELETE FROM lmuml.football_team_squad_entries WHERE team_id = :team")
                .param("team", teamId).update();
        batch.batchUpdate("""
                INSERT INTO lmuml.football_team_squad_entries (team_id, player_provider_id, shirt_number, age, position)
                VALUES (?, ?, ?, ?, ?)
                """, players, players.size(), (row, player) -> {
            row.setObject(1, teamId);
            row.setLong(2, player.identity().id());
            row.setObject(3, player.shirtNumber());
            row.setObject(4, player.age());
            row.setString(5, player.position() == null ? null : player.position().name());
        });
    }

    private static IllegalArgumentException invalidSquad() {
        return new IllegalArgumentException("Invalid API-Football team squad.");
    }

    private record SquadPlayer(Identity identity, Integer shirtNumber, Integer age, Position position) {}
}

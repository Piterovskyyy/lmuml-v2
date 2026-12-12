package pl.lmuml.football.apifootball;

import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeSet;
import java.util.UUID;
import javax.sql.DataSource;

import org.springframework.jdbc.core.simple.JdbcClient;
import pl.lmuml.football.apifootball.dto.ApiFootballPlayerCareer;
import pl.lmuml.football.apifootball.dto.ApiFootballPlayerCareer.TeamHistory;
import pl.lmuml.football.apifootball.dto.ApiFootballPlayerCareer.TransferHistory;
import pl.lmuml.football.matches.PlayerCareer.Club;
import pl.lmuml.football.matches.PlayerCareer.Team;
import pl.lmuml.football.matches.PlayerCareer.Transfer;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.MapperFeature;
import tools.jackson.databind.json.JsonMapper;

final class ApiFootballPlayerCareerImporter {
    private static final TypeReference<List<TeamHistory>> TEAM_ROWS = new TypeReference<>() {};
    private static final TypeReference<List<TransferHistory>> TRANSFER_ROWS = new TypeReference<>() {};
    private static final Comparator<Team> TEAM_ORDER = Comparator
            .comparing((Team team) -> team.seasons().isEmpty() ? null : team.seasons().getFirst(),
                    Comparator.nullsLast(Comparator.<Integer>reverseOrder()))
            .thenComparing(Team::name).thenComparingLong(Team::id);
    private static final Comparator<Club> CLUB_ORDER = Comparator.nullsLast(Comparator.comparingLong(Club::id));
    private static final Comparator<Transfer> TRANSFER_ORDER = Comparator.comparing(Transfer::date).reversed()
            .thenComparing(Transfer::from, CLUB_ORDER).thenComparing(Transfer::to, CLUB_ORDER)
            .thenComparing(Transfer::type, Comparator.nullsLast(Comparator.naturalOrder()));

    private final JdbcClient jdbc;
    private final JsonMapper json;

    ApiFootballPlayerCareerImporter(DataSource source, JsonMapper json) {
        this.jdbc = JdbcClient.create(source);
        this.json = json.rebuild().disable(MapperFeature.ALLOW_COERCION_OF_SCALARS)
                .disable(DeserializationFeature.ACCEPT_FLOAT_AS_INT).build();
    }

    int importTeams(UUID seasonId, long playerId, Instant capturedAt, ApiFootballPayload payload) {
        var rows = payload.requireCompleteResponse(ApiFootballClient.PLAYER_CAREER_TEAMS_ENDPOINT,
                Map.of("player", Long.toString(playerId)));
        if (!rows.isArray()) throw invalidCareer();

        var teams = new LinkedHashMap<Long, Team>();
        for (var item : json.convertValue(rows, TEAM_ROWS)) {
            if (item == null || item.seasons() == null) throw invalidCareer();
            var club = club(item.team());
            if (club == null) throw invalidCareer();
            var seasons = new ArrayList<Integer>();
            for (var season : item.seasons()) {
                if (season == null || season < 1000 || season > 9999) throw invalidCareer();
                seasons.add(season);
            }
            var previous = teams.get(club.id());
            if (previous != null) seasons.addAll(previous.seasons());
            teams.put(club.id(), new Team(club.id(), club.name(), club.logoUrl(),
                    seasons.stream().distinct().sorted(Comparator.reverseOrder()).toList()));
        }
        return save("teams", seasonId, playerId, capturedAt, teams.values().stream().sorted(TEAM_ORDER).toList());
    }

    int importTransfers(UUID seasonId, long playerId, Instant capturedAt, ApiFootballPayload payload) {
        var rows = payload.requireCompleteResponse(ApiFootballClient.PLAYER_TRANSFERS_ENDPOINT,
                Map.of("player", Long.toString(playerId)));
        if (!rows.isArray() || rows.size() > 1) throw invalidCareer();
        if (rows.isEmpty()) return save("transfers", seasonId, playerId, capturedAt, List.of());

        var history = json.convertValue(rows, TRANSFER_ROWS).getFirst();
        if (history == null || history.player() == null || !Long.valueOf(playerId).equals(history.player().id())
                || history.transfers() == null) throw invalidCareer();

        var transfers = new TreeSet<>(TRANSFER_ORDER);
        for (var item : history.transfers()) {
            if (item == null || item.date() == null || item.date().getYear() < 1000
                    || item.date().getYear() > 9999 || item.teams() == null) throw invalidCareer();
            var from = club(item.teams().from());
            var to = club(item.teams().to());
            if (from == null && to == null) throw invalidCareer();
            transfers.add(new Transfer(item.date(), text(item.type(), 100), from, to));
        }
        return save("transfers", seasonId, playerId, capturedAt, transfers);
    }

    private int save(String section, UUID seasonId, long playerId, Instant capturedAt, Collection<?> items) {
        // The column prefix comes only from the two fixed import methods above.
        return jdbc.sql("""
                INSERT INTO lmuml.football_player_career AS stored
                    (player_provider_id, %1$s_captured_at, %1$s_items)
                SELECT :player, :at, CAST(:items AS jsonb)
                WHERE EXISTS (SELECT 1 FROM lmuml.season_team_player_entries member
                              WHERE member.season_id = :season AND member.player_provider_id = :player)
                ON CONFLICT (player_provider_id) DO UPDATE
                SET %1$s_captured_at = EXCLUDED.%1$s_captured_at, %1$s_items = EXCLUDED.%1$s_items
                WHERE (stored.%1$s_captured_at IS NULL OR stored.%1$s_captured_at < EXCLUDED.%1$s_captured_at)
                  AND (stored.%1$s_items IS NULL OR jsonb_array_length(stored.%1$s_items) = 0
                       OR jsonb_array_length(EXCLUDED.%1$s_items) > 0)
                """.formatted(section))
                .param("player", playerId).param("season", seasonId).param("at", capturedAt.atOffset(ZoneOffset.UTC))
                .param("items", json.writeValueAsString(items)).update();
    }

    private static Club club(ApiFootballPlayerCareer.Club club) {
        if (club == null || (club.id() == null && club.name() == null)) return null;
        var name = text(club.name(), 200);
        if (name == null || club.id() == null || club.id() <= 0) throw invalidCareer();
        return new Club(club.id(), name, ApiFootballMedia.imageUrl(club.logo()));
    }

    private static String text(String raw, int limit) {
        if (raw == null) return null;
        var value = raw.strip();
        return value.isEmpty() || value.length() > limit ? null : value;
    }

    private static IllegalArgumentException invalidCareer() {
        return new IllegalArgumentException("Invalid API-Football player career response.");
    }
}

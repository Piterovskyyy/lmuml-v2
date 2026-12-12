package pl.lmuml.football.matches;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import javax.sql.DataSource;

import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import pl.lmuml.football.matches.SeasonMatchesResponse.Team;
import pl.lmuml.football.matches.SeasonTeamProfile.Coach;
import pl.lmuml.football.matches.SeasonTeamProfile.Players;
import pl.lmuml.football.matches.SeasonTeamProfile.Profile;
import pl.lmuml.football.matches.SeasonTeamProfile.Squad;
import pl.lmuml.football.matches.SeasonTeamProfile.SquadPlayer;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

@Component
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
final class SeasonTeamProfileQuery {
    private static final TypeReference<List<RecentTeamMatch>> RECENT_TEAM_MATCHES = new TypeReference<>() {};
    private static final TypeReference<List<SeasonTeamPlayer>> TEAM_PLAYERS = new TypeReference<>() {};
    private static final TypeReference<List<SquadPlayer>> SQUAD_PLAYERS = new TypeReference<>() {};
    private static final TypeReference<List<Coach>> TEAM_COACHES = new TypeReference<>() {};
    private static final TypeReference<List<PlayerCareer.Team>> CAREER_TEAMS = new TypeReference<>() {};
    private static final TypeReference<List<PlayerCareer.Transfer>> CAREER_TRANSFERS = new TypeReference<>() {};
    private static final TypeReference<List<FootballTrophy>> CAREER_TROPHIES = new TypeReference<>() {};
    private static final TypeReference<List<PlayerCareer.Absence>> CAREER_ABSENCES = new TypeReference<>() {};
    private static final TypeReference<List<PlayerCareer.SeasonResult>> CAREER_SEASON_RESULTS = new TypeReference<>() {};
    private static final Comparator<SquadPlayer> SQUAD_ORDER = Comparator
            .comparing(SquadPlayer::position, Comparator.nullsLast(Comparator.naturalOrder()))
            .thenComparing(SquadPlayer::number, Comparator.nullsLast(Comparator.naturalOrder()))
            .thenComparing(SquadPlayer::name, String.CASE_INSENSITIVE_ORDER)
            .thenComparingLong(SquadPlayer::id);
    private static final String CATALOG_TEAM = """
            (
                EXISTS (SELECT 1 FROM lmuml.matches m
                    WHERE m.season_id = season.id AND t.id IN (m.home_team_id, m.away_team_id))
                OR EXISTS (SELECT 1 FROM lmuml.season_standings st
                    WHERE st.season_id = season.id AND st.team_id = t.id)
            )
            """;
    private static final String CAREER_SEASON_COMPARISON = """
            CROSS JOIN LATERAL (
                WITH historical AS (
                    SELECT history.season_year AS year, item.team, item.appearances, item.goals, item.assists, item.minutes
                    FROM lmuml.football_player_season_statistics history
                    CROSS JOIN LATERAL jsonb_to_recordset(history.items) AS item(
                        team JSONB, appearances INTEGER, goals INTEGER, assists INTEGER, minutes INTEGER)
                    WHERE history.player_provider_id = member.player_provider_id
                        AND history.competition_id = season.competition_id
                        AND history.season_year < season.start_year AND history.captured_at IS NOT NULL
                ), performance AS (
                    SELECT * FROM historical
                    UNION ALL
                    SELECT edition.start_year, jsonb_build_object('id', club.api_football_id, 'name', club.name,
                        'logoUrl', club.logo_url), entry.appearances, entry.goals, entry.assists, entry.minutes
                    FROM lmuml.season_team_player_entries entry
                    JOIN lmuml.seasons edition ON edition.id = entry.season_id
                    JOIN lmuml.teams club ON club.id = entry.team_id
                    WHERE entry.player_provider_id = member.player_provider_id
                        AND edition.competition_id = season.competition_id AND edition.start_year <= season.start_year
                        AND num_nonnulls(entry.appearances, entry.goals, entry.assists, entry.minutes) > 0
                        AND NOT EXISTS (SELECT 1 FROM historical WHERE year = edition.start_year)
                ), recent AS (
                    SELECT performance.*, dense_rank() OVER (ORDER BY year DESC) AS season_rank
                    FROM performance
                )
                SELECT CAST(COALESCE(jsonb_agg(jsonb_build_object(
                    'year', recent.year,
                    'team', jsonb_build_object('id', recent.team->'id',
                        'name', COALESCE(club.name, recent.team->>'name'),
                        'logoUrl', COALESCE(club.logo_url, recent.team->>'logoUrl')),
                    'appearances', recent.appearances, 'goals', recent.goals,
                    'assists', recent.assists, 'minutes', recent.minutes
                ) ORDER BY recent.year DESC, COALESCE(club.name, recent.team->>'name'),
                    (recent.team->>'id')::bigint), '[]'::jsonb) AS text) AS items
                FROM recent
                LEFT JOIN lmuml.teams club ON club.api_football_id = (recent.team->>'id')::bigint
                WHERE recent.season_rank <= 4
            ) season_performance
            """;

    private final JdbcClient jdbc;
    private final JsonMapper json;

    SeasonTeamProfileQuery(DataSource source, JsonMapper json) {
        jdbc = JdbcClient.create(source);
        this.json = json;
    }

    Optional<SeasonTeamProfile> find(String seasonCode, UUID teamId) {
        return jdbc.sql("""
                SELECT t.name, t.logo_url,
                       p.code AS team_code, p.country, p.founded, p.captured_at AS profile_captured_at,
                       coalesce(venue.name, p.stadium_name) AS venue_name,
                       coalesce(venue.city, p.stadium_city) AS venue_city,
                       coalesce(venue.capacity, p.stadium_capacity) AS venue_capacity,
                       coalesce(venue.image_url, p.stadium_image_url) AS venue_image_url,
                       venue.address AS venue_address, venue.country AS venue_country, venue.surface AS venue_surface,
                       CAST(recent.items AS text) AS recent_matches, recent.captured_at AS recent_captured_at,
                       roster.items AS player_items, players.captured_at AS players_captured_at,
                       coaches.items AS coach_items,
                       squad_members.items AS squad_items, squad.captured_at AS squad_captured_at
                FROM lmuml.seasons season
                JOIN lmuml.competitions competition ON competition.id = season.competition_id
                JOIN lmuml.teams t ON t.id = :teamId
                LEFT JOIN lmuml.season_team_profiles p ON p.season_id = season.id AND p.team_id = t.id
                LEFT JOIN lmuml.football_venues venue
                    ON venue.api_football_id = p.stadium_api_football_id AND (%s)
                LEFT JOIN lmuml.match_preview_team_recent_matches recent
                    ON recent.season_id = season.id AND recent.team_provider_id = t.api_football_id
                LEFT JOIN lmuml.season_team_players players ON players.season_id = season.id AND players.team_id = t.id
                LEFT JOIN lmuml.football_team_squads squad ON squad.team_id = t.id
                CROSS JOIN LATERAL (
                    SELECT CAST(COALESCE(jsonb_agg(
                        jsonb_build_object(
                            'id', member.player_provider_id,
                            'name', player.name,
                            'photoUrl', player.photo_url,
                            'nationality', player.nationality,
                            'position', member.position,
                            'appearances', member.appearances,
                            'starts', member.starts,
                            'minutes', member.minutes,
                            'goals', member.goals,
                            'assists', member.assists,
                            'yellowCards', member.yellow_cards,
                            'redCards', member.red_cards,
                            'averageRating', member.average_rating
                        ) ORDER BY member.minutes DESC NULLS LAST, player.name, member.player_provider_id
                    ), '[]'::jsonb) AS text) AS items
                    FROM lmuml.season_team_player_entries member
                    JOIN lmuml.football_players player ON player.api_football_id = member.player_provider_id
                    WHERE member.season_id = players.season_id AND member.team_id = players.team_id
                ) roster
                CROSS JOIN LATERAL (
                    SELECT CAST(COALESCE(jsonb_agg(
                        jsonb_build_object(
                            'id', member.player_provider_id, 'name', player.name, 'photoUrl', player.photo_url,
                            'position', member.position, 'number', member.shirt_number, 'age', member.age
                        )
                    ), '[]'::jsonb) AS text) AS items
                    FROM lmuml.football_team_squad_entries member
                    JOIN lmuml.football_players player ON player.api_football_id = member.player_provider_id
                    WHERE member.team_id = squad.team_id
                ) squad_members
                CROSS JOIN LATERAL (
                    SELECT CAST(COALESCE(jsonb_agg(
                        jsonb_build_object(
                            'id', coach.coach_provider_id, 'name', person.name, 'photoUrl', person.photo_url,
                            'nationality', person.nationality, 'startedOn', coach.started_on, 'endedOn', coach.ended_on,
                            'trophies', CASE WHEN trophy.coach_provider_id IS NOT NULL THEN
                                jsonb_build_object('capturedAt', trophy.captured_at, 'items', trophy.items) END
                        ) ORDER BY coach.started_on DESC NULLS LAST, coach.captured_at DESC, coach.coach_provider_id
                    ), '[]'::jsonb) AS text) AS items
                    FROM lmuml.season_team_coaches coach
                    JOIN lmuml.football_coaches person ON person.api_football_id = coach.coach_provider_id
                    LEFT JOIN lmuml.coach_trophies trophy ON trophy.coach_provider_id = coach.coach_provider_id
                    WHERE coach.season_id = season.id AND coach.team_id = t.id
                ) coaches
                WHERE season.code = :seasonCode
                  AND %s
                """.formatted(MatchPlayerCatalog.PROVIDER_CATALOG, CATALOG_TEAM))
                .param("seasonCode", seasonCode).param("teamId", teamId)
                .query((row, index) -> {
                    var team = new Team(teamId, row.getString("name"), row.getString("logo_url"));
                    var recentMatches = row.getString("recent_matches");
                    return new SeasonTeamProfile(seasonCode, team, profile(row),
                            recentMatches == null ? List.of() : json.readValue(recentMatches, RECENT_TEAM_MATCHES),
                            instant(row, "recent_captured_at"), players(row),
                            json.readValue(row.getString("coach_items"), TEAM_COACHES), squad(row));
                }).optional();
    }

    Optional<PlayerCareer> findPlayerCareer(String seasonCode, UUID teamId, long playerId) {
        return jdbc.sql("""
                SELECT career.teams_captured_at, clubs.items AS teams_items,
                       career.transfers_captured_at, transfers.items AS transfers_items,
                       profile.captured_at AS player_profile_captured_at,
                       profile.first_name, profile.last_name, profile.birth_date, profile.birth_place,
                       profile.birth_country, profile.height_cm, profile.weight_kg,
                       trophies.captured_at AS trophies_captured_at, CAST(trophies.items AS text) AS trophies_items,
                       absences.captured_at AS absences_captured_at, CAST(absences.items AS text) AS absences_items,
                       competition.name AS competition_name, season_performance.items AS season_performance_items
                FROM lmuml.seasons season
                JOIN lmuml.competitions competition ON competition.id = season.competition_id
                JOIN lmuml.teams t ON t.id = :teamId
                JOIN lmuml.season_team_player_entries member
                    ON member.season_id = season.id AND member.team_id = t.id AND member.player_provider_id = :playerId
                LEFT JOIN lmuml.football_player_career career ON career.player_provider_id = member.player_provider_id
                LEFT JOIN lmuml.football_player_profiles profile ON profile.player_provider_id = member.player_provider_id
                LEFT JOIN lmuml.football_player_trophies trophies ON trophies.player_provider_id = member.player_provider_id
                LEFT JOIN lmuml.football_player_absences absences ON absences.player_provider_id = member.player_provider_id
                CROSS JOIN LATERAL (
                    SELECT CAST(COALESCE(jsonb_agg(item.value || jsonb_build_object(
                        'name', COALESCE(club.name, item.value->>'name'),
                        'logoUrl', COALESCE(club.logo_url, item.value->>'logoUrl')
                    ) ORDER BY item.position), '[]'::jsonb) AS text) AS items
                    FROM jsonb_array_elements(career.teams_items) WITH ORDINALITY AS item(value, position)
                    LEFT JOIN lmuml.teams club ON club.api_football_id = (item.value->>'id')::bigint
                ) clubs
                CROSS JOIN LATERAL (
                    SELECT CAST(COALESCE(jsonb_agg(item.value || jsonb_build_object(
                        'from', CASE WHEN former.id IS NULL THEN item.value->'from' ELSE
                            (item.value->'from') || jsonb_build_object(
                                'name', former.name,
                                'logoUrl', COALESCE(former.logo_url, item.value->'from'->>'logoUrl')
                            ) END,
                        'to', CASE WHEN destination.id IS NULL THEN item.value->'to' ELSE
                            (item.value->'to') || jsonb_build_object(
                                'name', destination.name,
                                'logoUrl', COALESCE(destination.logo_url, item.value->'to'->>'logoUrl')
                            ) END
                    ) ORDER BY item.position), '[]'::jsonb) AS text) AS items
                    FROM jsonb_array_elements(career.transfers_items) WITH ORDINALITY AS item(value, position)
                    LEFT JOIN lmuml.teams former ON former.api_football_id = (item.value->'from'->>'id')::bigint
                    LEFT JOIN lmuml.teams destination ON destination.api_football_id = (item.value->'to'->>'id')::bigint
                ) transfers
                %s
                WHERE season.code = :seasonCode
                  AND %s
                """.formatted(CAREER_SEASON_COMPARISON, CATALOG_TEAM))
                .param("seasonCode", seasonCode).param("teamId", teamId).param("playerId", playerId)
                .query((row, index) -> new PlayerCareer(playerId,
                        careerSnapshot(row, "teams", CAREER_TEAMS),
                        careerSnapshot(row, "transfers", CAREER_TRANSFERS), playerProfile(row),
                        careerSnapshot(row, "trophies", CAREER_TROPHIES),
                        careerSnapshot(row, "absences", CAREER_ABSENCES), seasonPerformance(row)))
                .optional();
    }

    private PlayerCareer.SeasonPerformance seasonPerformance(ResultSet row) throws SQLException {
        var items = json.readValue(row.getString("season_performance_items"), CAREER_SEASON_RESULTS);
        return items.isEmpty() ? null : new PlayerCareer.SeasonPerformance(row.getString("competition_name"), items);
    }

    private static PlayerCareer.Profile playerProfile(ResultSet row) throws SQLException {
        var capturedAt = instant(row, "player_profile_captured_at");
        if (capturedAt == null) return null;
        return new PlayerCareer.Profile(row.getString("first_name"), row.getString("last_name"),
                row.getObject("birth_date", LocalDate.class), row.getString("birth_place"),
                row.getString("birth_country"), row.getObject("height_cm", Integer.class),
                row.getObject("weight_kg", Integer.class), capturedAt);
    }

    private <T> PlayerCareer.Snapshot<T> careerSnapshot(ResultSet row, String name,
                                                       TypeReference<List<T>> itemsType) throws SQLException {
        var capturedAt = instant(row, name + "_captured_at");
        if (capturedAt == null) return null;
        return new PlayerCareer.Snapshot<>(capturedAt, json.readValue(row.getString(name + "_items"), itemsType));
    }

    private Players players(ResultSet row) throws SQLException {
        var capturedAt = instant(row, "players_captured_at");
        if (capturedAt == null) return null;
        return new Players(capturedAt, json.readValue(row.getString("player_items"), TEAM_PLAYERS));
    }

    private Squad squad(ResultSet row) throws SQLException {
        var capturedAt = instant(row, "squad_captured_at");
        if (capturedAt == null) return null;
        var players = json.readValue(row.getString("squad_items"), SQUAD_PLAYERS);
        return new Squad(capturedAt, players.stream().sorted(SQUAD_ORDER).toList());
    }

    private static Profile profile(ResultSet row) throws SQLException {
        var capturedAt = instant(row, "profile_captured_at");
        if (capturedAt == null) return null;
        var venue = VenueDetailsQuery.readVenue(row);
        return new Profile(row.getString("team_code"), row.getString("country"),
                row.getObject("founded", Integer.class), venue.hasDetails() ? venue : null, capturedAt);
    }

    private static Instant instant(ResultSet row, String column) throws SQLException {
        var time = row.getObject(column, OffsetDateTime.class);
        return time == null ? null : time.toInstant();
    }
}

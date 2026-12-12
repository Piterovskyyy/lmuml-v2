package pl.lmuml.football.matches;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import javax.sql.DataSource;

import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import pl.lmuml.football.matches.MatchPreview.Absence;
import pl.lmuml.football.matches.MatchPreview.Absences;
import pl.lmuml.football.matches.MatchPreview.HeadToHead;
import pl.lmuml.football.matches.MatchPreview.PastMatch;
import pl.lmuml.football.matches.MatchPreview.TeamForm;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

@Component
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
final class MatchPreviewQuery {
    private static final TypeReference<List<PastMatch>> PAST_MATCHES = new TypeReference<>() {};
    private static final TypeReference<List<Absence>> ABSENCES = new TypeReference<>() {};
    private static final int DISPLAYED_PAST_MATCHES = 5;

    private static final String TEAM_FORM_COLUMNS = """
            %1$s.captured_at AS %1$s_at, %1$s.recent_form AS %1$s_recent_form, %1$s.played AS %1$s_played,
            %1$s.won AS %1$s_won, %1$s.drawn AS %1$s_drawn, %1$s.lost AS %1$s_lost,
            %1$s.goals_for AS %1$s_goals_for, %1$s.goals_against AS %1$s_goals_against,
            %1$s.clean_sheets AS %1$s_clean_sheets""";

    // Both the full preview and round summaries must match the current participants and kickoff.
    static final String CONTEXT_JOINS = """
            LEFT JOIN lmuml.match_preview_team_form home_form
              ON home_form.season_id = m.season_id AND home_form.team_provider_id = h.api_football_id
             AND home_form.captured_at <= m.kickoff_at AND (%1$s)
            LEFT JOIN lmuml.match_preview_team_form away_form
              ON away_form.season_id = m.season_id AND away_form.team_provider_id = a.api_football_id
             AND away_form.captured_at <= m.kickoff_at AND (%1$s)
            LEFT JOIN lmuml.match_preview_absences absences
              ON absences.match_id = m.id AND absences.home_team_provider_id = h.api_football_id
             AND absences.away_team_provider_id = a.api_football_id
             AND absences.captured_at <= m.kickoff_at AND (%1$s)
            """;

    private static final String SELECT_PREVIEW = """
            SELECT m.kickoff_at, history.captured_at AS history_at, CAST(history.items AS text) AS history_items,
                   absences.captured_at AS absences_at, absence_details.items AS absences_items,
                   %s, %s
            FROM lmuml.matches m
            JOIN lmuml.seasons season ON season.id = m.season_id
            JOIN lmuml.competitions competition ON competition.id = season.competition_id
            JOIN lmuml.teams h ON h.id = m.home_team_id
            JOIN lmuml.teams a ON a.id = m.away_team_id
            LEFT JOIN lmuml.match_preview_head_to_head history
              ON history.first_team_provider_id = LEAST(h.api_football_id, a.api_football_id)
             AND history.second_team_provider_id = GREATEST(h.api_football_id, a.api_football_id)
            %s
            CROSS JOIN LATERAL (
                SELECT CAST(COALESCE(jsonb_agg(
                    (item.value - 'playerId') || jsonb_build_object('photoUrl', player.photo_url)
                    ORDER BY item.position
                ), '[]'::jsonb) AS text) AS items
                FROM jsonb_array_elements(absences.items) WITH ORDINALITY AS item(value, position)
                LEFT JOIN lmuml.football_players player
                  ON player.api_football_id = (item.value->>'playerId')::bigint AND (%s)
            ) absence_details
            WHERE m.id = :id
            """.formatted(TEAM_FORM_COLUMNS.formatted("home_form"), TEAM_FORM_COLUMNS.formatted("away_form"),
                    CONTEXT_JOINS.formatted("TRUE"), MatchPlayerCatalog.PROVIDER_CATALOG);

    private final JdbcClient jdbc;
    private final JsonMapper json;

    MatchPreviewQuery(DataSource source, JsonMapper json) {
        this.jdbc = JdbcClient.create(source);
        this.json = json;
    }

    Optional<MatchPreview> find(UUID matchId) {
        return jdbc.sql(SELECT_PREVIEW).param("id", matchId).query((row, index) ->
                new MatchPreview(matchId, headToHead(row), teamForm(row, "home_form_"),
                        teamForm(row, "away_form_"), absences(row))).optional();
    }

    private HeadToHead headToHead(ResultSet row) throws SQLException {
        Instant capturedAt = time(row, "history_at");
        Instant kickoffAt = time(row, "kickoff_at");
        if (capturedAt == null || kickoffAt == null) return null;
        var items = json.readValue(row.getString("history_items"), PAST_MATCHES).stream()
                .filter(item -> item.kickoffAt().isBefore(kickoffAt)).limit(DISPLAYED_PAST_MATCHES).toList();
        return new HeadToHead(capturedAt, items);
    }

    private Absences absences(ResultSet row) throws SQLException {
        Instant capturedAt = time(row, "absences_at");
        if (capturedAt == null) return null;
        return new Absences(capturedAt, json.readValue(row.getString("absences_items"), ABSENCES));
    }

    private static TeamForm teamForm(ResultSet row, String prefix) throws SQLException {
        Instant capturedAt = time(row, prefix + "at");
        if (capturedAt == null) return null;
        return new TeamForm(capturedAt, row.getString(prefix + "recent_form"),
                row.getObject(prefix + "played", Integer.class), row.getObject(prefix + "won", Integer.class),
                row.getObject(prefix + "drawn", Integer.class), row.getObject(prefix + "lost", Integer.class),
                row.getObject(prefix + "goals_for", Integer.class), row.getObject(prefix + "goals_against", Integer.class),
                row.getObject(prefix + "clean_sheets", Integer.class));
    }

    private static Instant time(ResultSet row, String column) throws SQLException {
        var value = row.getObject(column, OffsetDateTime.class);
        return value == null ? null : value.toInstant();
    }
}

package pl.lmuml.football.apifootball;

import java.util.List;
import java.util.TreeMap;
import javax.sql.DataSource;

import org.springframework.jdbc.core.JdbcTemplate;
import pl.lmuml.football.apifootball.ApiFootballFixtureLineupsSample.TeamLineup;

final class ApiFootballLineupCoachWriter {
    private final JdbcTemplate jdbc;

    ApiFootballLineupCoachWriter(DataSource source) {
        jdbc = new JdbcTemplate(source);
    }

    void rememberCoaches(List<TeamLineup> lineups) {
        var coaches = new TreeMap<Long, Coach>();
        for (var lineup : lineups) {
            if (lineup.coachProviderId() != null) {
                var coach = new Coach(lineup.coachProviderId(), lineup.coachName(), lineup.coachPhotoUrl());
                coaches.merge(coach.id(), coach, Coach::fillMissing);
            }
        }
        if (coaches.isEmpty()) return;

        // Use the same ID order as the profile importer so batches can share coaches without lock inversions.
        jdbc.batchUpdate("""
                INSERT INTO lmuml.football_coaches AS stored (api_football_id, name, photo_url)
                VALUES (?, ?, ?)
                ON CONFLICT (api_football_id) DO UPDATE
                SET name = COALESCE(stored.name, EXCLUDED.name),
                    photo_url = COALESCE(stored.photo_url, EXCLUDED.photo_url)
                WHERE (stored.name IS NULL AND EXCLUDED.name IS NOT NULL)
                    OR (stored.photo_url IS NULL AND EXCLUDED.photo_url IS NOT NULL)
                """, coaches.values(), coaches.size(), (row, coach) -> {
            row.setLong(1, coach.id());
            row.setString(2, coach.name());
            row.setString(3, coach.photoUrl());
        });
    }

    private record Coach(long id, String name, String photoUrl) {
        Coach fillMissing(Coach other) {
            return new Coach(id, name == null ? other.name : name, photoUrl == null ? other.photoUrl : photoUrl);
        }
    }
}

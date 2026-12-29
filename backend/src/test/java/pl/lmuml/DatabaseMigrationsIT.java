package pl.lmuml;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.Map;
import java.util.UUID;

import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.exception.FlywayValidateException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.core.io.ClassPathResource;
import org.springframework.dao.DataAccessException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.junit.jupiter.api.Assertions.assertThrows;

@Testcontainers
class DatabaseMigrationsIT {

    private static final UUID FIRST_SEASON = UUID.fromString("10000000-0000-0000-0000-000000000001");
    private static final UUID SECOND_SEASON = UUID.fromString("10000000-0000-0000-0000-000000000002");
    private static final UUID FIRST_COMPETITION = UUID.fromString("40000000-0000-0000-0000-000000000001");
    private static final UUID FIRST_TEAM = UUID.fromString("20000000-0000-0000-0000-000000000001");
    private static final UUID FIRST_MATCH = UUID.fromString("30000000-0000-0000-0000-000000000001");
    private static final UUID SECOND_MATCH = UUID.fromString("30000000-0000-0000-0000-000000000002");
    private static final UUID THIRD_MATCH = UUID.fromString("30000000-0000-0000-0000-000000000003");

    // Each test starts with its own disposable database, without Flyway clean or shared state.
    @Container
    final PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("postgres:18.6-trixie@sha256:edb0c08dc33befd0262ab3b5cf1c4f3f8cfd8b09e88c05b45adee29d6761ddb6")
                    .asCompatibleSubstituteFor("postgres"))
            .withDatabaseName("lmuml_test")
            .withUsername("test_admin")
            .withPassword("test-only-admin-password")
            .withInitScript("db/test-app-role.sql");

    private JdbcTemplate migrator;
    private JdbcTemplate runtime;
    private Flyway flyway;

    @BeforeEach
    void prepareConnections() {
        migrator = connectionAs("lmuml_migrator_test", "test-only-migrator-password");
        runtime = connectionAs("lmuml_app_test", "test-only-app-password");
        flyway = configuredFlyway("classpath:db/migration");
    }

    @Test
    void assignsARevisionWithoutChangingExistingPredictions() {
        configuredFlyway("classpath:db/migration", "47").migrate();
        loadFixtures();
        new ResourceDatabasePopulator(new ClassPathResource("db/fixtures/player-predictions.sql"))
                .execute(migrator.getDataSource());
        var player = UUID.randomUUID();
        migrator.update("""
                INSERT INTO lmuml.players (id, email, display_name, password_hash)
                VALUES (?, 'revision-migration@example.test', 'Migration player', repeat('0', 96))
                """, player);
        migrator.update("""
                INSERT INTO lmuml.player_predictions
                    (player_id, match_id, home_team_id, away_team_id, home_goals, away_goals)
                SELECT ?, id, home_team_id, away_team_id, 2, 1 FROM lmuml.matches WHERE id = ?
                """, player, FIRST_MATCH);

        assertThat(configuredFlyway("classpath:db/migration", "48").migrate().migrationsExecuted).isOne();
        var row = runtime.queryForMap("""
                SELECT home_goals, away_goals, revision FROM lmuml.player_predictions
                WHERE player_id = ? AND match_id = ?
                """, player, FIRST_MATCH);
        assertThat(row.get("revision")).isInstanceOf(UUID.class);
        assertThat(((Number) row.get("home_goals")).intValue()).isEqualTo(2);
        assertThat(((Number) row.get("away_goals")).intValue()).isEqualTo(1);
        flyway.migrate();
        var baseline = runtime.queryForMap("""
                SELECT action, recorded_at, revision, home_goals, away_goals FROM lmuml.prediction_changes
                WHERE player_id = ? AND match_id = ?
                """, player, FIRST_MATCH);
        assertThat(baseline).containsAllEntriesOf(row).containsEntry("action", "INITIAL");
        assertThat(baseline.get("recorded_at")).isNull();
        assertThat(runtime.queryForObject("""
                SELECT has_table_privilege(current_user, 'lmuml.prediction_changes', 'DELETE')
                    OR has_table_privilege(current_user, 'lmuml.prediction_changes', 'UPDATE')
                """, Boolean.class)).isFalse();
    }

    @Test
    void versionsExistingPartialRefreshesWithoutChangingTheObservationTime() {
        configuredFlyway("classpath:db/migration", "48").migrate();
        loadFixtures();
        migrator.update("""
                INSERT INTO lmuml.season_fixture_refresh_times (season_id, captured_at)
                SELECT season_id, '2026-10-26T21:04:00Z' FROM lmuml.matches WHERE id = ?
                """, FIRST_MATCH);
        assertThat(configuredFlyway("classpath:db/migration", "49").migrate().migrationsExecuted).isOne();
        assertThat(runtime.queryForObject("""
                SELECT fixtures_revision FROM lmuml.fixture_snapshot_times
                WHERE league_id = 9001 AND season = 2026 AND captured_at = '2026-10-26T21:04:00Z'
                """, Long.class)).isZero();
    }

    @Test
    void createsEmptyTablesAndDoesNotRepeatMigrationOrRemoveExistingData() {
        assertThat(flyway.migrate().migrationsExecuted).isEqualTo(58);
        assertThat(migrator.queryForObject("""
                SELECT pg_get_indexdef(indexrelid) FROM pg_index
                WHERE indexrelid = 'lmuml.player_predictions_match_idx'::regclass AND indisvalid
                """, String.class)).endsWith("USING btree (match_id)");
        // Replacing the view must keep the rights from V26: the reader needs its own access to the tables.
        assertThat(migrator.queryForObject("""
                SELECT 'security_invoker=true' = ANY (reloptions)
                    AND has_table_privilege('lmuml_app_test', oid, 'SELECT')
                    AND NOT has_table_privilege('lmuml_app_test', oid, 'INSERT, UPDATE, DELETE')
                    AND NOT has_table_privilege('lmuml_importer_test', oid, 'SELECT')
                FROM pg_class WHERE oid = 'lmuml.current_player_predictions'::regclass
                """, Boolean.class)).isTrue();
        for (String table : new String[] {"competitions", "seasons", "teams", "matches",
                "api_football_snapshots", "season_standings", "betting_rounds", "player_device_sessions",
                "betting_round_groups", "betting_round_matches", "players", "player_predictions", "prediction_changes", "active_season",
                "match_statistics", "match_event_snapshots", "match_events", "match_lineups", "match_lineup_players",
                "match_player_stat_snapshots", "match_player_statistics", "season_sync_attempts",
                "match_detail_auto_attempts", "manual_season_sync_requests", "match_preview_team_recent_matches",
                "match_preview_team_league_positions",
                "season_team_profiles", "season_team_players", "season_team_player_entries",
                "season_team_player_sync_attempts",
                "football_coaches", "season_team_coaches", "coach_trophies", "football_coach_sync_attempts",
                "football_player_career", "football_player_career_sync_attempts", "football_players",
                "football_venues", "football_venue_sync_attempts", "football_player_profiles",
                "football_player_trophies", "football_player_absences", "season_fixture_round_calendars",
                "football_team_squads", "football_team_squad_entries", "football_team_squad_sync_attempts",
                "match_half_statistics", "match_half_statistics_attempts", "football_player_statistics_seasons",
                "football_player_season_statistics", "match_model_forecasts", "football_request_log", "fixture_backfill_attempts"}) {
            assertThat(migrator.queryForObject("SELECT count(*) FROM lmuml." + table, Integer.class))
                    .isZero();
        }

        loadFixtures();
        assertThat(flyway.migrate().migrationsExecuted).isZero();

        assertThat(migrator.queryForObject("SELECT count(*) FROM lmuml.competitions", Integer.class)).isEqualTo(2);
        assertThat(migrator.queryForObject("SELECT count(*) FROM lmuml.seasons", Integer.class)).isEqualTo(3);
        assertThat(migrator.queryForObject("SELECT count(*) FROM lmuml.teams", Integer.class)).isEqualTo(4);
        assertThat(migrator.queryForObject("SELECT count(*) FROM lmuml.matches", Integer.class)).isEqualTo(3);
        assertThat(migrator.queryForObject(
                "SELECT count(*) FROM lmuml.flyway_schema_history WHERE version IS NOT NULL AND success",
                Integer.class)).isEqualTo(58);
        assertThat(runtime.queryForObject(
                "SELECT has_table_privilege(current_user, 'lmuml.match_model_forecasts', 'SELECT')",
                Boolean.class)).isTrue();
        assertThat(runtime.queryForObject(
                "SELECT has_table_privilege(current_user, 'lmuml.match_model_forecasts', 'INSERT')",
                Boolean.class)).isFalse();
        assertThat(migrator.queryForObject(
                "SELECT has_table_privilege('lmuml_importer_test', 'lmuml.match_model_forecasts', 'INSERT')",
                Boolean.class)).isTrue();
        assertThat(runtime.queryForObject(
                "SELECT has_table_privilege(current_user, 'lmuml.player_predictions', 'DELETE')", Boolean.class))
                .isTrue();
        assertThat(migrator.queryForObject(
                "SELECT has_table_privilege('lmuml_importer_test', 'lmuml.player_predictions', 'DELETE')", Boolean.class))
                .isFalse();
        assertThat(runtime.queryForObject(
                "SELECT has_table_privilege(current_user, 'lmuml.match_preview_team_recent_matches', 'SELECT')",
                Boolean.class)).isTrue();
        assertThat(runtime.queryForObject(
                "SELECT has_table_privilege(current_user, 'lmuml.match_preview_team_recent_matches', 'INSERT')",
                Boolean.class)).isFalse();
        assertThat(migrator.queryForObject(
                "SELECT has_table_privilege('lmuml_importer_test', 'lmuml.match_preview_team_recent_matches', 'INSERT')",
                Boolean.class)).isTrue();
        assertThat(runtime.queryForObject(
                "SELECT has_table_privilege(current_user, 'lmuml.match_preview_team_league_positions', 'SELECT')",
                Boolean.class)).isTrue();
        assertThat(runtime.queryForObject(
                "SELECT has_table_privilege(current_user, 'lmuml.match_preview_team_league_positions', 'INSERT')",
                Boolean.class)).isFalse();
        assertThat(migrator.queryForObject(
                "SELECT has_table_privilege('lmuml_importer_test', 'lmuml.match_preview_team_league_positions', 'INSERT')",
                Boolean.class)).isTrue();
        assertThat(runtime.queryForObject(
                "SELECT has_table_privilege(current_user, 'lmuml.season_team_profiles', 'SELECT')",
                Boolean.class)).isTrue();
        assertThat(runtime.queryForObject(
                "SELECT has_table_privilege(current_user, 'lmuml.season_team_profiles', 'UPDATE')",
                Boolean.class)).isFalse();
        assertThat(migrator.queryForObject(
                "SELECT has_table_privilege('lmuml_importer_test', 'lmuml.season_team_profiles', 'UPDATE')",
                Boolean.class)).isTrue();
        assertThat(runtime.queryForObject(
                "SELECT has_table_privilege(current_user, 'lmuml.season_team_players', 'SELECT')",
                Boolean.class)).isTrue();
        assertThat(runtime.queryForObject(
                "SELECT has_table_privilege(current_user, 'lmuml.season_team_players', 'UPDATE')",
                Boolean.class)).isFalse();
        assertThat(migrator.queryForObject(
                "SELECT has_table_privilege('lmuml_importer_test', 'lmuml.season_team_players', 'UPDATE')",
                Boolean.class)).isTrue();
        assertThat(runtime.queryForObject(
                "SELECT has_table_privilege(current_user, 'lmuml.season_team_player_sync_attempts', 'SELECT')",
                Boolean.class)).isFalse();
        assertThat(runtime.queryForObject(
                "SELECT has_table_privilege(current_user, 'lmuml.season_team_coaches', 'SELECT')",
                Boolean.class)).isTrue();
        assertThat(runtime.queryForObject(
                "SELECT has_table_privilege(current_user, 'lmuml.coach_trophies', 'UPDATE')",
                Boolean.class)).isFalse();
        assertThat(runtime.queryForObject(
                "SELECT has_table_privilege(current_user, 'lmuml.football_coach_sync_attempts', 'SELECT')",
                Boolean.class)).isFalse();
        assertThat(migrator.queryForObject(
                "SELECT has_table_privilege('lmuml_importer_test', 'lmuml.coach_trophies', 'UPDATE')",
                Boolean.class)).isTrue();
        assertThat(runtime.queryForObject(
                "SELECT has_table_privilege(current_user, 'lmuml.football_player_career', 'SELECT')",
                Boolean.class)).isTrue();
        assertThat(runtime.queryForObject(
                "SELECT has_table_privilege(current_user, 'lmuml.football_player_career', 'UPDATE')",
                Boolean.class)).isFalse();
        assertThat(runtime.queryForObject(
                "SELECT has_table_privilege(current_user, 'lmuml.football_player_career_sync_attempts', 'SELECT')",
                Boolean.class)).isFalse();
        assertPermissionDenied("UPDATE lmuml.football_venues SET capacity = 1");
        assertPermissionDenied("SELECT * FROM lmuml.football_venue_sync_attempts");
        assertPermissionDenied("UPDATE lmuml.football_player_profiles SET height_cm = 1");
        assertPermissionDenied("UPDATE lmuml.football_player_trophies SET items = '[]'");
        assertThat(runtime.queryForObject("SELECT count(*) FROM lmuml.football_player_absences", Integer.class))
                .isZero();
        assertThat(migrator.queryForObject(
                "SELECT has_table_privilege('lmuml_importer_test', 'lmuml.football_player_absences', 'UPDATE')",
                Boolean.class)).isTrue();
        assertPermissionDenied("UPDATE lmuml.football_player_absences SET items = '[]'");
        assertThat(runtime.queryForObject("SELECT count(*) FROM lmuml.season_fixture_round_calendars", Integer.class))
                .isZero();
        assertThat(migrator.queryForObject(
                "SELECT has_table_privilege('lmuml_importer_test', 'lmuml.season_fixture_round_calendars', 'UPDATE')",
                Boolean.class)).isTrue();
        assertPermissionDenied("UPDATE lmuml.season_fixture_round_calendars SET rounds = '[]'");
        assertThat(runtime.queryForObject("SELECT count(*) FROM lmuml.football_team_squad_entries", Integer.class))
                .isZero();
        assertThat(migrator.queryForObject(
                "SELECT has_table_privilege('lmuml_importer_test', 'lmuml.football_team_squad_entries', 'DELETE')",
                Boolean.class)).isTrue();
        assertPermissionDenied("DELETE FROM lmuml.football_team_squad_entries");
        assertPermissionDenied("SELECT * FROM lmuml.football_team_squad_sync_attempts");
        assertThat(runtime.queryForObject("SELECT count(*) FROM lmuml.match_half_statistics", Integer.class)).isZero();
        assertThat(migrator.queryForObject(
                "SELECT has_table_privilege('lmuml_importer_test', 'lmuml.match_half_statistics', 'UPDATE')",
                Boolean.class)).isTrue();
        assertPermissionDenied("UPDATE lmuml.match_half_statistics SET corners = 0");
        assertPermissionDenied("SELECT * FROM lmuml.match_half_statistics_attempts");
        assertThat(runtime.queryForObject("SELECT count(*) FROM lmuml.football_player_season_statistics", Integer.class))
                .isZero();
        assertPermissionDenied("SELECT * FROM lmuml.football_player_statistics_seasons");
        assertPermissionDenied("UPDATE lmuml.football_player_season_statistics SET items = '[]'");
    }

    @Test
    void rejectsDuplicateGroupsAndRetainsPublishedMembershipAfterCatalogChanges() {
        var throughStandings = configuredFlyway("classpath:db/migration", "6");
        assertThat(throughStandings.migrate().migrationsExecuted).isEqualTo(6);
        loadFixtures();
        var throughActiveSeason = configuredFlyway("classpath:db/migration", "14");
        assertThat(throughActiveSeason.migrate().migrationsExecuted).isEqualTo(8);

        UUID round = UUID.randomUUID();
        UUID otherRound = UUID.randomUUID();
        String addRound = """
                INSERT INTO lmuml.betting_rounds (id, season_id, number, name)
                VALUES (?, ?, ?, ?)
                """;
        migrator.update(addRound, round, FIRST_SEASON, 1, "Kolejka 1");
        migrator.update(addRound, otherRound, FIRST_SEASON, 2, "Kolejka 2");
        assertIntegrityFailure(addRound, UUID.randomUUID(), FIRST_SEASON, 1, "Druga kolejka nr 1");
        assertThat(migrator.queryForMap("SELECT published_at FROM lmuml.betting_rounds WHERE id = ?", round))
                .containsEntry("published_at", null);

        String addGroup = """
                INSERT INTO lmuml.betting_round_groups (season_id, group_key, tournament_round, betting_round_id)
                VALUES (?, ?, ?, ?)
                """;
        String firstLeg = "round-of-16:first-leg";
        String secondLeg = "round-of-16:second-leg";
        migrator.update(addGroup, FIRST_SEASON, firstLeg, "Round of 16", round);
        migrator.update(addGroup, FIRST_SEASON, secondLeg, "Round of 16", otherRound);
        migrator.update(addGroup, FIRST_SEASON, "final", "Final", otherRound);
        assertIntegrityFailure(addGroup, FIRST_SEASON, firstLeg, "Round of 16", otherRound);
        assertIntegrityFailure(addGroup, SECOND_SEASON, firstLeg, "Round of 16", round);

        migrator.update("UPDATE lmuml.matches SET api_round = 'Round of 16' WHERE id IN (?, ?)",
                FIRST_MATCH, SECOND_MATCH);
        String addMatch = """
                INSERT INTO lmuml.betting_round_matches (match_id, season_id, group_key)
                VALUES (?, ?, ?)
                """;
        migrator.update(addMatch, FIRST_MATCH, FIRST_SEASON, firstLeg);
        migrator.update(addMatch, SECOND_MATCH, FIRST_SEASON, secondLeg);
        assertIntegrityFailure(addMatch, FIRST_MATCH, FIRST_SEASON, secondLeg);
        assertIntegrityFailure(addMatch, THIRD_MATCH, FIRST_SEASON, firstLeg);
        assertIntegrityFailure("DELETE FROM lmuml.matches WHERE id = ?", FIRST_MATCH);

        migrator.update("UPDATE lmuml.betting_rounds SET published_at = '2026-11-01T18:00:00Z' WHERE id = ?", round);
        assertThat(configuredFlyway("classpath:db/migration", "15").migrate().migrationsExecuted).isEqualTo(1);
        assertThat(runtime.queryForObject("SELECT name FROM lmuml.betting_rounds WHERE id = ?", String.class, round))
                .isEqualTo("Runda 1");
        assertThat(runtime.queryForObject("SELECT published_at FROM lmuml.betting_rounds WHERE id = ?",
                OffsetDateTime.class, round)).isEqualTo(OffsetDateTime.parse("2026-11-01T18:00:00Z"));
        migrator.update("UPDATE lmuml.matches SET kickoff_at = NULL, api_round = 'Changed label' WHERE id = ?",
                FIRST_MATCH);
        assertThat(migrator.queryForMap("""
                SELECT g.betting_round_id, r.group_key, g.tournament_round
                FROM lmuml.betting_round_matches r
                JOIN lmuml.betting_round_groups g USING (season_id, group_key)
                WHERE r.match_id = ?
                """, FIRST_MATCH))
                .containsEntry("betting_round_id", round)
                .containsEntry("group_key", firstLeg)
                .containsEntry("tournament_round", "Round of 16");
    }

    @Test
    void addsNullableLogoUrlsToPopulatedV2CatalogWithoutChangingExistingRows() {
        assertThat(configuredFlyway("classpath:db/migration", "2").migrate().migrationsExecuted).isEqualTo(2);
        loadFixtures();
        var teamsBefore = runtime.queryForList("SELECT id, name, api_football_id FROM lmuml.teams ORDER BY id");
        var competitionsBefore = runtime.queryForList("SELECT id, code, name, api_football_id FROM lmuml.competitions ORDER BY id");

        Flyway logoMigration = configuredFlyway("classpath:db/migration", "3");
        assertThat(logoMigration.migrate().migrationsExecuted).isEqualTo(1);

        assertThat(runtime.queryForList("SELECT id, name, api_football_id FROM lmuml.teams ORDER BY id"))
                .isEqualTo(teamsBefore);
        assertThat(runtime.queryForList("SELECT id, code, name, api_football_id FROM lmuml.competitions ORDER BY id"))
                .isEqualTo(competitionsBefore);
        assertThat(runtime.queryForObject("SELECT count(*) FROM lmuml.teams WHERE logo_url IS NOT NULL", Integer.class)).isZero();
        assertThat(runtime.queryForObject("SELECT count(*) FROM lmuml.competitions WHERE logo_url IS NOT NULL", Integer.class)).isZero();
        assertThat(runtime.queryForObject("SELECT count(*) FROM lmuml.matches", Integer.class)).isEqualTo(3);

        String teamLogo = "https://assets.example.test/teams/201.png";
        String competitionLogo = "https://assets.example.test/competitions/9001.png";
        migrator.update("UPDATE lmuml.teams SET logo_url = ? WHERE id = ?", teamLogo, FIRST_TEAM);
        migrator.update("UPDATE lmuml.competitions SET logo_url = ? WHERE id = ?", competitionLogo, FIRST_COMPETITION);

        assertThat(logoMigration.migrate().migrationsExecuted).isZero();
        assertThat(runtime.queryForObject("SELECT logo_url FROM lmuml.teams WHERE id = ?", String.class, FIRST_TEAM))
                .isEqualTo(teamLogo);
        assertThat(runtime.queryForObject("SELECT logo_url FROM lmuml.competitions WHERE id = ?", String.class, FIRST_COMPETITION))
                .isEqualTo(competitionLogo);
    }

    @Test
    void addsMetadataToPopulatedV3CatalogWithoutInventingMissingValues() {
        var metadataMigration = configuredFlyway("classpath:db/migration", "4");
        assertThat(configuredFlyway("classpath:db/migration", "3").migrate().migrationsExecuted).isEqualTo(3);
        loadFixtures();
        String teamLogo = "https://assets.example.test/teams/201.png";
        String competitionLogo = "https://assets.example.test/competitions/9001.png";
        migrator.update("UPDATE lmuml.teams SET logo_url = ? WHERE id = ?", teamLogo, FIRST_TEAM);
        migrator.update("UPDATE lmuml.competitions SET logo_url = ? WHERE id = ?", competitionLogo, FIRST_COMPETITION);
        var teamsBefore = runtime.queryForList("SELECT id, name, api_football_id, logo_url FROM lmuml.teams ORDER BY id");
        var competitionsBefore = runtime.queryForList("SELECT id, code, name, api_football_id, logo_url FROM lmuml.competitions ORDER BY id");

        assertThat(metadataMigration.migrate().migrationsExecuted).isEqualTo(1);

        assertThat(runtime.queryForList("SELECT id, name, api_football_id, logo_url FROM lmuml.teams ORDER BY id"))
                .isEqualTo(teamsBefore);
        assertThat(runtime.queryForList("SELECT id, code, name, api_football_id, logo_url FROM lmuml.competitions ORDER BY id"))
                .isEqualTo(competitionsBefore);
        assertThat(runtime.queryForObject("SELECT count(*) FROM lmuml.seasons", Integer.class)).isEqualTo(3);
        assertThat(runtime.queryForObject("SELECT count(*) FROM lmuml.matches", Integer.class)).isEqualTo(3);
        assertThat(runtime.queryForMap("""
                SELECT competition_type, country_name, country_code, country_flag_url
                FROM lmuml.competitions WHERE id = ?
                """, FIRST_COMPETITION)).containsEntry("competition_type", null).containsEntry("country_name", null)
                .containsEntry("country_code", null).containsEntry("country_flag_url", null);
        assertThat(runtime.queryForMap("""
                SELECT starts_on, ends_on, provider_current, coverage FROM lmuml.seasons WHERE id = ?
                """, FIRST_SEASON)).containsEntry("starts_on", null).containsEntry("ends_on", null)
                .containsEntry("provider_current", null).containsEntry("coverage", null);
        assertThat(runtime.queryForMap("""
                SELECT referee, venue_api_football_id, venue_name, venue_city,
                    elapsed_minutes, extra_minutes, home_winner, away_winner
                FROM lmuml.matches WHERE id = ?
                """, FIRST_MATCH)).containsEntry("referee", null).containsEntry("venue_api_football_id", null)
                .containsEntry("venue_name", null).containsEntry("venue_city", null)
                .containsEntry("elapsed_minutes", null).containsEntry("extra_minutes", null)
                .containsEntry("home_winner", null).containsEntry("away_winner", null);

        migrator.update("""
                UPDATE lmuml.competitions SET competition_type = 'Cup', country_name = 'World'
                WHERE id = ?
                """, FIRST_COMPETITION);
        migrator.update("""
                UPDATE lmuml.seasons SET starts_on = DATE '2026-07-01', ends_on = DATE '2027-05-31',
                    provider_current = false,
                    coverage = '{"fixtures":{"events":true},"future_coverage":{"available":true}}'::jsonb
                WHERE id = ?
                """, FIRST_SEASON);
        // A named venue can lack its provider ID, and extra-time matches can exceed 90 minutes.
        migrator.update("""
                UPDATE lmuml.matches SET referee = 'Example referee', venue_name = 'Example stadium',
                    venue_city = 'Example city', elapsed_minutes = 120, extra_minutes = 7,
                    home_winner = true, away_winner = false
                WHERE id = ?
                """, FIRST_MATCH);

        assertThat(metadataMigration.migrate().migrationsExecuted).isZero();
        assertThat(runtime.queryForMap("""
                SELECT venue_api_football_id, venue_name, elapsed_minutes, extra_minutes, home_winner, away_winner
                FROM lmuml.matches WHERE id = ?
                """, FIRST_MATCH)).containsEntry("venue_api_football_id", null).containsEntry("venue_name", "Example stadium")
                .containsEntry("elapsed_minutes", 120).containsEntry("extra_minutes", 7)
                .containsEntry("home_winner", true).containsEntry("away_winner", false);
        assertThat(runtime.queryForObject("SELECT provider_current FROM lmuml.seasons WHERE id = ?", Boolean.class, FIRST_SEASON))
                .isFalse();
        assertThat(runtime.queryForObject("SELECT coverage #>> '{future_coverage,available}' FROM lmuml.seasons WHERE id = ?",
                String.class, FIRST_SEASON)).isEqualTo("true");
        assertThat(runtime.queryForObject("SELECT competition_type FROM lmuml.competitions WHERE id = ?", String.class, FIRST_COMPETITION))
                .isEqualTo("Cup");
    }

    @Test
    void rejectsInvalidMetadataAndRawSnapshotShapesOrRanges() {
        flyway.migrate();
        loadFixtures();
        assertIntegrityFailure("""
                UPDATE lmuml.seasons SET starts_on = DATE '2026-08-01', ends_on = DATE '2026-07-01'
                WHERE id = ?
                """, FIRST_SEASON);
        for (String invalidCoverage : new String[] {"[]", "true", "42", "\"text\"", "null"}) {
            assertIntegrityFailure("UPDATE lmuml.seasons SET coverage = ?::jsonb WHERE id = ?", invalidCoverage, FIRST_SEASON);
        }
        assertIntegrityFailure("UPDATE lmuml.matches SET venue_api_football_id = 0 WHERE id = ?", FIRST_MATCH);
        assertIntegrityFailure("UPDATE lmuml.matches SET elapsed_minutes = -1 WHERE id = ?", FIRST_MATCH);
        assertIntegrityFailure("UPDATE lmuml.matches SET extra_minutes = -1 WHERE id = ?", FIRST_MATCH);

        String insertSnapshot = """
                INSERT INTO lmuml.api_football_snapshots (endpoint, league_id, season, captured_at, payload)
                VALUES (?, ?, ?, CURRENT_TIMESTAMP, ?::jsonb)
                """;
        String validFixturePayload = """
                {"get":"fixtures","parameters":{"league":"9001","season":"2026"},"errors":[],
                 "results":0,"paging":{"current":1,"total":1},"response":[]}
                """;
        assertIntegrityFailure(insertSnapshot, "unknown-endpoint", 9001L, 2026,
                validFixturePayload.replace("\"get\":\"fixtures\"", "\"get\":\"unknown-endpoint\""));
        assertIntegrityFailure(insertSnapshot, "fixtures", 0L, 2026, validFixturePayload);
        assertIntegrityFailure(insertSnapshot, "fixtures", 9001L, 999, validFixturePayload);
        assertIntegrityFailure(insertSnapshot, "fixtures", 9001L, 10000, validFixturePayload);
        for (String invalidPayload : new String[] {"[]", "true", "42", "\"text\"", "null"}) {
            assertIntegrityFailure(insertSnapshot, "fixtures", 9001L, 2026, invalidPayload);
        }
    }

    @Test
    void rejectsInvalidScheduleDataAndDeletingReferencedTeams() {
        flyway.migrate();
        loadFixtures();
        assertIntegrityFailure("UPDATE lmuml.seasons SET code = 'demo-2026' WHERE id = ?", SECOND_SEASON);
        assertIntegrityFailure("UPDATE lmuml.seasons SET code = 'Invalid Code' WHERE id = ?", FIRST_SEASON);
        assertIntegrityFailure("UPDATE lmuml.seasons SET competition_id = ? WHERE id = ?", UUID.randomUUID(), FIRST_SEASON);
        assertIntegrityFailure("UPDATE lmuml.seasons SET start_year = 999 WHERE id = ?", FIRST_SEASON);
        assertIntegrityFailure("UPDATE lmuml.competitions SET name = '   ' WHERE id = ?", FIRST_COMPETITION);
        assertIntegrityFailure("UPDATE lmuml.teams SET name = '   ' WHERE id = ?", FIRST_TEAM);
        assertIntegrityFailure("UPDATE lmuml.matches SET away_team_id = home_team_id WHERE id = ?", FIRST_MATCH);
        assertIntegrityFailure("UPDATE lmuml.matches SET season_id = ? WHERE id = ?", UUID.randomUUID(), FIRST_MATCH);
        assertIntegrityFailure("UPDATE lmuml.matches SET home_team_id = ? WHERE id = ?", UUID.randomUUID(), FIRST_MATCH);
        assertIntegrityFailure("UPDATE lmuml.matches SET provider_status = '   ' WHERE id = ?", FIRST_MATCH);
        assertIntegrityFailure("DELETE FROM lmuml.teams WHERE id = ?", FIRST_TEAM);
    }

    @Test
    void keepsProviderIdsPositiveAndUniqueWithoutMakingSeasonYearGloballyUnique() {
        flyway.migrate();
        loadFixtures();
        assertThat(migrator.queryForObject("SELECT count(*) FROM lmuml.seasons WHERE start_year = 2026", Integer.class))
                .isEqualTo(2);
        assertIntegrityFailure("UPDATE lmuml.seasons SET start_year = 2026 WHERE id = ?", SECOND_SEASON);

        assertIntegrityFailure("UPDATE lmuml.competitions SET api_football_id = 0 WHERE id = ?", FIRST_COMPETITION);
        assertIntegrityFailure("UPDATE lmuml.competitions SET api_football_id = 9002 WHERE id = ?", FIRST_COMPETITION);
        assertIntegrityFailure("UPDATE lmuml.teams SET api_football_id = -1 WHERE id = ?", FIRST_TEAM);
        assertIntegrityFailure("UPDATE lmuml.teams SET api_football_id = 202 WHERE id = ?", FIRST_TEAM);
        assertIntegrityFailure("UPDATE lmuml.matches SET api_football_id = 0 WHERE id = ?", FIRST_MATCH);
        assertIntegrityFailure("UPDATE lmuml.matches SET api_football_id = 7002 WHERE id = ?", FIRST_MATCH);
    }

    @Test
    void preservesUnknownStatusNullableTimeAndIndependentScorePairs() {
        flyway.migrate();
        loadFixtures();
        migrator.update("UPDATE lmuml.matches SET provider_status = 'NEW_PROVIDER_STATE', kickoff_at = NULL WHERE id = ?", FIRST_MATCH);
        Map<String, Object> missing = runtime.queryForMap("SELECT provider_status, kickoff_at, home_goals, fulltime_home FROM lmuml.matches WHERE id = ?", FIRST_MATCH);
        assertThat(missing).containsEntry("provider_status", "NEW_PROVIDER_STATE")
                .containsEntry("kickoff_at", null).containsEntry("home_goals", null).containsEntry("fulltime_home", null);

        migrator.update("""
                UPDATE lmuml.matches SET provider_status = 'PEN', home_goals = 1, away_goals = 1,
                    halftime_home = 0, halftime_away = 0, fulltime_home = 1, fulltime_away = 0,
                    extratime_home = 0, extratime_away = 1, penalty_home = 5, penalty_away = 4
                WHERE id = ?
                """, FIRST_MATCH);
        Map<String, Object> scores = runtime.queryForMap("""
                SELECT home_goals, away_goals, halftime_home, halftime_away, fulltime_home,
                    fulltime_away, extratime_home, extratime_away, penalty_home, penalty_away
                FROM lmuml.matches WHERE id = ?
                """, FIRST_MATCH);
        assertThat(scores).containsEntry("home_goals", 1).containsEntry("away_goals", 1)
                .containsEntry("halftime_home", 0).containsEntry("halftime_away", 0)
                .containsEntry("fulltime_home", 1).containsEntry("fulltime_away", 0)
                .containsEntry("extratime_home", 0).containsEntry("extratime_away", 1)
                .containsEntry("penalty_home", 5).containsEntry("penalty_away", 4);
        migrator.update("UPDATE lmuml.matches SET fulltime_away = NULL WHERE id = ?", FIRST_MATCH);
        assertThat(runtime.queryForObject("SELECT fulltime_away FROM lmuml.matches WHERE id = ?", Integer.class, FIRST_MATCH))
                .isNull();

        for (String column : new String[] {"home_goals", "away_goals", "halftime_home", "halftime_away",
                "fulltime_home", "fulltime_away", "extratime_home", "extratime_away", "penalty_home", "penalty_away"}) {
            assertIntegrityFailure("UPDATE lmuml.matches SET " + column + " = -1 WHERE id = ?", FIRST_MATCH);
        }
    }

    @Test
    void allowsRuntimeReadsWithoutWritesDdlOrAccessToMigrationHistory() {
        flyway.migrate();
        loadFixtures();
        for (String table : new String[] {"competitions", "seasons", "teams", "matches"}) {
            assertThat(runtime.queryForObject("SELECT count(*) FROM lmuml." + table, Integer.class))
                    .isPositive();
        }
        assertThat(runtime.queryForObject("SELECT count(*) FROM lmuml.season_standings", Integer.class))
                .isZero();
        assertThat(runtime.queryForObject("SELECT count(*) FROM lmuml.fixture_snapshot_times", Integer.class))
                .isZero();

        assertPermissionDenied("CREATE TABLE lmuml.forbidden_table (id INTEGER)");
        assertPermissionDenied("UPDATE lmuml.competitions SET name = 'Changed'");
        assertPermissionDenied("UPDATE lmuml.teams SET name = 'Changed'");
        assertPermissionDenied("INSERT INTO lmuml.teams (id, name, api_football_id) VALUES (gen_random_uuid(), 'Extra team', 99999)");
        assertPermissionDenied("DELETE FROM lmuml.matches");
        assertPermissionDenied("DELETE FROM lmuml.season_standings");
        assertThat(runtime.queryForObject("""
                SELECT has_table_privilege('lmuml.fixture_snapshot_times', 'UPDATE')
                """, Boolean.class)).isFalse();
        assertPermissionDenied("UPDATE lmuml.season_fixture_refresh_times SET captured_at = NOW()");
        assertPermissionDenied("SELECT * FROM lmuml.api_football_pro_usage");
        assertPermissionDenied("SELECT * FROM lmuml.match_preview_sync_attempts");
        assertPermissionDenied("DELETE FROM lmuml.active_season");
        assertPermissionDenied("UPDATE lmuml.active_season SET singleton = FALSE");
        assertPermissionDenied("SELECT * FROM lmuml.flyway_schema_history");
        assertPermissionDenied("SELECT * FROM lmuml.api_football_snapshots");
    }

    @Test
    void allowsRoundManagementWithoutGrantingEditsToCatalogOrRoundIdentity() {
        flyway.migrate();
        assertThat(runtime.queryForObject("SELECT count(*) FROM lmuml.betting_rounds", Integer.class))
                .isZero();
        assertThat(runtime.queryForObject("""
                SELECT has_column_privilege('lmuml.betting_rounds', 'published_at', 'UPDATE')
                """, Boolean.class)).isTrue();
        assertPermissionDenied("UPDATE lmuml.betting_rounds SET number = 2");
        assertPermissionDenied("UPDATE lmuml.betting_round_groups SET group_key = 'other'");
        assertPermissionDenied("UPDATE lmuml.betting_round_matches SET group_key = 'other'");
        assertPermissionDenied("UPDATE lmuml.matches SET api_round = 'Other'");
    }

    @Test
    void keepsMatchesScopedToTheirSeasonAndPreservesInstantsAcrossClockChange() {
        flyway.migrate();
        loadFixtures();
        String matchesInSeason = """
                SELECT id FROM lmuml.matches
                WHERE season_id = ?
                ORDER BY kickoff_at, id
                """;
        assertThat(runtime.queryForList(matchesInSeason, UUID.class, FIRST_SEASON))
                .containsExactly(FIRST_MATCH, SECOND_MATCH);
        assertThat(runtime.queryForList(matchesInSeason, UUID.class, SECOND_SEASON))
                .containsExactly(THIRD_MATCH);

        // The same local clock time with different offsets represents two different instants.
        assertThat(kickoff(FIRST_MATCH)).isEqualTo(Instant.parse("2026-10-25T00:30:00Z"));
        assertThat(kickoff(SECOND_MATCH)).isEqualTo(Instant.parse("2026-10-25T01:30:00Z"));
    }

    @Test
    void backfillsFootballPlayersWithoutTreatingDemoIdsAsRealPlayers() {
        configuredFlyway("classpath:db/migration", "35").migrate();
        loadFixtures();
        migrator.update("UPDATE lmuml.seasons SET code = 'api-football-9001-2026' WHERE id = ?", FIRST_SEASON);
        migrator.update("""
                INSERT INTO lmuml.match_lineups (match_id, side, team_id, captured_at)
                SELECT id, 'HOME', home_team_id, now() FROM lmuml.matches WHERE id IN (?, ?)
                """, FIRST_MATCH, THIRD_MATCH);
        migrator.update("""
                INSERT INTO lmuml.match_lineup_players
                    (match_id, side, starter, position_index, player_name, position, provider_player_id)
                VALUES (?, 'HOME', TRUE, 0, 'Short Name', 'FORWARD', 33),
                       (?, 'HOME', TRUE, 0, 'Demo Name', 'FORWARD', 77)
                """, FIRST_MATCH, THIRD_MATCH);
        migrator.update("""
                INSERT INTO lmuml.season_team_players (season_id, team_id, captured_at, items)
                VALUES (?, ?, now(), '[{"id":33,"name":"Full Name","nationality":"Poland","position":"FORWARD",
                    "appearances":2,"starts":1,"minutes":105,"goals":1,"assists":0,"yellowCards":2,
                    "averageRating":7.125}]'::jsonb)
                """, FIRST_SEASON, FIRST_TEAM);
        migrator.update("""
                INSERT INTO lmuml.season_player_leaderboards
                    (season_id, category, position, player_id, player_name, team_id, team_name, value, captured_at)
                VALUES (?, 'GOALS', 1, 33, 'Short Name', 201, 'Home', 4, now())
                """, FIRST_SEASON);

        assertThat(configuredFlyway("classpath:db/migration", "36").migrate().migrationsExecuted).isOne();
        assertThat(runtime.queryForList("SELECT api_football_id FROM lmuml.football_players", Long.class))
                .containsExactly(33L);
        assertThat(runtime.queryForMap("""
                SELECT name, nationality, photo_url FROM lmuml.football_players WHERE api_football_id = 33
                """))
                .containsEntry("name", "Full Name")
                .containsEntry("nationality", "Poland")
                .containsEntry("photo_url", "https://media.api-sports.io/football/players/33.png");
        assertIntegrityFailure("UPDATE lmuml.season_player_leaderboards SET player_id = 77");
        assertPermissionDenied("UPDATE lmuml.football_players SET name = 'Changed'");

        assertThat(configuredFlyway("classpath:db/migration", "37").migrate().migrationsExecuted).isOne();
        assertThat(runtime.queryForMap("""
                SELECT p.name, entry.position, entry.minutes, entry.assists, entry.yellow_cards, entry.red_cards,
                       entry.average_rating
                FROM lmuml.season_team_player_entries entry
                JOIN lmuml.football_players p ON p.api_football_id = entry.player_provider_id
                WHERE entry.season_id = ? AND entry.team_id = ?
                """, FIRST_SEASON, FIRST_TEAM))
                .containsEntry("name", "Full Name")
                .containsEntry("position", "FORWARD")
                .containsEntry("minutes", 105)
                .containsEntry("assists", 0)
                .containsEntry("yellow_cards", 2)
                .containsEntry("red_cards", null)
                .containsEntry("average_rating", new BigDecimal("7.125"));
        assertIntegrityFailure("UPDATE lmuml.season_team_player_entries SET player_provider_id = 77");
        assertPermissionDenied("DELETE FROM lmuml.season_team_player_entries");
    }

    @Test
    void backfillsSharedCoachProfilesWithoutGuessingLegacyMatchIdentities() {
        configuredFlyway("classpath:db/migration", "37").migrate();
        loadFixtures();
        migrator.update("""
                INSERT INTO lmuml.season_team_coaches
                    (season_id, team_id, coach_provider_id, captured_at, name, photo_url, nationality)
                VALUES (?, ?, 41, '2026-10-24T05:00:00Z', 'Coach A',
                        'https://media.api-sports.io/football/coachs/41.png', 'Poland'),
                       (?, ?, 41, '2027-10-24T05:00:00Z', 'Coach A. Updated', NULL, NULL)
                """, FIRST_SEASON, FIRST_TEAM, SECOND_SEASON, FIRST_TEAM);
        migrator.update("""
                INSERT INTO lmuml.coach_trophies (coach_provider_id, captured_at, items)
                VALUES (41, now(), '[{"competition":"Example Cup"}]'), (42, now(), '[]')
                """);
        migrator.update("""
                INSERT INTO lmuml.match_lineups (match_id, side, team_id, captured_at, coach_name)
                VALUES (?, 'HOME', ?, now(), 'Coach A')
                """, FIRST_MATCH, FIRST_TEAM);

        assertThat(configuredFlyway("classpath:db/migration", "38").migrate().migrationsExecuted).isOne();
        assertThat(runtime.queryForMap("""
                SELECT name, photo_url, nationality FROM lmuml.football_coaches WHERE api_football_id = 41
                """))
                .containsEntry("name", "Coach A. Updated")
                .containsEntry("photo_url", "https://media.api-sports.io/football/coachs/41.png")
                .containsEntry("nationality", "Poland");
        assertThat(runtime.queryForObject("SELECT count(*) FROM lmuml.season_team_coaches", Integer.class)).isEqualTo(2);
        assertThat(runtime.queryForObject("""
                SELECT count(*) FROM lmuml.coach_trophies t
                JOIN lmuml.football_coaches c ON c.api_football_id = t.coach_provider_id
                """, Integer.class)).isEqualTo(2);
        assertThat(runtime.queryForObject("SELECT coach_provider_id FROM lmuml.match_lineups", Long.class)).isNull();
        assertIntegrityFailure("UPDATE lmuml.coach_trophies SET coach_provider_id = 999 WHERE coach_provider_id = 42");
        assertPermissionDenied("UPDATE lmuml.football_coaches SET name = 'Changed'");
    }

    @Test
    void rejectsChangingAnAlreadyAppliedMigration(@TempDir Path changedMigrations) throws Exception {
        flyway.migrate();
        String original = new ClassPathResource("db/migration/V1__create_match_schedule.sql")
                .getContentAsString(StandardCharsets.UTF_8);
        String changed = original.replace("matchday > 0", "matchday >= 0");
        assertThat(changed).isNotEqualTo(original);
        Files.writeString(changedMigrations.resolve("V1__create_match_schedule.sql"), changed, StandardCharsets.UTF_8);
        for (String name : new String[] {"V2__align_schedule_with_api_football.sql", "V3__add_catalog_logo_urls.sql",
                "V4__add_provider_metadata_and_snapshots.sql", "V5__grant_catalog_import_access.sql",
                "V6__add_season_standings.sql", "V7__add_betting_rounds.sql",
                "V8__grant_betting_round_management.sql", "V9__create_players.sql",
                "V10__version_player_credentials.sql", "V11__add_player_password_reset.sql",
                "V12__add_player_predictions.sql", "V13__expose_fixture_snapshot_times.sql",
                "V14__add_active_season.sql", "V15__generate_betting_round_names.sql", "V16__add_match_statistics.sql",
                "V17__bind_match_statistics_to_teams.sql", "V18__add_match_events.sql", "V19__add_match_lineups.sql",
                "V20__add_match_player_statistics.sql", "V21__link_match_lineup_players_to_events.sql",
                "V22__track_season_sync_attempts.sql", "V23__track_automatic_match_detail_attempts.sql",
                "V24__grant_player_prediction_withdrawal.sql", "V25__queue_manual_season_sync.sql",
                "V26__bind_predictions_to_ordered_teams.sql", "V27__retain_official_standings_history.sql",
                "V28__add_season_player_leaderboards.sql", "V29__track_pro_fixture_refresh.sql",
                "V30__add_match_previews.sql", "V31__add_team_recent_matches.sql",
                "V32__add_season_team_profiles.sql", "V33__add_season_team_players.sql",
                "V34__add_team_coaches_and_trophies.sql", "V35__add_player_careers.sql",
                "V36__add_football_player_catalog.sql", "V37__normalize_season_team_player_entries.sql",
                "V38__add_football_coach_catalog.sql", "V39__add_football_venue_catalog.sql",
                "V40__add_football_player_profiles.sql", "V41__add_football_player_trophies.sql",
                "V42__add_football_player_absences.sql", "V43__add_season_fixture_round_calendars.sql",
                "V44__add_football_team_squads.sql", "V45__add_match_half_statistics.sql",
                "V46__add_football_player_season_statistics.sql", "V47__add_match_model_forecasts.sql",
                "V48__version_player_predictions.sql", "V49__version_season_fixtures.sql",
                "V50__monitor_football_imports.sql", "V51__allow_negative_minutes_for_cards.sql",
                "V52__add_player_device_sessions.sql", "V53__retain_prediction_deadlines.sql",
                "V54__record_prediction_changes.sql", "V55__player_account_lifecycle.sql",
                "V56__retain_last_score_correction.sql", "V57__add_team_league_positions.sql",
                "V58__speed_up_match_predictions.sql"}) {
            try (var input = new ClassPathResource("db/migration/" + name).getInputStream()) {
                Files.copy(input, changedMigrations.resolve(name));
            }
        }

        String location = "filesystem:" + changedMigrations.toAbsolutePath().toString().replace('\\', '/');
        Flyway alteredHistory = configuredFlyway(location);
        assertThatThrownBy(alteredHistory::validate)
                .isInstanceOf(FlywayValidateException.class)
                .hasMessageContaining("checksum mismatch");
        flyway.validate();
    }

    @Test
    void refusesUpgradeOfExistingV1MatchesAndPreservesLegacyFieldsAndHistory() {
        assertThat(configuredFlyway("classpath:db/migration", "1").migrate().migrationsExecuted).isEqualTo(1);
        new ResourceDatabasePopulator(new ClassPathResource("db/fixtures/match-schedule-v1.sql"))
                .execute(migrator.getDataSource());

        assertV2MappingRequired();

        assertThat(runtime.queryForMap("SELECT matchday, status FROM lmuml.matches WHERE id = ?", FIRST_MATCH))
                .containsEntry("matchday", 7).containsEntry("status", "SCHEDULED");
        assertThat(kickoff(FIRST_MATCH)).isEqualTo(Instant.parse("2026-10-25T00:30:00Z"));
        assertThat(migrator.queryForObject("SELECT count(*) FROM lmuml.teams", Integer.class)).isEqualTo(2);
        assertThat(migrator.queryForObject("SELECT count(*) FROM lmuml.seasons", Integer.class)).isEqualTo(1);
        assertV1HistoryAndSchemaPreserved();
    }

    @ParameterizedTest
    @ValueSource(strings = {"seasons", "teams"})
    void refusesUpgradeEvenWhenOnlyReferenceDataExists(String table) {
        configuredFlyway("classpath:db/migration", "1").migrate();
        if (table.equals("seasons")) {
            migrator.update("INSERT INTO lmuml.seasons (id, code, name) VALUES (?, 'legacy', 'Legacy season')", FIRST_SEASON);
        } else {
            migrator.update("INSERT INTO lmuml.teams (id, name) VALUES (?, 'Legacy team')", FIRST_TEAM);
        }

        assertV2MappingRequired();

        assertThat(migrator.queryForObject("SELECT count(*) FROM lmuml." + table, Integer.class)).isEqualTo(1);
        assertV1HistoryAndSchemaPreserved();
    }

    private void assertV2MappingRequired() {
        assertThatThrownBy(flyway::migrate)
                .hasMessageContaining("V2 requires explicit mapping of existing schedule data");
    }

    private void assertV1HistoryAndSchemaPreserved() {
        assertThat(migrator.queryForObject("SELECT to_regclass('lmuml.competitions')::text", String.class)).isNull();
        assertThat(migrator.queryForObject("""
                SELECT count(*) FROM information_schema.columns
                WHERE table_schema = 'lmuml' AND column_name IN ('api_football_id', 'competition_id', 'start_year', 'provider_status')
                """, Integer.class)).isZero();
        assertThat(migrator.queryForList("SELECT version FROM lmuml.flyway_schema_history WHERE success ORDER BY installed_rank", String.class))
                .containsExactly("1");
        assertThat(migrator.queryForObject("SELECT count(*) FROM lmuml.flyway_schema_history WHERE NOT success", Integer.class)).isZero();
    }

    private Flyway configuredFlyway(String location) {
        return configuredFlyway(location, null);
    }

    private Flyway configuredFlyway(String location, String target) {
        var configuration = Flyway.configure()
                .dataSource(migrator.getDataSource())
                .defaultSchema("lmuml")
                .schemas("lmuml")
                .createSchemas(false)
                .cleanDisabled(true)
                .baselineOnMigrate(false)
                .locations(location)
                .placeholders(Map.of("runtime", "lmuml_app_test", "importer", "lmuml_importer_test"));
        if (target != null) configuration.target(target);
        return configuration.load();
    }

    private JdbcTemplate connectionAs(String username, String password) {
        return new JdbcTemplate(new DriverManagerDataSource(postgres.getJdbcUrl(), username, password));
    }

    private void loadFixtures() {
        new ResourceDatabasePopulator(new ClassPathResource("db/fixtures/match-schedule.sql"))
                .execute(migrator.getDataSource());
    }

    private Instant kickoff(UUID matchId) {
        return runtime.queryForObject("SELECT kickoff_at FROM lmuml.matches WHERE id = ?",
                OffsetDateTime.class, matchId).toInstant();
    }

    private void assertIntegrityFailure(String sql, Object... parameters) {
        assertThatThrownBy(() -> migrator.update(sql, parameters))
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    private void assertPermissionDenied(String sql) {
        DataAccessException error = assertThrows(DataAccessException.class, () -> runtime.execute(sql));
        assertThat(error.getMostSpecificCause()).isInstanceOf(SQLException.class);
        assertThat(((SQLException) error.getMostSpecificCause()).getSQLState()).isEqualTo("42501");
    }
}

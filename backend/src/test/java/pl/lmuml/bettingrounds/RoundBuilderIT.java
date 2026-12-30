package pl.lmuml.bettingrounds;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import pl.lmuml.football.seasons.SeasonFixturesLock;
import tools.jackson.databind.json.JsonMapper;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.awaitility.Awaitility.await;
import static org.mockito.Mockito.mock;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;
import static pl.lmuml.bettingrounds.AdminRoundModels.*;

@Testcontainers
class RoundBuilderIT {

    private static final String SEASON = "demo-2026";
    private static final UUID SEASON_ID = UUID.fromString("10000000-0000-0000-0000-000000000001");

    @Container
    static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer(
            DockerImageName.parse("postgres:18.7-trixie@sha256:6ffe8a1f493d046f17c6ba72238347d9b9c63bf90d1dd385ecee394942eaf8bc")
                    .asCompatibleSubstituteFor("postgres"))
            .withDatabaseName("lmuml_test").withUsername("test_admin")
            .withPassword("test-only-admin-password").withInitScript("db/test-app-role.sql");

    private RoundBuilder builder;
    private JdbcTemplate catalog;

    @BeforeEach
    void setUp() {
        var owner = connection("lmuml_migrator_test", "test-only-migrator-password");
        Flyway.configure().dataSource(owner).defaultSchema("lmuml").schemas("lmuml").createSchemas(false)
                .locations("classpath:db/migration")
                .placeholders(Map.of("runtime", "lmuml_app_test", "importer", "lmuml_importer_test"))
                .load().migrate();
        catalog = new JdbcTemplate(owner);
        catalog.execute("TRUNCATE lmuml.competitions, lmuml.teams CASCADE");
        new ResourceDatabasePopulator(new ClassPathResource("db/fixtures/match-schedule.sql")).execute(owner);
        catalog.update("UPDATE lmuml.matches SET kickoff_at = now() + interval '1 day' WHERE api_football_id = 7001");
        catalog.update("UPDATE lmuml.competitions SET api_football_id = 2 WHERE api_football_id = 9001");
        var runtime = connection("lmuml_app_test", "test-only-app-password");
        builder = new RoundBuilder(new RoundStore(runtime, JsonMapper.builder().build()),
                new DataSourceTransactionManager(runtime));
    }

    @Test
    void oneStartedMatchBlocksPublicationWithoutChangingTheDraft() {
        var late = addLeagueMatch();
        var draft = create(builder, 1, group(builder, "round:League Stage - 1"));
        catalog.update("UPDATE lmuml.matches SET kickoff_at = now() WHERE id = ?", late);
        assertThatThrownBy(() -> builder.publish(draft.id(), null)).isInstanceOf(RoundBuilder.Rejected.class)
                .hasMessageContaining("Nie można opublikować rundy");
        assertThat(round(builder, draft.id()).publishedAt()).isNull();
        catalog.update("UPDATE lmuml.matches SET kickoff_at = now() + interval '1 day', provider_status = '1H' WHERE id = ?", late);
        assertThatThrownBy(() -> builder.publish(draft.id(), null)).isInstanceOf(RoundBuilder.Rejected.class);
        assertThat(round(builder, draft.id()).publishedAt()).isNull();
        catalog.update("UPDATE lmuml.matches SET provider_status = 'NS' WHERE id = ?", late);
        assertThat(builder.publish(draft.id(), null).matchCount()).isEqualTo(2);
    }

    @Test
    void publishesABlockWhoseCancelledMatchHasAnOldDate() {
        var cancelled = addLeagueMatch();
        catalog.update("UPDATE lmuml.matches SET kickoff_at = now() - interval '9 days', provider_status = 'CANC' WHERE id = ?", cancelled);
        var draft = create(builder, 1, group(builder, "round:League Stage - 1"));
        assertThat(draft.firstKickoffAt()).as("the deadline").isAfter(Instant.now());
        assertThat(builder.publish(draft.id(), null).matchCount()).isEqualTo(2);
    }

    @Test
    void requiresRebuildingTheDraftWhenTheCatalogAddsAMatchToItsGroup() {
        String key = "round:League Stage - 1";
        var originalGroup = group(builder, key);
        var existingMatch = originalGroup.matches().getFirst().id();
        var draft = create(builder, 1, originalGroup);
        var addedMatch = addLeagueMatch();

        assertThatThrownBy(() -> builder.publish(draft.id(), null))
                .isInstanceOfSatisfying(RoundBuilder.Rejected.class,
                        error -> assertThat(error.failure).isEqualTo(RoundBuilder.Failure.STALE_DRAFT))
                .hasMessageContaining("Skład bloku");
        assertThat(round(builder, draft.id()).publishedAt()).isNull();

        builder.delete(draft.id());
        var updatedGroup = group(builder, key);
        assertThat(updatedGroup.matches()).extracting(Match::id).containsExactlyInAnyOrder(existingMatch, addedMatch);
        var rebuilt = create(builder, 1, updatedGroup);
        assertThat(builder.publish(rebuilt.id(), null).matchCount()).isEqualTo(2);

        catalog.update("UPDATE lmuml.matches SET api_round = 'League Stage - 2' WHERE id = ?", addedMatch);
        assertThat(builder.publish(rebuilt.id(), null).matchCount()).isEqualTo(2);
    }

    @Test
    void waitsForTheConcurrentCatalogWriterBeforeCheckingDraftMembership() {
        var draft = create(builder, 1, group(builder, "round:League Stage - 1"));
        var owner = catalog.getDataSource();
        var writer = new TransactionTemplate(new DataSourceTransactionManager(owner));

        try (var publisher = Executors.newSingleThreadExecutor()) {
            var publication = writer.execute(transaction -> {
                SeasonFixturesLock.acquire(JdbcClient.create(owner), SEASON_ID);
                addLeagueMatch();
                var result = publisher.submit(() -> builder.publish(draft.id(), null));
                await().atMost(Duration.ofSeconds(5)).until(() -> Boolean.TRUE.equals(catalog.queryForObject("""
                        SELECT EXISTS (SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND NOT granted)
                        """, Boolean.class)));
                return result;
            });
            assertThatThrownBy(() -> publication.get(5, TimeUnit.SECONDS)).hasCauseInstanceOf(RoundBuilder.Rejected.class);
            assertThat(round(builder, draft.id()).publishedAt()).isNull();
        }
    }

    @Test
    void reservesIndependentLegsAndAttachesOnlyTheConfirmedFinalToThePublishedRound() {
        assertThat(builder.plan(SEASON).calendar()).isEmpty();
        catalog.update("""
                INSERT INTO lmuml.season_fixture_round_calendars (season_id, captured_at, rounds)
                VALUES (?, CURRENT_TIMESTAMP, '[
                    {"tournamentRound":"Play-offs","dates":["2026-08-20"]},
                    {"tournamentRound":"League Stage - 1","dates":["2026-09-16"]},
                    {"tournamentRound":"Round of 16","dates":["2027-03-04","2027-03-11"]},
                    {"tournamentRound":"Final","dates":["2027-05-29"]}
                ]')
                """, SEASON_ID);
        assertThat(builder.plan(SEASON).calendar()).containsExactly(
                new CalendarEntry("League Stage - 1", "Faza ligowa · kolejka 1", List.of(LocalDate.parse("2026-09-16"))),
                new CalendarEntry("Round of 16", "1/8 finału",
                        List.of(LocalDate.parse("2027-03-04"), LocalDate.parse("2027-03-11"))),
                new CalendarEntry("Final", "Finał", List.of(LocalDate.parse("2027-05-29"))));

        for (int pair = 0; pair < 7; pair++) {
            createPair(catalog, pair, "Round of 16", "2027-03-04T20:00:00Z");
        }
        assertThat(builder.plan(SEASON).groups()).noneMatch(group -> "Round of 16".equals(group.tournamentRound()));
        createPair(catalog, 7, "Round of 16", "2027-03-04T20:00:00Z");
        var semiFirst = createPair(catalog, 8, "Semi-finals", "2027-04-20T20:00:00Z");
        var semiSecond = createPair(catalog, 9, "Semi-finals", "2027-04-21T20:00:00Z");

        var qualifyingMatch = insertMatch(catalog, 7498, "Play-offs", semiFirst, semiSecond,
                OffsetDateTime.parse("2026-08-20T20:00:00Z"), "NS");
        assertThat(builder.plan(SEASON).groups()).noneMatch(group -> "Play-offs".equals(group.tournamentRound()));
        assertThatThrownBy(() -> builder.create(new DraftRequest(SEASON, 1,
                List.of(new GroupSelection("round:Play-offs", List.of(qualifyingMatch))))))
                .isInstanceOf(RoundBuilder.Rejected.class);
        assertThat(group(builder, "round:League Stage - 1").matches()).hasSize(1);

        var firstLegs = group(builder, "round-of-16:first-leg");
        var secondLegs = group(builder, "round-of-16:second-leg");
        assertThat(firstLegs.matches()).hasSize(8);
        assertThat(secondLegs.matches()).hasSize(8);
        assertThatThrownBy(() -> builder.create(new DraftRequest(SEASON, 1,
                List.of(new GroupSelection(firstLegs.key(), List.of(firstLegs.matches().getFirst().id()))))))
                .isInstanceOf(RoundBuilder.Rejected.class);
        assertThat(builder.plan(SEASON).rounds()).isEmpty();

        var firstRound = create(builder, 1, firstLegs);
        assertThat(firstRound.name()).isEqualTo("Runda 1");
        var movedMatch = firstLegs.matches().getFirst().id();
        catalog.update("UPDATE lmuml.matches SET kickoff_at = kickoff_at + interval '26 days' WHERE id = ?", movedMatch);
        assertThat(group(builder, secondLegs.key()).matches()).isEqualTo(secondLegs.matches());
        assertThatThrownBy(() -> create(builder, 2, firstLegs)).isInstanceOf(RoundBuilder.Rejected.class);
        var draftToDelete = create(builder, 2, secondLegs);
        builder.delete(draftToDelete.id());
        var replayRound = create(builder, 2, secondLegs);
        assertThat(replayRound.id()).isNotEqualTo(firstRound.id());
        assertThat(group(builder, secondLegs.key()).assignedRoundId()).isEqualTo(replayRound.id());
        var publishedFirst = builder.publish(firstRound.id(), null);
        assertThat(publishedFirst.status()).isEqualTo(Status.PUBLISHED);
        assertThat(publishedFirst.name()).isEqualTo(firstRound.name());
        assertThat(builder.publish(firstRound.id(), null)).isEqualTo(publishedFirst);
        assertThatThrownBy(() -> builder.delete(firstRound.id())).isInstanceOf(RoundBuilder.Rejected.class);

        assertThat(group(builder, "final").matches()).isEmpty();
        var finalMatch = insertMatch(catalog, 7499, "Final", semiFirst, semiSecond,
                OffsetDateTime.now().plusMonths(6).truncatedTo(ChronoUnit.SECONDS), "TBD");
        assertThat(group(builder, "final").matches()).isEmpty();

        var finale = create(builder, 3, group(builder, "semi-final:first-leg"),
                group(builder, "semi-final:second-leg"), group(builder, "final"));
        assertThat(finale.awaitingFinal()).isTrue();
        assertThat(finale.pendingFinalMatch()).isNull();
        assertThat(finale.matchCount()).isEqualTo(4);
        builder.publish(finale.id(), null);

        for (String status : List.of("CANC", "WO", "AWD", "PST")) {
            catalog.update("UPDATE lmuml.matches SET provider_status = ? WHERE id = ?", status, finalMatch);
            assertThat(round(builder, finale.id()).awaitingFinal()).isEqualTo(status.equals("PST"));
            assertThat(round(builder, finale.id()).matchCount()).isEqualTo(4);
        }
        assertThat(round(builder, finale.id()).pendingFinalMatch()).isNull();
        assertThatThrownBy(() -> builder.attachFinal(finale.id(), finalMatch)).isInstanceOf(RoundBuilder.Rejected.class);
        catalog.update("UPDATE lmuml.matches SET provider_status = 'NS' WHERE id = ?", finalMatch);
        assertThat(round(builder, finale.id()).pendingFinalMatch().id()).isEqualTo(finalMatch);
        assertThatThrownBy(() -> builder.attachFinal(finale.id(), movedMatch)).isInstanceOf(RoundBuilder.Rejected.class);
        catalog.update("UPDATE lmuml.matches SET kickoff_at = now() WHERE id = ?", finalMatch);
        assertThat(round(builder, finale.id()).awaitingFinal()).isFalse();
        assertThat(round(builder, finale.id()).pendingFinalMatch()).isNull();
        assertThatThrownBy(() -> builder.attachFinal(finale.id(), finalMatch)).hasMessageContaining("finału");
        catalog.update("UPDATE lmuml.matches SET kickoff_at = now() + interval '1 day' WHERE id = ?", finalMatch);
        var attached = builder.attachFinal(finale.id(), finalMatch);
        assertThat(attached.status()).isEqualTo(Status.PUBLISHED);
        assertThat(attached.awaitingFinal()).isFalse();
        assertThat(attached.matchCount()).isEqualTo(5);
        assertThat(builder.attachFinal(finale.id(), finalMatch)).isEqualTo(attached);
        assertThat(group(builder, "final").matches()).extracting(Match::id).containsExactly(finalMatch);
    }

    @Test
    void attachesTheNewFinalWhenTheReservedOneWasCancelled() {
        var home = createPair(catalog, 8, "Semi-finals", "2027-04-20T20:00:00Z");
        var away = createPair(catalog, 9, "Semi-finals", "2027-04-21T20:00:00Z");
        var finale = create(builder, 3, group(builder, "semi-final:first-leg"), group(builder, "final"));
        builder.publish(finale.id(), null);
        var kickoff = OffsetDateTime.now().plusYears(1);
        insertMatch(catalog, 7498, "Final", home, away, kickoff, "CANC");
        assertThat(round(builder, finale.id()).awaitingFinal()).isFalse();
        var replacement = insertMatch(catalog, 7499, "Final", home, away, kickoff.plusDays(1), "NS");
        assertThat(round(builder, finale.id()).pendingFinalMatch().id()).isEqualTo(replacement);
        assertThat(builder.attachFinal(finale.id(), replacement).matchCount()).isEqualTo(3);
        assertThat(group(builder, "final").matches()).extracting(Match::id).containsExactly(replacement);
    }

    @Test
    void approvesAStageWithoutAMatchMissingFromTheLastFullImport() {
        var home = createPair(catalog, 8, "Semi-finals", "2027-04-20T20:00:00Z");
        createPair(catalog, 9, "Semi-finals", "2027-04-21T20:00:00Z");
        var other = catalog.queryForObject("SELECT id FROM lmuml.teams WHERE api_football_id = 201", UUID.class);
        var leftover = insertMatch(catalog, 7498, "Semi-finals", home, other, OffsetDateTime.now().plusMonths(3), "NS");
        assertThat(builder.plan(SEASON).groups()).extracting(Group::key).doesNotContain("semi-final:first-leg");

        catalog.update("UPDATE lmuml.matches SET provider_observed_at = date_trunc('day', now()) WHERE id <> ?", leftover);
        // A refresh of one result after the import does not make the other matches old.
        catalog.update("UPDATE lmuml.matches SET provider_observed_at = now() WHERE api_football_id = 7001");
        catalog.update("UPDATE lmuml.matches SET provider_observed_at = now() - interval '3 days' WHERE id = ?", leftover);
        var firstLegs = group(builder, "semi-final:first-leg");
        assertThat(firstLegs.matches()).hasSize(2).extracting(Match::id).doesNotContain(leftover);
        assertThat(firstLegs.warning()).isNull();
        assertThat(builder.approve(new DraftRequest(SEASON, 1, List.of(new GroupSelection(firstLegs.key(),
                firstLegs.matches().stream().map(Match::id).toList())))).matchCount()).isEqualTo(2);
    }

    @Test
    void approvesExactlyTheProposedMatchesInOneStep() {
        var added = addLeagueMatch();
        var proposal = builder.plan(SEASON).proposal();
        assertThat(proposal.groupKeys()).containsExactly("round:League Stage - 1");
        assertThat(proposal.number()).isEqualTo(1);
        assertThat(rounds()).as("reading the proposal saves nothing").isZero();

        var seen = approval(proposal);
        var approved = builder.approve(seen);
        assertThat(approved.status()).isEqualTo(Status.PUBLISHED);
        assertThat(approved.matchCount()).isEqualTo(2);
        assertThat(group(builder, "round:League Stage - 1").matches()).extracting(Match::id).contains(added);
        assertThat(builder.approve(seen)).as("a second click").isEqualTo(approved);
        assertThat(rounds()).isEqualTo(1);
    }

    @Test
    void approvesNothingWhenTheScheduleNoLongerMatchesTheScreen() {
        var seen = approval(builder.plan(SEASON).proposal());
        var added = addLeagueMatch();
        assertThatThrownBy(() -> builder.approve(seen)).isInstanceOfSatisfying(RoundBuilder.Rejected.class,
                error -> assertThat(error.failure).isEqualTo(RoundBuilder.Failure.CONFLICT));
        assertThat(rounds()).isZero();

        var current = approval(builder.plan(SEASON).proposal());
        catalog.update("UPDATE lmuml.matches SET kickoff_at = now() WHERE id = ?", added);
        assertThatThrownBy(() -> builder.approve(current)).isInstanceOfSatisfying(RoundBuilder.Rejected.class,
                error -> assertThat(error.failure).isEqualTo(RoundBuilder.Failure.MATCH_STARTED));
        assertThat(rounds()).isZero();
        assertThat(builder.plan(SEASON).proposal()).isNull();
    }

    @Test
    void approvesADraftOnlyWithTheMatchesOnTheScreen() {
        var draft = create(builder, 3, group(builder, "round:League Stage - 1"));
        var proposal = builder.plan(SEASON).proposal();
        assertThat(proposal.draftId()).isEqualTo(draft.id());
        var seen = approval(proposal).groups();

        assertThatThrownBy(() -> builder.approve(approval(proposal))).as("the block belongs to the draft")
                .isInstanceOf(RoundBuilder.Rejected.class);
        assertThatThrownBy(() -> builder.publish(draft.id(),
                List.of(new GroupSelection(seen.getFirst().key(), List.of(UUID.randomUUID())))))
                .isInstanceOf(RoundBuilder.Rejected.class);
        assertThat(round(builder, draft.id()).publishedAt()).isNull();
        assertThat(builder.publish(draft.id(), seen).status()).isEqualTo(Status.PUBLISHED);
    }

    @Test
    void twoTabsApprovingTheSameProposalCreateOneRound() throws Exception {
        var seen = approval(builder.plan(SEASON).proposal());
        var owner = catalog.getDataSource();
        try (var tabs = Executors.newFixedThreadPool(2)) {
            var approvals = new TransactionTemplate(new DataSourceTransactionManager(owner)).execute(transaction -> {
                SeasonFixturesLock.acquire(JdbcClient.create(owner), SEASON_ID);
                var started = List.of(tabs.submit(() -> builder.approve(seen)), tabs.submit(() -> builder.approve(seen)));
                await().atMost(Duration.ofSeconds(5)).until(() -> Integer.valueOf(2).equals(catalog.queryForObject("""
                        SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' AND NOT granted
                        """, Integer.class)));
                return started;
            });
            assertThat(approvals.getFirst().get(5, TimeUnit.SECONDS))
                    .isEqualTo(approvals.getLast().get(5, TimeUnit.SECONDS));
        }
        assertThat(rounds()).isEqualTo(1);
    }

    @Test
    void exposesTheProposalAndItsApprovalOverHttp() throws Exception {
        var mvc = MockMvcBuilders.standaloneSetup(new AdminRoundsController(builder, mock(RoundReminderMail.class))).build();
        var match = group(builder, "round:League Stage - 1").matches().getFirst().id();
        mvc.perform(get("/api/admin/rounds").param("season", SEASON)).andExpect(status().isOk())
                .andExpect(jsonPath("$.season.code").value(SEASON))
                .andExpect(jsonPath("$.remindersEnabled").value(false))
                .andExpect(jsonPath("$.proposal.number").value(1))
                .andExpect(jsonPath("$.proposal.groupKeys[0]").value("round:League Stage - 1"));
        String body = """
                {"seasonCode":"%s","number":1,"groups":[{"key":"round:League Stage - 1","matchIds":["%s"]}]}
                """;
        mvc.perform(post("/api/admin/rounds/approve").contentType(MediaType.APPLICATION_JSON)
                .content(body.formatted(SEASON, UUID.randomUUID()))).andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("CONFLICT"));
        mvc.perform(post("/api/admin/rounds/approve").contentType(MediaType.APPLICATION_JSON)
                .content(body.formatted(SEASON, match))).andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("PUBLISHED"));
        mvc.perform(post("/api/admin/rounds/" + builder.plan(SEASON).rounds().getFirst().id() + "/publish"))
                .andExpect(status().isOk());
    }

    @Test
    void saysThatNoKickoffIsConfirmedYet() {
        catalog.update("UPDATE lmuml.matches SET provider_status = 'TBD' WHERE api_round = 'League Stage - 1'");
        var proposal = builder.plan(SEASON).proposal();
        assertThat(proposal.obstacle()).contains("potwierdzonej godziny");
        assertThatThrownBy(() -> builder.approve(approval(proposal))).isInstanceOfSatisfying(RoundBuilder.Rejected.class,
                error -> assertThat(error.failure).isEqualTo(RoundBuilder.Failure.NO_CONFIRMED_KICKOFF));
        assertThat(rounds()).isZero();
    }

    @Test
    void watchesTheImportOnlyOfTheActiveProviderSeason() {
        String imported = "api-football-2-2026";
        addLeagueMatch();
        catalog.update("UPDATE lmuml.matches SET provider_observed_at = now() - interval '27 hours' WHERE season_id = ?", SEASON_ID);
        // Results arrive during the evening even when the daily schedule import has stopped.
        catalog.update("UPDATE lmuml.matches SET provider_observed_at = now() WHERE api_football_id = 7001");
        catalog.update("INSERT INTO lmuml.season_fixture_refresh_times (season_id, captured_at) VALUES (?, now())", SEASON_ID);
        catalog.update("INSERT INTO lmuml.active_season (singleton, season_id) VALUES (TRUE, ?)", SEASON_ID);
        assertThat(builder.plan(SEASON).problems()).as("a demo season is never imported").isEmpty();

        catalog.update("UPDATE lmuml.seasons SET code = ? WHERE id = ?", imported, SEASON_ID);
        assertThat(builder.activeSeason()).contains(imported);
        assertThat(builder.plan(imported).problems()).singleElement().satisfies(problem -> {
            assertThat(problem.message()).startsWith("Terminarz pobrano ostatnio");
            assertThat(problem.urgent()).isTrue();
        });
        catalog.update("DELETE FROM lmuml.active_season");
        assertThat(builder.plan(imported).problems()).isEmpty();
    }

    private int rounds() {
        return catalog.queryForObject("SELECT count(*) FROM lmuml.betting_rounds", Integer.class);
    }

    private DraftRequest approval(Proposal proposal) {
        return new DraftRequest(SEASON, proposal.number(), builder.plan(SEASON).groups().stream()
                .filter(group -> proposal.groupKeys().contains(group.key()))
                .map(group -> new GroupSelection(group.key(), group.matches().stream().map(Match::id).toList()))
                .toList());
    }

    private static Round create(RoundBuilder builder, int number, Group... groups) {
        var selections = java.util.Arrays.stream(groups)
                .map(group -> new GroupSelection(group.key(), group.matches().stream().map(Match::id).toList()))
                .toList();
        return builder.create(new DraftRequest(SEASON, number, selections));
    }

    private static Group group(RoundBuilder builder, String key) {
        return builder.plan(SEASON).groups().stream().filter(group -> group.key().equals(key)).findFirst().orElseThrow();
    }

    private static Round round(RoundBuilder builder, UUID id) {
        return builder.plan(SEASON).rounds().stream().filter(round -> round.id().equals(id)).findFirst().orElseThrow();
    }

    private UUID addLeagueMatch() {
        var teams = catalog.query("SELECT id FROM lmuml.teams ORDER BY api_football_id DESC LIMIT 2",
                (row, index) -> row.getObject(1, UUID.class));
        return insertMatch(catalog, 7500, "League Stage - 1", teams.getFirst(), teams.getLast(),
                OffsetDateTime.now().plusDays(2), "NS");
    }

    private static UUID createPair(JdbcTemplate catalog, int pair, String round, String kickoff) {
        UUID home = UUID.randomUUID();
        UUID away = UUID.randomUUID();
        catalog.update("INSERT INTO lmuml.teams (id, name, api_football_id) VALUES (?, ?, ?), (?, ?, ?)",
                home, "Gospodarz " + pair, 1000 + pair * 2, away, "Gość " + pair, 1001 + pair * 2);
        var firstKickoff = OffsetDateTime.parse(kickoff).withYear(LocalDate.now().getYear() + 1);
        insertMatch(catalog, 7100 + pair * 2, round, home, away, firstKickoff, "NS");
        insertMatch(catalog, 7101 + pair * 2, round, away, home, firstKickoff.plusWeeks(1), "NS");
        return home;
    }

    private static UUID insertMatch(JdbcTemplate catalog, int providerId, String round, UUID home, UUID away,
                                    OffsetDateTime kickoff, String status) {
        UUID id = UUID.randomUUID();
        catalog.update("""
                INSERT INTO lmuml.matches (id, season_id, api_football_id, api_round, provider_status,
                    home_team_id, away_team_id, kickoff_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """, id, SEASON_ID, providerId, round, status, home, away, kickoff);
        return id;
    }

    private static DriverManagerDataSource connection(String username, String password) {
        return new DriverManagerDataSource(POSTGRES.getJdbcUrl(), username, password);
    }
}

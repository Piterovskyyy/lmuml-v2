package pl.lmuml.football.apifootball;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.function.IntFunction;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import pl.lmuml.football.apifootball.ApiFootballProPlayerBatchSchedule.Dataset;
import pl.lmuml.football.apifootball.ApiFootballProRefreshStore.RequestKind;
import pl.lmuml.football.apifootball.ApiFootballProRefreshStore.Season;
import tools.jackson.databind.json.JsonMapper;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

class ApiFootballProRefreshWorkerTest {
    private final ApiFootballClient client = mock(ApiFootballClient.class);
    private final ApiFootballProRefreshStore store = mock(ApiFootballProRefreshStore.class);
    private final ApiFootballCatalogImporter catalog = mock(ApiFootballCatalogImporter.class);
    private final ApiFootballFixtureRoundCalendarImporter roundCalendar = mock(ApiFootballFixtureRoundCalendarImporter.class);
    private final ApiFootballProFixtureImporter fixtures = mock(ApiFootballProFixtureImporter.class);
    private final ApiFootballFixtureStatisticsImporter halfStatistics = mock(ApiFootballFixtureStatisticsImporter.class);
    private final ApiFootballProPreviewSchedule schedule = mock(ApiFootballProPreviewSchedule.class);
    private final ApiFootballMatchPreviewImporter previews = mock(ApiFootballMatchPreviewImporter.class);
    private final ApiFootballTeamProfileImporter teamProfiles = mock(ApiFootballTeamProfileImporter.class);
    private final ApiFootballSeasonTeamPlayersImporter teamPlayers = mock(ApiFootballSeasonTeamPlayersImporter.class);
    private final ApiFootballTeamSquadImporter teamSquads = mock(ApiFootballTeamSquadImporter.class);
    private final ApiFootballProCoachSchedule coachSchedule = mock(ApiFootballProCoachSchedule.class);
    private final ApiFootballCoachImporter coaches = mock(ApiFootballCoachImporter.class);
    private final ApiFootballProPlayerCareerSchedule careerSchedule = mock(ApiFootballProPlayerCareerSchedule.class);
    private final ApiFootballPlayerCareerImporter careers = mock(ApiFootballPlayerCareerImporter.class);
    private final ApiFootballPlayerProfileImporter playerProfiles = mock(ApiFootballPlayerProfileImporter.class);
    private final ApiFootballPlayerPerformanceSchedule performanceSchedule = mock(ApiFootballPlayerPerformanceSchedule.class);
    private final ApiFootballPlayerPerformanceImporter playerPerformance = mock(ApiFootballPlayerPerformanceImporter.class);
    private final ApiFootballProPlayerBatchSchedule playerBatches = mock(ApiFootballProPlayerBatchSchedule.class);
    private final ApiFootballPlayerTrophyImporter playerTrophies = mock(ApiFootballPlayerTrophyImporter.class);
    private final ApiFootballPlayerAbsenceImporter playerAbsences = mock(ApiFootballPlayerAbsenceImporter.class);
    private final ApiFootballProVenueSchedule venueSchedule = mock(ApiFootballProVenueSchedule.class);
    private final ApiFootballVenueImporter venues = mock(ApiFootballVenueImporter.class);
    private final ApiFootballProRefreshWorker worker = new ApiFootballProRefreshWorker(store, client,
            JsonMapper.builder().build(), catalog, roundCalendar, fixtures, halfStatistics,
            mock(ApiFootballStandingsImporter.class), mock(ApiFootballPlayerLeaderboardImporter.class),
            schedule, previews, teamProfiles, teamPlayers, teamSquads, coachSchedule, coaches,
            careerSchedule, careers, playerProfiles, performanceSchedule, playerPerformance,
            playerBatches, playerTrophies, playerAbsences, venueSchedule, venues);
    private final Season season = new Season(UUID.randomUUID(), 2, 2026, false, false, false, false, true, true);
    private final List<Long> fixtureIds = List.of(501L, 502L);

    @BeforeEach
    void matchday() {
        when(store.activeSeason(any())).thenReturn(Optional.of(season));
        when(store.fixturesToRefresh(eq(season.id()), any())).thenReturn(fixtureIds);
    }

    @Test
    void freePlanDoesNotSchedulePaidRequests() {
        when(client.accountUsage()).thenReturn(new ApiFootballClient.AccountUsage(true, 0, 100));

        worker.process();
        worker.process();

        verify(client).accountUsage();
        verifyNoMoreInteractions(client);
        verify(store, never()).reserve(any(), any());
    }

    @Test
    void discoversPlayerSeasonsThenFetchesStatisticsForTheExactCompetitionAndYear() {
        var historical = new ApiFootballPlayerPerformanceSchedule.PlayerSeason(278, UUID.randomUUID(), 2024);
        var index = mock(ApiFootballPayload.class);
        var totals = mock(ApiFootballPayload.class);
        when(store.fixturesToRefresh(eq(season.id()), any())).thenReturn(List.of());
        when(client.accountUsage()).thenReturn(new ApiFootballClient.AccountUsage(true, 0, 7500));
        when(performanceSchedule.nextPerformance(eq(season), any())).thenReturn(
                Optional.empty(), Optional.of(historical));
        when(performanceSchedule.nextSeasons(eq(season), any())).thenReturn(Optional.of(278L));
        when(store.reserve(eq(RequestKind.PLAYER_STATISTICS_SEASONS), any())).thenReturn(true);
        when(careerSchedule.claim(eq(RequestKind.PLAYER_STATISTICS_SEASONS), eq(278L), any())).thenReturn(true);
        when(client.fetchPlayerStatisticsSeasons(278)).thenReturn(index);
        when(store.reserve(eq(RequestKind.PLAYER_HISTORICAL_STATISTICS), any())).thenReturn(true);
        when(performanceSchedule.claimPerformance(eq(historical), any())).thenReturn(true);
        when(client.fetchHistoricalPlayerStatistics(278, season.leagueId(), 2024)).thenReturn(totals);

        worker.process();
        worker.process();

        var order = inOrder(store, performanceSchedule, careerSchedule, client, playerPerformance);
        order.verify(store).reserve(eq(RequestKind.PLAYER_STATISTICS_SEASONS), any());
        order.verify(careerSchedule).claim(eq(RequestKind.PLAYER_STATISTICS_SEASONS), eq(278L), any());
        order.verify(client).fetchPlayerStatisticsSeasons(278);
        order.verify(playerPerformance).importAvailableSeasons(eq(season.id()), eq(278L), any(), eq(index));
        order.verify(store).reserve(eq(RequestKind.PLAYER_HISTORICAL_STATISTICS), any());
        order.verify(performanceSchedule).claimPerformance(eq(historical), any());
        order.verify(client).fetchHistoricalPlayerStatistics(278, season.leagueId(), 2024);
        order.verify(playerPerformance).importPerformance(
                eq(season.id()), eq(278L), eq(season.leagueId()), eq(2024), any(), eq(totals));
    }

    @Test
    void fetchesHalfStatisticsOnlyAfterReservingTheBudgetAndClaimingTheFixture() {
        var fixture = new ApiFootballProRefreshStore.FixtureReference(UUID.randomUUID(), 1374812);
        var payload = mock(ApiFootballPayload.class);
        when(store.fixturesToRefresh(eq(season.id()), any())).thenReturn(List.of());
        when(store.nextFixtureHalfStatistics(eq(season), any())).thenReturn(Optional.of(fixture));
        when(client.accountUsage()).thenReturn(new ApiFootballClient.AccountUsage(true, 0, 7500));
        when(store.reserve(eq(RequestKind.FIXTURE_HALF_STATISTICS), any())).thenReturn(true);
        when(store.claimFixtureHalfStatistics(eq(season.id()), eq(fixture.id()), any())).thenReturn(true, false);
        when(client.fetchFixtureHalfStatistics(fixture.providerId())).thenReturn(payload);

        worker.process();
        worker.process();

        var order = inOrder(store, client, halfStatistics);
        order.verify(store).reserve(eq(RequestKind.FIXTURE_HALF_STATISTICS), any());
        order.verify(store).claimFixtureHalfStatistics(eq(season.id()), eq(fixture.id()), any());
        order.verify(client).fetchFixtureHalfStatistics(fixture.providerId());
        order.verify(halfStatistics).importHalves(eq(fixture.providerId()), any(), eq(payload), any());
        verify(client).fetchFixtureHalfStatistics(fixture.providerId());
    }

    @Test
    void checksDailyRoundCalendarIndependentlyAndReservesBeforeCallingProvider() {
        var payload = mock(ApiFootballPayload.class);
        when(store.fixturesToRefresh(eq(season.id()), any())).thenReturn(List.of());
        when(store.roundCalendarDue(eq(season), any())).thenReturn(true, false);
        when(client.accountUsage()).thenReturn(new ApiFootballClient.AccountUsage(true, 0, 7500));
        when(store.reserve(eq(RequestKind.ROUND_CALENDAR), any())).thenReturn(true);
        when(client.fetchFixtureRounds(season.leagueId(), season.year())).thenReturn(payload);

        worker.process();
        worker.process();

        var order = inOrder(store, client, roundCalendar);
        order.verify(store).reserve(eq(RequestKind.ROUND_CALENDAR), any());
        order.verify(client).fetchFixtureRounds(season.leagueId(), season.year());
        order.verify(roundCalendar).importCalendar(eq(season), any(), eq(payload));
        verify(client).fetchFixtureRounds(season.leagueId(), season.year());
    }

    @Test
    void fetchesTheClubSquadOnlyAfterReservingTheBudgetAndClaimingTheTeam() {
        var club = new ApiFootballProRefreshStore.Club(UUID.randomUUID(), 541);
        var payload = mock(ApiFootballPayload.class);
        when(store.fixturesToRefresh(eq(season.id()), any())).thenReturn(List.of());
        when(store.nextTeamSquad(eq(season), any())).thenReturn(Optional.of(club));
        when(client.accountUsage()).thenReturn(new ApiFootballClient.AccountUsage(true, 0, 7500));
        when(store.reserve(eq(RequestKind.TEAM_SQUADS), any())).thenReturn(true);
        when(store.claimTeamSquad(eq(club.id()), any())).thenReturn(true, false);
        when(client.fetchTeamSquad(541)).thenReturn(payload);

        worker.process();
        worker.process();

        var order = inOrder(store, client, teamSquads);
        order.verify(store).reserve(eq(RequestKind.TEAM_SQUADS), any());
        order.verify(store).claimTeamSquad(eq(club.id()), any());
        order.verify(client).fetchTeamSquad(541);
        order.verify(teamSquads).importSquad(eq(season), eq(541L), any(), eq(payload));
        verify(client).fetchTeamSquad(541);
    }

    @Test
    void fetchesKnownVenueOnceThroughTheSharedQuotaReservation() {
        var payload = mock(ApiFootballPayload.class);
        when(store.fixturesToRefresh(eq(season.id()), any())).thenReturn(List.of());
        when(client.accountUsage()).thenReturn(new ApiFootballClient.AccountUsage(true, 0, 7500));
        when(venueSchedule.next(eq(season.id()), any())).thenReturn(Optional.of(700L));
        when(store.reserve(eq(RequestKind.VENUES), any())).thenReturn(true);
        when(venueSchedule.claim(eq(700L), any())).thenReturn(true, false);
        when(client.fetchVenue(700L)).thenReturn(payload);

        worker.process();
        worker.process();

        verify(client).fetchVenue(700L);
        verify(venues).importVenue(eq(700L), any(), eq(payload));
    }

    @Test
    void fetchesTrophiesOnlyForThePlayersClaimedByThisWorker() {
        var candidates = List.of(278L, 153L, 217L);
        var claimed = List.of(153L, 217L);
        var payload = mock(ApiFootballPayload.class);
        when(store.fixturesToRefresh(eq(season.id()), any())).thenReturn(List.of());
        when(client.accountUsage()).thenReturn(new ApiFootballClient.AccountUsage(true, 0, 7500));
        when(playerBatches.next(eq(Dataset.TROPHIES), eq(season.id()), any())).thenReturn(Optional.of(candidates));
        when(store.reserve(eq(RequestKind.PLAYER_TROPHIES), any())).thenReturn(true);
        when(playerBatches.claim(eq(Dataset.TROPHIES), eq(season.id()), eq(candidates), any()))
                .thenReturn(claimed, List.of());
        when(client.fetchPlayerTrophies(claimed)).thenReturn(payload);

        worker.process();
        worker.process();

        var order = inOrder(store, playerBatches, client, playerTrophies);
        order.verify(store).reserve(eq(RequestKind.PLAYER_TROPHIES), any());
        order.verify(playerBatches).claim(eq(Dataset.TROPHIES), eq(season.id()), eq(candidates), any());
        order.verify(client).fetchPlayerTrophies(claimed);
        order.verify(playerTrophies).importTrophies(eq(season.id()), eq(claimed), any(), eq(payload), eq(client));
        verify(client).fetchPlayerTrophies(any());
    }

    @Test
    void fetchesPlayerAbsencesWithTheirOwnQuotaAndOnlyForClaimedPlayers() {
        var candidates = List.of(278L, 153L);
        var claimed = List.of(153L);
        var payload = mock(ApiFootballPayload.class);
        when(store.fixturesToRefresh(eq(season.id()), any())).thenReturn(List.of());
        when(client.accountUsage()).thenReturn(new ApiFootballClient.AccountUsage(true, 0, 7500));
        when(playerBatches.next(eq(Dataset.ABSENCES), eq(season.id()), any())).thenReturn(Optional.of(candidates));
        when(store.reserve(eq(RequestKind.PLAYER_ABSENCES), any())).thenReturn(true, false);
        when(playerBatches.claim(eq(Dataset.ABSENCES), eq(season.id()), eq(candidates), any())).thenReturn(claimed);
        when(client.fetchPlayerAbsences(claimed)).thenReturn(payload);

        worker.process();
        worker.process();

        var order = inOrder(store, playerBatches, client, playerAbsences);
        order.verify(store).reserve(eq(RequestKind.PLAYER_ABSENCES), any());
        order.verify(playerBatches).claim(eq(Dataset.ABSENCES), eq(season.id()), eq(candidates), any());
        order.verify(client).fetchPlayerAbsences(claimed);
        order.verify(playerAbsences).importAbsences(eq(season.id()), eq(claimed), any(), eq(payload), eq(client));
        verify(client).fetchPlayerAbsences(any());
        verifyNoInteractions(playerTrophies);
    }

    @Test
    void oneProRequestRefreshesBothFixturesAndLowQuotaPausesTheWorker() {
        var payload = mock(ApiFootballPayload.class);
        when(client.accountUsage()).thenReturn(new ApiFootballClient.AccountUsage(true, 0, 7500));
        when(store.reserve(eq(RequestKind.FIXTURE_DETAILS), any())).thenReturn(true);
        when(client.fetchFixtureDetails(fixtureIds)).thenReturn(payload);
        when(payload.quota()).thenReturn(new ApiFootballResponse.Quota(7500, 30, 300, 240));

        worker.process();
        worker.process();

        verify(client).fetchFixtureDetails(fixtureIds);
        verify(fixtures).refresh(eq(season), eq(fixtureIds), any(), eq(payload), eq(client));
    }

    @Test
    void recordsWhichImportWasRejected() {
        var payload = mock(ApiFootballPayload.class);
        when(client.accountUsage()).thenReturn(new ApiFootballClient.AccountUsage(true, 0, 7500));
        when(store.reserve(eq(RequestKind.FIXTURE_DETAILS), any())).thenReturn(true);
        when(client.fetchFixtureDetails(fixtureIds)).thenReturn(payload);
        doThrow(new IllegalArgumentException("Invalid snapshot"))
                .when(fixtures).refresh(eq(season), eq(fixtureIds), any(), eq(payload), eq(client));

        worker.process();

        verify(client).recordImportError("fixture_details");
    }

    @Test
    void recordsEveryFixtureThatACatalogWasSavedWithout() {
        var leagues = payload("leagues", "id", """
                {"league":{"id":2},"seasons":[{"year":2026}]}""");
        var schedule = payload("fixtures", "league", """
                {"league":{"id":2,"season":2026}}""");
        when(store.fixturesToRefresh(eq(season.id()), any())).thenReturn(List.of());
        when(store.dailyCatalogDue(eq(season), any())).thenReturn(true);
        when(store.reserve(any(), any())).thenReturn(true);
        when(client.accountUsage()).thenReturn(new ApiFootballClient.AccountUsage(true, 0, 7500));
        when(client.fetchLeagues(2, 2026)).thenReturn(leagues);
        when(client.fetchFixtures(2, 2026)).thenReturn(schedule);
        when(catalog.importSnapshots(any(), any()))
                .thenReturn(new ApiFootballCatalogImporter.ImportResult(1, 1, 36, 187, 2));

        worker.process();

        verify(client, times(2)).recordImportError("skipped_fixtures");
    }

    private static ApiFootballPayload payload(String endpoint, String leagueParameter, String item) {
        var payload = mock(ApiFootballPayload.class);
        when(payload.json()).thenReturn("""
                {"get":"%s","parameters":{"%s":"2","season":"2026"},"errors":[],"results":1,
                 "paging":{"current":1,"total":1},"response":[%s]}
                """.formatted(endpoint, leagueParameter, item).getBytes(StandardCharsets.UTF_8));
        return payload;
    }

    @Test
    void reservesOnePreviewRequestAndRecordsScopeBeforeFetchingTheBundle() {
        var work = new ApiFootballProPreviewSchedule.Injuries(fixtureIds);
        var payload = mock(ApiFootballPayload.class);
        when(store.fixturesToRefresh(eq(season.id()), any())).thenReturn(List.of());
        when(schedule.next(eq(season), any())).thenReturn(Optional.of(work));
        when(client.accountUsage()).thenReturn(new ApiFootballClient.AccountUsage(true, 0, 7500));
        when(store.reserve(eq(RequestKind.INJURIES), any())).thenReturn(true);
        when(schedule.noteAttempt(eq(season.id()), eq(work), any())).thenReturn(true);
        when(client.fetchFixtureInjuries(fixtureIds)).thenReturn(payload);

        worker.process();

        var order = inOrder(schedule, client, previews);
        order.verify(schedule).noteAttempt(eq(season.id()), eq(work), any());
        order.verify(client).fetchFixtureInjuries(fixtureIds);
        order.verify(previews).importInjuries(eq(fixtureIds), any(), eq(payload));
    }

    @Test
    void fetchesAndImportsRecentTeamMatchesOnlyForTheFirstClaim() {
        var work = new ApiFootballProPreviewSchedule.RecentTeamMatches(42L);
        var payload = mock(ApiFootballPayload.class);
        when(store.fixturesToRefresh(eq(season.id()), any())).thenReturn(List.of());
        when(schedule.next(eq(season), any())).thenReturn(Optional.of(work));
        when(client.accountUsage()).thenReturn(new ApiFootballClient.AccountUsage(true, 0, 7500));
        when(store.reserve(eq(RequestKind.TEAM_RECENT_MATCHES), any())).thenReturn(true);
        when(schedule.noteAttempt(eq(season.id()), eq(work), any())).thenReturn(true, false);
        when(client.fetchRecentTeamMatches(42L)).thenReturn(payload);

        worker.process();
        worker.process();

        verify(client).fetchRecentTeamMatches(42L);
        verify(previews).importRecentTeamMatches(eq(season.id()), eq(42L), any(), eq(payload));
    }

    @Test
    void fetchesAndImportsALeaguePositionOnlyForTheFirstClaim() {
        var work = new ApiFootballProPreviewSchedule.TeamLeaguePosition(42L);
        var payload = mock(ApiFootballPayload.class);
        when(store.fixturesToRefresh(eq(season.id()), any())).thenReturn(List.of());
        when(schedule.next(eq(season), any())).thenReturn(Optional.of(work));
        when(client.accountUsage()).thenReturn(new ApiFootballClient.AccountUsage(true, 0, 7500));
        when(store.reserve(eq(RequestKind.TEAM_LEAGUE_POSITIONS), any())).thenReturn(true);
        when(schedule.noteAttempt(eq(season.id()), eq(work), any())).thenReturn(true, false);
        when(client.fetchTeamStandings(42L, season.year())).thenReturn(payload);

        worker.process();
        worker.process();

        verify(client).fetchTeamStandings(42L, season.year());
        verify(previews).importLeaguePosition(eq(season.id()), eq(season.year()), eq(42L), any(), eq(payload));
    }

    @Test
    void aRejectedLeagueTableDoesNotStopLiveResults() {
        var work = new ApiFootballProPreviewSchedule.TeamLeaguePosition(42L);
        var table = mock(ApiFootballPayload.class);
        when(schedule.next(eq(season), any())).thenReturn(Optional.of(work));
        when(client.accountUsage()).thenReturn(new ApiFootballClient.AccountUsage(true, 0, 7500));
        when(store.reserve(any(), any())).thenReturn(true);
        when(schedule.noteAttempt(eq(season.id()), eq(work), any())).thenReturn(true);
        when(client.fetchFixtureDetails(fixtureIds)).thenReturn(mock(ApiFootballPayload.class));
        when(client.fetchTeamStandings(42L, season.year())).thenReturn(table);
        doThrow(new IllegalArgumentException("Invalid table"))
                .when(previews).importLeaguePosition(any(), anyInt(), anyLong(), any(), eq(table));

        worker.process();
        worker.process();

        verify(client, times(2)).fetchTeamStandings(42L, season.year());
        verify(client, times(2)).fetchFixtureDetails(fixtureIds);
        verify(client, times(2)).recordImportError("team_league_positions");
    }

    @Test
    void importsTeamProfilesInOnePaidRequestWhenNoOtherWorkIsDue() {
        var payload = mock(ApiFootballPayload.class);
        when(store.fixturesToRefresh(eq(season.id()), any())).thenReturn(List.of());
        when(store.teamProfilesDue(eq(season), any())).thenReturn(true, false);
        when(client.accountUsage()).thenReturn(new ApiFootballClient.AccountUsage(true, 0, 7500));
        when(store.reserve(eq(RequestKind.TEAM_PROFILES), any())).thenReturn(true);
        when(client.fetchTeams(season.leagueId(), season.year())).thenReturn(payload);

        worker.process();
        worker.process();

        verify(client).fetchTeams(season.leagueId(), season.year());
        verify(teamProfiles).importProfiles(eq(season.id()), eq(season.leagueId()), eq(season.year()), any(), eq(payload));
    }

    @Test
    void reservesEachPlayerPageAndOnlyFetchesPagesForTheClaimedClub() {
        var club = new ApiFootballProRefreshStore.Club(UUID.randomUUID(), 42);
        var payload = mock(ApiFootballPayload.class);
        when(store.fixturesToRefresh(eq(season.id()), any())).thenReturn(List.of());
        when(store.nextTeamPlayers(eq(season), any())).thenReturn(Optional.of(club));
        when(client.accountUsage()).thenReturn(new ApiFootballClient.AccountUsage(true, 0, 7500));
        when(store.reserve(eq(RequestKind.TEAM_PLAYERS), any())).thenReturn(true);
        when(store.claimTeamPlayers(eq(season.id()), eq(club.id()), any())).thenReturn(true, false);
        when(client.fetchSeasonTeamPlayers(2, 2026, 42, 1)).thenReturn(payload);
        when(client.fetchSeasonTeamPlayers(2, 2026, 42, 2)).thenReturn(payload);
        doAnswer(call -> {
            IntFunction<Optional<ApiFootballPayload>> page = call.getArgument(5);
            if (page.apply(1).isPresent()) page.apply(2);
            return 0;
        }).when(teamPlayers).importPlayers(eq(season.id()), eq(2L), eq(2026), eq(42L), any(), any());

        worker.process();
        worker.process();

        var order = inOrder(store, client);
        order.verify(store).reserve(eq(RequestKind.TEAM_PLAYERS), any());
        order.verify(store).claimTeamPlayers(eq(season.id()), eq(club.id()), any());
        order.verify(client).fetchSeasonTeamPlayers(2, 2026, 42, 1);
        order.verify(store).reserve(eq(RequestKind.TEAM_PLAYERS), any());
        order.verify(client).fetchSeasonTeamPlayers(2, 2026, 42, 2);
        order.verify(store).reserve(eq(RequestKind.TEAM_PLAYERS), any());
        order.verify(store).claimTeamPlayers(eq(season.id()), eq(club.id()), any());
        verify(client).fetchSeasonTeamPlayers(2, 2026, 42, 1);
        verify(client).fetchSeasonTeamPlayers(2, 2026, 42, 2);
    }

    @Test
    void fetchesClubCoachesThenTrophiesAsSeparateClaimedJobs() {
        var payload = mock(ApiFootballPayload.class);
        when(store.fixturesToRefresh(eq(season.id()), any())).thenReturn(List.of());
        when(client.accountUsage()).thenReturn(new ApiFootballClient.AccountUsage(true, 0, 7500));
        when(coachSchedule.nextClub(eq(season.id()), any())).thenReturn(Optional.of(42L), Optional.empty());
        when(coachSchedule.nextCoach(eq(season.id()), any())).thenReturn(Optional.of(43L));
        when(store.reserve(eq(RequestKind.COACH_PROFILES), any())).thenReturn(true);
        when(store.reserve(eq(RequestKind.COACH_TROPHIES), any())).thenReturn(true);
        when(coachSchedule.claim(eq(RequestKind.COACH_PROFILES), eq(42L), any())).thenReturn(true);
        when(coachSchedule.claim(eq(RequestKind.COACH_TROPHIES), eq(43L), any())).thenReturn(true, false);
        when(client.fetchTeamCoaches(42)).thenReturn(payload);
        when(client.fetchCoachTrophies(43)).thenReturn(payload);

        worker.process();
        worker.process();
        worker.process();

        var order = inOrder(coachSchedule, client, coaches);
        order.verify(coachSchedule).claim(eq(RequestKind.COACH_PROFILES), eq(42L), any());
        order.verify(client).fetchTeamCoaches(42);
        order.verify(coaches).importCoaches(eq(season.id()), eq(2L), eq(2026), eq(42L), any(), eq(payload));
        order.verify(coachSchedule).claim(eq(RequestKind.COACH_TROPHIES), eq(43L), any());
        order.verify(client).fetchCoachTrophies(43);
        order.verify(coaches).importTrophies(eq(43L), any(), eq(payload));
        verify(client).fetchCoachTrophies(43);
    }

    @Test
    void fetchesTransfersEvenWhenTheCareerTeamsSnapshotCannotBeImported() {
        var payload = mock(ApiFootballPayload.class);
        when(store.fixturesToRefresh(eq(season.id()), any())).thenReturn(List.of());
        when(client.accountUsage()).thenReturn(new ApiFootballClient.AccountUsage(true, 0, 7500));
        when(careerSchedule.next(eq(season.id()), any()))
                .thenReturn(Optional.of(new ApiFootballProPlayerCareerSchedule.Player(278, true, true, true)));
        when(store.reserve(eq(RequestKind.PLAYER_PROFILES), any())).thenReturn(true);
        when(store.reserve(eq(RequestKind.PLAYER_CAREER_TEAMS), any())).thenReturn(true);
        when(store.reserve(eq(RequestKind.PLAYER_TRANSFERS), any())).thenReturn(true);
        when(careerSchedule.claim(eq(RequestKind.PLAYER_PROFILES), eq(278L), any())).thenReturn(true);
        when(careerSchedule.claim(eq(RequestKind.PLAYER_CAREER_TEAMS), eq(278L), any())).thenReturn(true);
        when(careerSchedule.claim(eq(RequestKind.PLAYER_TRANSFERS), eq(278L), any())).thenReturn(true);
        when(client.fetchPlayerProfile(278)).thenReturn(payload);
        when(client.fetchPlayerCareerTeams(278)).thenReturn(payload);
        when(client.fetchPlayerTransfers(278)).thenReturn(payload);
        when(careers.importTeams(eq(season.id()), eq(278L), any(), eq(payload)))
                .thenThrow(new IllegalArgumentException("Invalid snapshot"));

        worker.process();

        var order = inOrder(store, careerSchedule, client, playerProfiles, careers);
        order.verify(store).reserve(eq(RequestKind.PLAYER_PROFILES), any());
        order.verify(careerSchedule).claim(eq(RequestKind.PLAYER_PROFILES), eq(278L), any());
        order.verify(client).fetchPlayerProfile(278);
        order.verify(playerProfiles).importProfile(eq(season.id()), eq(278L), any(), eq(payload));
        order.verify(store).reserve(eq(RequestKind.PLAYER_CAREER_TEAMS), any());
        order.verify(careerSchedule).claim(eq(RequestKind.PLAYER_CAREER_TEAMS), eq(278L), any());
        order.verify(client).fetchPlayerCareerTeams(278);
        order.verify(careers).importTeams(eq(season.id()), eq(278L), any(), eq(payload));
        order.verify(store).reserve(eq(RequestKind.PLAYER_TRANSFERS), any());
        order.verify(careerSchedule).claim(eq(RequestKind.PLAYER_TRANSFERS), eq(278L), any());
        order.verify(client).fetchPlayerTransfers(278);
        order.verify(careers).importTransfers(eq(season.id()), eq(278L), any(), eq(payload));
        verify(client).recordImportError("player_career_teams");
    }
}

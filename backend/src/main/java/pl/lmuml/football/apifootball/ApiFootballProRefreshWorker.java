package pl.lmuml.football.apifootball;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.function.BooleanSupplier;
import java.util.function.Supplier;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import pl.lmuml.errors.FailureSummary;
import pl.lmuml.football.apifootball.ApiFootballProPlayerCareerSchedule.Player;
import pl.lmuml.football.apifootball.ApiFootballProPlayerBatchSchedule.Dataset;
import pl.lmuml.football.apifootball.ApiFootballPlayerPerformanceSchedule.PlayerSeason;
import pl.lmuml.football.apifootball.ApiFootballProPreviewSchedule.HeadToHead;
import pl.lmuml.football.apifootball.ApiFootballProPreviewSchedule.Injuries;
import pl.lmuml.football.apifootball.ApiFootballProPreviewSchedule.ModelForecast;
import pl.lmuml.football.apifootball.ApiFootballProPreviewSchedule.RecentTeamMatches;
import pl.lmuml.football.apifootball.ApiFootballProPreviewSchedule.TeamForm;
import pl.lmuml.football.apifootball.ApiFootballProPreviewSchedule.TeamLeaguePosition;
import pl.lmuml.football.apifootball.ApiFootballProPreviewSchedule.Work;
import pl.lmuml.football.apifootball.ApiFootballProRefreshStore.Club;
import pl.lmuml.football.apifootball.ApiFootballProRefreshStore.FixtureReference;
import pl.lmuml.football.apifootball.ApiFootballProRefreshStore.RequestKind;
import pl.lmuml.football.apifootball.ApiFootballProRefreshStore.Season;
import pl.lmuml.football.apifootball.ApiFootballSnapshot.Endpoint;
import tools.jackson.databind.json.JsonMapper;

final class ApiFootballProRefreshWorker {
    private static final Logger LOG = LoggerFactory.getLogger(ApiFootballProRefreshWorker.class);
    static final int MINIMUM_PLAN_QUOTA = 7500;
    private static final int RESERVED_PROVIDER_QUOTA = 30;
    private final ApiFootballProRefreshStore store;
    private final ApiFootballClient client;
    private final JsonMapper json;
    private final ApiFootballCatalogImporter catalog;
    private final ApiFootballFixtureRoundCalendarImporter roundCalendar;
    private final ApiFootballProFixtureImporter matches;
    private final ApiFootballFixtureStatisticsImporter fixtureStatistics;
    private final ApiFootballStandingsImporter standings;
    private final ApiFootballPlayerLeaderboardImporter players;
    private final ApiFootballProPreviewSchedule previewSchedule;
    private final ApiFootballMatchPreviewImporter previews;
    private final ApiFootballTeamProfileImporter teamProfiles;
    private final ApiFootballSeasonTeamPlayersImporter teamPlayers;
    private final ApiFootballTeamSquadImporter teamSquads;
    private final ApiFootballProCoachSchedule coachSchedule;
    private final ApiFootballCoachImporter coaches;
    private final ApiFootballProPlayerCareerSchedule careerSchedule;
    private final ApiFootballPlayerCareerImporter careers;
    private final ApiFootballPlayerProfileImporter playerProfiles;
    private final ApiFootballPlayerPerformanceSchedule performanceSchedule;
    private final ApiFootballPlayerPerformanceImporter playerPerformance;
    private final ApiFootballProPlayerBatchSchedule playerBatches;
    private final ApiFootballPlayerTrophyImporter playerTrophies;
    private final ApiFootballPlayerAbsenceImporter playerAbsences;
    private final ApiFootballProVenueSchedule venueSchedule;
    private final ApiFootballVenueImporter venues;
    private Instant accountCheckAt = Instant.MIN;
    private boolean accountAllowsProSync;
    private Instant resumeAt = Instant.MIN;
    private RequestKind currentRequest;

    ApiFootballProRefreshWorker(ApiFootballProRefreshStore store, ApiFootballClient client, JsonMapper json,
            ApiFootballCatalogImporter catalog, ApiFootballFixtureRoundCalendarImporter roundCalendar,
            ApiFootballProFixtureImporter matches, ApiFootballFixtureStatisticsImporter fixtureStatistics,
            ApiFootballStandingsImporter standings, ApiFootballPlayerLeaderboardImporter players,
            ApiFootballProPreviewSchedule previewSchedule, ApiFootballMatchPreviewImporter previews,
            ApiFootballTeamProfileImporter teamProfiles, ApiFootballSeasonTeamPlayersImporter teamPlayers,
            ApiFootballTeamSquadImporter teamSquads,
            ApiFootballProCoachSchedule coachSchedule, ApiFootballCoachImporter coaches,
            ApiFootballProPlayerCareerSchedule careerSchedule, ApiFootballPlayerCareerImporter careers,
            ApiFootballPlayerProfileImporter playerProfiles,
            ApiFootballPlayerPerformanceSchedule performanceSchedule,
            ApiFootballPlayerPerformanceImporter playerPerformance,
            ApiFootballProPlayerBatchSchedule playerBatches, ApiFootballPlayerTrophyImporter playerTrophies,
            ApiFootballPlayerAbsenceImporter playerAbsences,
            ApiFootballProVenueSchedule venueSchedule, ApiFootballVenueImporter venues) {
        this.store = store;
        this.client = client;
        this.json = json;
        this.catalog = catalog;
        this.roundCalendar = roundCalendar;
        this.matches = matches;
        this.fixtureStatistics = fixtureStatistics;
        this.standings = standings;
        this.players = players;
        this.previewSchedule = previewSchedule;
        this.previews = previews;
        this.teamProfiles = teamProfiles;
        this.teamPlayers = teamPlayers;
        this.teamSquads = teamSquads;
        this.coachSchedule = coachSchedule;
        this.coaches = coaches;
        this.careerSchedule = careerSchedule;
        this.careers = careers;
        this.playerProfiles = playerProfiles;
        this.performanceSchedule = performanceSchedule;
        this.playerPerformance = playerPerformance;
        this.playerBatches = playerBatches;
        this.playerTrophies = playerTrophies;
        this.playerAbsences = playerAbsences;
        this.venueSchedule = venueSchedule;
        this.venues = venues;
    }

    @Scheduled(fixedDelay = 30_000)
    void process() {
        var now = Instant.now();
        if (now.isBefore(resumeAt)) return;
        store.activeSeason(now).ifPresent(season -> synchronize(season, now));
    }

    private void synchronize(Season season, Instant now) {
        var fixtureIds = store.fixturesToRefresh(season.id(), now);
        boolean catalogDue = store.dailyCatalogDue(season, now);
        boolean roundCalendarDue = store.roundCalendarDue(season, now);
        boolean standingsDue = season.standingsAvailable() && store.matchdaySettled(season.id(), now, true)
                && !store.refreshedAfterMatchday(season, Endpoint.STANDINGS, now);
        boolean leaderboardsDue = season.hasPlayerLeaderboards() && store.matchdaySettled(season.id(), now, false);
        boolean teamProfilesDue = store.teamProfilesDue(season, now);
        boolean hasCoreWork = !fixtureIds.isEmpty() || catalogDue || standingsDue || leaderboardsDue
                || teamProfilesDue || roundCalendarDue;
        var refresh = hasCoreWork ? Optional.<Runnable>empty() : nextOptionalRefresh(season, now);
        if (!hasCoreWork && refresh.isEmpty()) return;
        if (!checkOrLog(season, () -> proQuotaAvailable(now))) return;
        if (catalogDue) attempt(season, () -> refreshCatalog(season));
        if (!fixtureIds.isEmpty()) attempt(season, () -> refreshFixtures(season, fixtureIds));
        if (standingsDue) attempt(season, () -> refreshStandings(season));
        if (leaderboardsDue) attempt(season, () -> refreshNextLeaderboard(season));
        if (roundCalendarDue) attempt(season, () -> refreshRoundCalendar(season));
        if (teamProfilesDue || (catalogDue && store.teamProfilesDue(season, Instant.now()))) {
            attempt(season, () -> refreshTeamProfiles(season));
        }
        // A catalog import can change kickoff or participants. Select dependent work afterwards.
        var nowAfterCore = Instant.now();
        if (hasCoreWork && !nowAfterCore.isBefore(resumeAt)) {
            refresh = nextOptionalRefresh(season, nowAfterCore);
        }
        refresh.ifPresent(operation -> attempt(season, operation));
    }

    private Optional<Runnable> nextOptionalRefresh(Season season, Instant now) {
        return store.nextFixtureHalfStatistics(season, now)
                .<Runnable>map(fixture -> () -> refreshFixtureHalves(season, fixture))
                .or(() -> previewSchedule.next(season, now).map(work -> () -> refreshPreview(season, work)))
                .or(() -> venueSchedule.next(season.id(), now).map(venue -> () -> refreshVenue(venue)))
                .or(() -> store.nextTeamPlayers(season, now).map(club -> () -> refreshTeamPlayers(season, club)))
                .or(() -> store.nextTeamSquad(season, now).map(club -> () -> refreshTeamSquad(season, club)))
                .or(() -> coachSchedule.nextClub(season.id(), now).map(team -> () -> refreshCoaches(season, team)))
                .or(() -> coachSchedule.nextCoach(season.id(), now).map(coach -> () -> refreshTrophies(coach)))
                .or(() -> playerBatches.next(Dataset.TROPHIES, season.id(), now)
                        .map(ids -> () -> refreshPlayerBatch(season, Dataset.TROPHIES, ids)))
                .or(() -> playerBatches.next(Dataset.ABSENCES, season.id(), now)
                        .map(ids -> () -> refreshPlayerBatch(season, Dataset.ABSENCES, ids)))
                .or(() -> performanceSchedule.nextPerformance(season, now)
                        .map(player -> () -> refreshPlayerPerformance(season, player)))
                .or(() -> performanceSchedule.nextSeasons(season, now)
                        .map(player -> () -> refreshPlayerStatisticsSeasons(season, player)))
                .or(() -> careerSchedule.next(season.id(), now).map(player -> () -> refreshPlayerCareer(season, player)));
    }

    private void refreshPreview(Season season, Work work) {
        var capturedAt = Instant.now();
        request(work.kind(), () -> previewSchedule.noteAttempt(season.id(), work, capturedAt),
                () -> switch (work) {
                case HeadToHead pair -> client.fetchHeadToHead(pair.first(), pair.second());
                case TeamForm form -> client.fetchTeamStatistics(season.leagueId(), season.year(), form.team());
                case RecentTeamMatches recent -> client.fetchRecentTeamMatches(recent.team());
                case TeamLeaguePosition club -> client.fetchTeamStandings(club.team(), season.year());
                case ModelForecast forecast -> client.fetchFixtureForecast(forecast.fixture());
                case Injuries injuries -> injuries.fixtures().size() == 1
                        ? client.fetchFixtureInjuries(injuries.fixtures().getFirst())
                        : client.fetchFixtureInjuries(injuries.fixtures());
            }).ifPresent(payload -> {
            switch (work) {
                case HeadToHead pair -> previews.importHeadToHead(pair.first(), pair.second(), capturedAt, payload);
                case TeamForm form -> previews.importTeamStatistics(
                        season.id(), season.leagueId(), season.year(), form.team(), capturedAt, payload);
                case RecentTeamMatches recent -> previews.importRecentTeamMatches(
                        season.id(), recent.team(), capturedAt, payload);
                case TeamLeaguePosition club -> previews.importLeaguePosition(
                        season.id(), season.year(), club.team(), capturedAt, payload);
                case Injuries injuries -> previews.importInjuries(injuries.fixtures(), capturedAt, payload);
                case ModelForecast forecast -> previews.importForecast(season.id(), forecast, Instant.now(), payload);
            }
        });
    }

    private void attempt(Season season, Runnable operation) {
        if (Instant.now().isBefore(resumeAt)) return;
        checkOrLog(season, () -> {
            operation.run();
            return true;
        });
    }

    private boolean checkOrLog(Season season, Supplier<Boolean> operation) {
        currentRequest = null;
        try {
            return operation.get();
        } catch (ApiFootballException failure) {
            if (Integer.valueOf(429).equals(failure.httpStatus()) || quotaLow(failure.quota())) {
                resumeAt = Instant.now().plus(Duration.ofMinutes(5));
                accountCheckAt = resumeAt;
            } else if (failure.kind() == ApiFootballException.Kind.TRANSPORT_ERROR) {
                resumeAt = Instant.now().plus(Duration.ofMinutes(2));
            }
            LOG.warn("API-Football Pro cycle for league {} season {} will retry ({})",
                    season.leagueId(), season.year(), failure.kind());
        } catch (RuntimeException failure) {
            var operationName = currentRequest == null ? "sync" : currentRequest.name().toLowerCase(Locale.ROOT);
            client.recordImportError(operationName);
            LOG.warn("API-Football Pro {} for league {} season {} could not be imported ({})",
                    operationName, season.leagueId(), season.year(), FailureSummary.of(failure));
        }
        return false;
    }

    private boolean proQuotaAvailable(Instant now) {
        if (!now.isBefore(accountCheckAt)) {
            accountCheckAt = now.plus(Duration.ofMinutes(2));
            accountAllowsProSync = false;
            var account = client.accountUsage();
            accountCheckAt = now.plus(Duration.ofMinutes(15));
            accountAllowsProSync = account.active() && account.dailyLimit() >= MINIMUM_PLAN_QUOTA
                    && account.dailyLimit() - account.used() > RESERVED_PROVIDER_QUOTA;
            if (!accountAllowsProSync) {
                LOG.info("API-Football Pro synchronization requires an active plan with enough daily quota.");
            }
        }
        return accountAllowsProSync;
    }

    private void refreshFixtures(Season season, List<Long> fixtureIds) {
        var capturedAt = Instant.now();
        request(RequestKind.FIXTURE_DETAILS, () -> fixtureIds.size() == 1
                ? client.fetchFixtureDetails(fixtureIds.getFirst()) : client.fetchFixtureDetails(fixtureIds))
                .ifPresent(payload -> matches.refresh(season, fixtureIds, capturedAt, payload, client));
    }

    private void refreshFixtureHalves(Season season, FixtureReference fixture) {
        var capturedAt = Instant.now();
        request(RequestKind.FIXTURE_HALF_STATISTICS,
                () -> store.claimFixtureHalfStatistics(season.id(), fixture.id(), capturedAt),
                () -> client.fetchFixtureHalfStatistics(fixture.providerId()))
                .ifPresent(payload -> fixtureStatistics.importHalves(fixture.providerId(), capturedAt, payload, json));
    }

    private void refreshCatalog(Season season) {
        var capturedAt = Instant.now();
        var league = request(RequestKind.LEAGUES, () -> client.fetchLeagues(season.leagueId(), season.year()));
        if (league.isEmpty()) return;
        var metadata = snapshot(Endpoint.LEAGUES, season, capturedAt, league.orElseThrow());
        request(RequestKind.FIXTURES, () -> client.fetchFixtures(season.leagueId(), season.year())).ifPresent(fixtures -> {
            var result = catalog.importSnapshots(metadata, snapshot(Endpoint.FIXTURES, season, capturedAt, fixtures));
            for (int i = 0; i < result.skipped(); i++) client.recordImportError(ApiFootballCatalogImporter.SKIPPED_FIXTURES);
        });
    }

    private void refreshStandings(Season season) {
        var capturedAt = Instant.now();
        request(RequestKind.STANDINGS, () -> client.fetchStandings(season.leagueId(), season.year()))
                .ifPresent(payload -> standings.importSnapshot(snapshot(Endpoint.STANDINGS, season, capturedAt, payload)));
    }

    private void refreshTeamProfiles(Season season) {
        var capturedAt = Instant.now();
        request(RequestKind.TEAM_PROFILES, () -> client.fetchTeams(season.leagueId(), season.year()))
                .ifPresent(payload -> teamProfiles.importProfiles(
                        season.id(), season.leagueId(), season.year(), capturedAt, payload));
    }

    private void refreshRoundCalendar(Season season) {
        var capturedAt = Instant.now();
        request(RequestKind.ROUND_CALENDAR, () -> client.fetchFixtureRounds(season.leagueId(), season.year()))
                .ifPresent(payload -> roundCalendar.importCalendar(season, capturedAt, payload));
    }

    private void refreshVenue(long venueId) {
        var capturedAt = Instant.now();
        request(RequestKind.VENUES, () -> venueSchedule.claim(venueId, capturedAt), () -> client.fetchVenue(venueId))
                .ifPresent(payload -> venues.importVenue(venueId, capturedAt, payload));
    }

    private void refreshTeamPlayers(Season season, Club club) {
        var capturedAt = Instant.now();
        teamPlayers.importPlayers(season.id(), season.leagueId(), season.year(), club.providerId(), capturedAt,
                page -> request(RequestKind.TEAM_PLAYERS,
                        () -> page != 1 || store.claimTeamPlayers(season.id(), club.id(), capturedAt),
                        () -> client.fetchSeasonTeamPlayers(season.leagueId(), season.year(), club.providerId(), page)));
    }

    private void refreshTeamSquad(Season season, Club club) {
        var capturedAt = Instant.now();
        request(RequestKind.TEAM_SQUADS, () -> store.claimTeamSquad(club.id(), capturedAt),
                () -> client.fetchTeamSquad(club.providerId()))
                .ifPresent(payload -> teamSquads.importSquad(season, club.providerId(), capturedAt, payload));
    }

    private void refreshCoaches(Season season, long teamId) {
        var capturedAt = Instant.now();
        request(RequestKind.COACH_PROFILES,
                () -> coachSchedule.claim(RequestKind.COACH_PROFILES, teamId, capturedAt),
                () -> client.fetchTeamCoaches(teamId))
                .ifPresent(payload -> coaches.importCoaches(
                        season.id(), season.leagueId(), season.year(), teamId, capturedAt, payload));
    }

    private void refreshTrophies(long coachId) {
        var capturedAt = Instant.now();
        request(RequestKind.COACH_TROPHIES,
                () -> coachSchedule.claim(RequestKind.COACH_TROPHIES, coachId, capturedAt),
                () -> client.fetchCoachTrophies(coachId))
                .ifPresent(payload -> coaches.importTrophies(coachId, capturedAt, payload));
    }

    private void refreshPlayerBatch(Season season, Dataset dataset, List<Long> candidates) {
        var capturedAt = Instant.now();
        var claimed = new ArrayList<Long>();
        request(dataset.kind(), () -> {
            claimed.addAll(playerBatches.claim(dataset, season.id(), candidates, capturedAt));
            return !claimed.isEmpty();
        }, () -> switch (dataset) {
            case TROPHIES -> client.fetchPlayerTrophies(claimed);
            case ABSENCES -> client.fetchPlayerAbsences(claimed);
        }).ifPresent(payload -> {
            switch (dataset) {
                case TROPHIES -> playerTrophies.importTrophies(season.id(), claimed, capturedAt, payload, client);
                case ABSENCES -> playerAbsences.importAbsences(season.id(), claimed, capturedAt, payload, client);
            }
        });
    }

    private void refreshPlayerCareer(Season season, Player player) {
        var capturedAt = Instant.now();
        if (player.profile()) {
            attempt(season, () -> request(RequestKind.PLAYER_PROFILES,
                    () -> careerSchedule.claim(RequestKind.PLAYER_PROFILES, player.id(), capturedAt),
                    () -> client.fetchPlayerProfile(player.id()))
                    .ifPresent(payload -> playerProfiles.importProfile(season.id(), player.id(), capturedAt, payload)));
        }
        if (player.teams()) {
            attempt(season, () -> request(RequestKind.PLAYER_CAREER_TEAMS,
                    () -> careerSchedule.claim(RequestKind.PLAYER_CAREER_TEAMS, player.id(), capturedAt),
                    () -> client.fetchPlayerCareerTeams(player.id()))
                    .ifPresent(payload -> careers.importTeams(season.id(), player.id(), capturedAt, payload)));
        }
        if (player.transfers()) {
            attempt(season, () -> request(RequestKind.PLAYER_TRANSFERS,
                    () -> careerSchedule.claim(RequestKind.PLAYER_TRANSFERS, player.id(), capturedAt),
                    () -> client.fetchPlayerTransfers(player.id()))
                    .ifPresent(payload -> careers.importTransfers(season.id(), player.id(), capturedAt, payload)));
        }
    }

    private void refreshPlayerStatisticsSeasons(Season season, long playerId) {
        var capturedAt = Instant.now();
        request(RequestKind.PLAYER_STATISTICS_SEASONS,
                () -> careerSchedule.claim(RequestKind.PLAYER_STATISTICS_SEASONS, playerId, capturedAt),
                () -> client.fetchPlayerStatisticsSeasons(playerId))
                .ifPresent(payload -> playerPerformance.importAvailableSeasons(season.id(), playerId, capturedAt, payload));
    }

    private void refreshPlayerPerformance(Season season, PlayerSeason player) {
        var capturedAt = Instant.now();
        request(RequestKind.PLAYER_HISTORICAL_STATISTICS,
                () -> performanceSchedule.claimPerformance(player, capturedAt),
                () -> client.fetchHistoricalPlayerStatistics(player.playerId(), season.leagueId(), player.year()))
                .ifPresent(payload -> playerPerformance.importPerformance(
                        season.id(), player.playerId(), season.leagueId(), player.year(), capturedAt, payload));
    }

    private void refreshNextLeaderboard(Season season) {
        for (var endpoint : Endpoint.playerLeaderboards()) {
            if (!season.coversLeaderboard(endpoint) || store.refreshedAfterMatchday(season, endpoint, Instant.now())) continue;
            var kind = switch (endpoint) {
                case TOP_SCORERS -> RequestKind.TOP_SCORERS;
                case TOP_ASSISTS -> RequestKind.TOP_ASSISTS;
                case TOP_YELLOW_CARDS -> RequestKind.TOP_YELLOW_CARDS;
                case TOP_RED_CARDS -> RequestKind.TOP_RED_CARDS;
                default -> throw new IllegalStateException("Unknown player leaderboard endpoint.");
            };
            var capturedAt = Instant.now();
            var payload = request(kind, () -> client.fetchPlayerLeaderboard(endpoint, season.leagueId(), season.year()));
            if (payload.isEmpty()) continue;
            var sample = snapshot(endpoint, season, capturedAt, payload.orElseThrow());
            var outcome = players.importSample(ApiFootballPlayerLeaderboardSample.decode(sample, json));
            if (outcome == ApiFootballPlayerLeaderboardImporter.Outcome.INCONSISTENT) {
                client.recordImportError(endpoint.path());
                LOG.warn("API-Football {} conflicts with the catalog for league {} season {}",
                        endpoint.path(), season.leagueId(), season.year());
            }
            return;
        }
    }

    private Optional<ApiFootballPayload> request(RequestKind kind, Supplier<ApiFootballPayload> fetch) {
        return request(kind, () -> true, fetch);
    }

    private Optional<ApiFootballPayload> request(RequestKind kind, BooleanSupplier beforeFetch,
            Supplier<ApiFootballPayload> fetch) {
        currentRequest = kind;
        var now = Instant.now();
        if (now.isBefore(resumeAt) || !store.reserve(kind, now) || !beforeFetch.getAsBoolean()) {
            return Optional.empty();
        }
        var payload = fetch.get();
        if (quotaLow(payload.quota())) {
            resumeAt = Instant.now().plus(Duration.ofMinutes(5));
            accountCheckAt = resumeAt;
        }
        return Optional.of(payload);
    }

    private ApiFootballSnapshot snapshot(Endpoint endpoint, Season season, Instant capturedAt, ApiFootballPayload payload) {
        return new ApiFootballSnapshot(endpoint, season.leagueId(), season.year(), capturedAt, json.readTree(payload.json()));
    }

    private static boolean quotaLow(ApiFootballResponse.Quota quota) {
        return quota != null && ((quota.dailyRemaining() != null && quota.dailyRemaining() <= RESERVED_PROVIDER_QUOTA)
                || Integer.valueOf(0).equals(quota.minuteRemaining()));
    }
}

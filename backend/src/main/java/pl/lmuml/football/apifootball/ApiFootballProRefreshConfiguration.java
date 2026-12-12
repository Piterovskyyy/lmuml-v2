package pl.lmuml.football.apifootball;

import javax.sql.DataSource;

import org.springframework.boot.autoconfigure.condition.ConditionalOnNotWebApplication;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.transaction.PlatformTransactionManager;
import tools.jackson.databind.json.JsonMapper;

@Configuration(proxyBeanMethods = false)
@Profile("api-football-pro-sync & !migration")
@ConditionalOnNotWebApplication
@EnableScheduling
class ApiFootballProRefreshConfiguration {

    @Bean
    ApiFootballProRefreshWorker apiFootballProRefreshWorker(DataSource dataSource,
            PlatformTransactionManager transactions, ApiFootballClient client, JsonMapper json) {
        return new ApiFootballProRefreshWorker(new ApiFootballProRefreshStore(dataSource), client, json,
                new ApiFootballCatalogImporter(dataSource, transactions, json),
                new ApiFootballFixtureRoundCalendarImporter(dataSource, json),
                new ApiFootballProFixtureImporter(dataSource, transactions, json),
                new ApiFootballFixtureStatisticsImporter(dataSource, transactions),
                new ApiFootballStandingsImporter(dataSource, transactions, json),
                new ApiFootballPlayerLeaderboardImporter(dataSource, transactions, json),
                new ApiFootballProPreviewSchedule(dataSource),
                new ApiFootballMatchPreviewImporter(dataSource, transactions, json),
                new ApiFootballTeamProfileImporter(dataSource, json),
                new ApiFootballSeasonTeamPlayersImporter(dataSource, transactions, json),
                new ApiFootballTeamSquadImporter(dataSource, transactions, json),
                new ApiFootballProCoachSchedule(dataSource),
                new ApiFootballCoachImporter(dataSource, json),
                new ApiFootballProPlayerCareerSchedule(dataSource),
                new ApiFootballPlayerCareerImporter(dataSource, json),
                new ApiFootballPlayerProfileImporter(dataSource, json),
                new ApiFootballPlayerPerformanceSchedule(dataSource),
                new ApiFootballPlayerPerformanceImporter(dataSource, json),
                new ApiFootballProPlayerBatchSchedule(dataSource),
                new ApiFootballPlayerTrophyImporter(dataSource, json),
                new ApiFootballPlayerAbsenceImporter(dataSource, json),
                new ApiFootballProVenueSchedule(dataSource),
                new ApiFootballVenueImporter(dataSource, json));
    }
}

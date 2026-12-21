package pl.lmuml.football.apifootball;

import org.junit.jupiter.api.Test;
import pl.lmuml.football.apifootball.ApiFootballClient.AccountUsage;

import static org.assertj.core.api.Assertions.assertThat;
import static pl.lmuml.football.apifootball.ApiFootballArchiveConfiguration.allowedCalls;

class ApiFootballArchiveConfigurationTest {
    @Test
    void appliesOperatorCapAndReservesSpaceForStatusAndTwentyOtherCalls() {
        assertThat(allowedCalls(new AccountUsage(true, 3, 100), 100)).isEqualTo(76);
        assertThat(allowedCalls(new AccountUsage(true, 79, 100), 5)).isZero();
        assertThat(allowedCalls(new AccountUsage(true, 105, 100), 5)).isZero();
        assertThat(allowedCalls(new AccountUsage(false, 0, 100), 100)).isZero();
        assertThat(allowedCalls(new AccountUsage(true, 300, 7500), 7)).isEqualTo(7);
    }
}

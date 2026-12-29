package pl.lmuml;

import com.zaxxer.hikari.HikariDataSource;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.boot.autoconfigure.AutoConfigurations;
import org.springframework.boot.jdbc.autoconfigure.DataSourceAutoConfiguration;
import org.springframework.boot.test.context.ConfigDataApplicationContextInitializer;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;

import static org.assertj.core.api.Assertions.assertThat;

class DatabaseConnectionLimitsTest {

    @ParameterizedTest
    @CsvSource({
            "default, 30, -c lock_timeout=2s",
            "migration, 0, -c lock_timeout=0",
            "api-football-import, 30, -c lock_timeout=0",
            "api-football-manual-sync, 30, -c lock_timeout=0 -c idle_in_transaction_session_timeout=30s",
            "api-football-pro-sync, 30, -c lock_timeout=0 -c idle_in_transaction_session_timeout=30s"
    })
    void everyProcessLimitsItsDatabaseConnections(String profile, String socketTimeout, String options) {
        new ApplicationContextRunner()
                .withInitializer(new ConfigDataApplicationContextInitializer())
                .withConfiguration(AutoConfigurations.of(DataSourceAutoConfiguration.class))
                .withPropertyValues("spring.profiles.active=" + profile,
                        "spring.datasource.url=jdbc:postgresql://localhost/unused")
                .run(context -> {
                    var limits = context.getBean(HikariDataSource.class).getDataSourceProperties();
                    assertThat(limits.getProperty("socketTimeout")).isEqualTo(socketTimeout);
                    assertThat(limits.getProperty("options")).isEqualTo(options);
                });
    }
}

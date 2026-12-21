package pl.lmuml.football.apifootball;

import java.net.http.HttpClient;
import java.time.Duration;
import javax.sql.DataSource;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.core.env.Environment;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.json.JsonMapper;

@Configuration(proxyBeanMethods = false)
@Profile("!migration")
@ConditionalOnProperty(prefix = "lmuml.api-football", name = "enabled", havingValue = "true")
class ApiFootballConfiguration {

    @Bean(destroyMethod = "close")
    HttpClient apiFootballTransport() {
        return HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(3))
                .followRedirects(HttpClient.Redirect.NEVER)
                .build();
    }

    @Bean
    @Profile("api-football-manual-sync | api-football-pro-sync | api-football-archive")
    FootballRequestJournal requestJournal(DataSource source, Environment environment) {
        return new FootballRequestJournal(source, environment.matchesProfiles("api-football-pro-sync"));
    }

    @Bean
    ApiFootballClient apiFootballClient(RestClient.Builder builder, JsonMapper json,
                                       ObjectProvider<FootballRequestJournal> journal,
                                       HttpClient apiFootballTransport,
                                       @Value("${lmuml.api-football.api-key:}") String apiKey) {
        if (apiKey.isEmpty() || apiKey.length() > 512
                || apiKey.chars().anyMatch(character -> character < 0x21 || character > 0x7e)) {
            throw new IllegalArgumentException("API-Football requires a valid local API key when enabled.");
        }
        RestClient http = builder
                .baseUrl("https://v3.football.api-sports.io")
                .requestFactory(requestFactory(apiFootballTransport, Duration.ofSeconds(10)))
                .defaultHeader("x-apisports-key", apiKey)
                .defaultHeader("Accept", MediaType.APPLICATION_JSON_VALUE)
                .build();
        return new ApiFootballClient(http, json, journal.getIfAvailable());
    }

    static JdkClientHttpRequestFactory requestFactory(HttpClient transport, Duration readTimeout) {
        JdkClientHttpRequestFactory factory = new JdkClientHttpRequestFactory(transport);
        factory.setReadTimeout(readTimeout);
        return factory;
    }
}

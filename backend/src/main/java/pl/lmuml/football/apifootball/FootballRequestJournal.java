package pl.lmuml.football.apifootball;

import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.LinkedHashSet;
import java.util.Set;
import java.util.function.Supplier;
import java.util.function.UnaryOperator;
import javax.sql.DataSource;

import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.util.UriBuilder;
import org.springframework.web.util.UriComponentsBuilder;
import pl.lmuml.football.apifootball.ApiFootballResponse.Quota;

/** Worker-local retry detection. Request parameters never leave this process. */
final class FootballRequestJournal {
    private final JdbcClient jdbc;
    private final String source;
    private final Set<String> failed = new LinkedHashSet<>();
    private LocalDate cleaned;

    FootballRequestJournal(DataSource dataSource, boolean automatic) {
        jdbc = JdbcClient.create(dataSource);
        source = automatic ? "PRO" : "MANUAL";
    }

    ApiFootballPayload track(String endpoint, UnaryOperator<UriBuilder> parameters,
                             Supplier<ApiFootballPayload> fetch) {
        var key = parameters.apply(UriComponentsBuilder.fromPath(endpoint)).build().toString();
        boolean retry = "PRO".equals(source) && failed.remove(key);
        try {
            var result = fetch.get();
            record(endpoint, "OK", 200, retry, quota(endpoint, result));
            return result;
        } catch (ApiFootballException failure) {
            if ("PRO".equals(source)) {
                if (failed.size() >= 500) failed.remove(failed.iterator().next());
                failed.add(key);
            }
            record(endpoint, failure.kind().name(), failure.httpStatus(), retry, failure.quota());
            throw failure;
        }
    }

    private static Quota quota(String endpoint, ApiFootballPayload result) {
        if ("status".equals(endpoint)) {
            var requests = result.envelope().response().path("requests");
            var limit = requests.path("limit_day");
            var used = requests.path("current");
            if (limit.isInt() && used.isInt() && used.asInt() >= 0 && limit.asInt() >= used.asInt()) {
                return new Quota(limit.asInt(), limit.asInt() - used.asInt(), null, null);
            }
        }
        return result.quota();
    }

    void importError(String operation) {
        record(operation, "IMPORT_ERROR", null, false, null);
    }

    private void record(String endpoint, String outcome, Integer status, boolean retry, Quota quota) {
        boolean valid = quota != null && quota.dailyLimit() != null && quota.dailyLimit() > 0
                && quota.dailyRemaining() != null && quota.dailyRemaining() <= quota.dailyLimit();
        try {
            jdbc.sql("""
                    INSERT INTO lmuml.football_request_log
                        (source, endpoint, outcome, http_status, retry, daily_limit, daily_remaining)
                    VALUES (:source, :endpoint, :outcome, :status, :retry, :max, :remaining)
                    """).param("source", source).param("endpoint", endpoint).param("outcome", outcome)
                    .param("status", status).param("retry", retry).param("max", valid ? quota.dailyLimit() : null)
                    .param("remaining", valid ? quota.dailyRemaining() : null).update();
            var day = LocalDate.now(ZoneOffset.UTC);
            if (!day.equals(cleaned)) {
                jdbc.sql("DELETE FROM lmuml.football_request_log WHERE observed_at < now() - interval '30 days'")
                        .update();
                cleaned = day;
            }
        } catch (org.springframework.dao.DataAccessException unavailable) {
            LoggerFactory.getLogger(getClass()).warn("Could not save API-Football request metrics.");
        }
    }
}

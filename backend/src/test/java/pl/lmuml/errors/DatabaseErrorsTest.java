package pl.lmuml.errors;

import java.sql.SQLException;
import java.util.stream.Stream;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.QueryTimeoutException;
import org.springframework.jdbc.UncategorizedSQLException;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.CannotCreateTransactionException;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.params.provider.Arguments.arguments;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@ExtendWith(OutputCaptureExtension.class)
class DatabaseErrorsTest {

    private static final String SECRET = "Key (email)=(gracz@example.test) already exists";

    static Stream<Arguments> failures() {
        return Stream.of(
                arguments(new DataAccessResourceFailureException(SECRET), 503, "WARN"),
                arguments(new QueryTimeoutException(SECRET), 503, "WARN"),
                arguments(new CannotCreateTransactionException(SECRET), 503, "WARN"),
                arguments(sql("55P03"), 503, "WARN"),
                arguments(sql("42703"), 500, "ERROR"),
                arguments(new DataIntegrityViolationException(SECRET), 500, "ERROR"));
    }

    private static RuntimeException sql(String state) {
        return new UncategorizedSQLException("query", "SELECT 1", new SQLException(SECRET, state));
    }

    @ParameterizedTest
    @MethodSource("failures")
    void answersAndLogsWithoutTheMessageOrTheAddress(RuntimeException failure, int expected, String level,
            CapturedOutput output) throws Exception {
        MockMvcBuilders.standaloneSetup(new FailingController(failure)).setControllerAdvice(new DatabaseErrors()).build()
                .perform(get("/players/gracz-7"))
                .andExpect(status().is(expected)).andExpect(jsonPath("$.detail").isNotEmpty());

        assertThat(output.getAll()).contains(level, "GET /players/{player}", failure.getClass().getSimpleName())
                .doesNotContain("gracz@example.test", "gracz-7");
    }

    @Test
    void namesTheSqlStateAndThePlaceInOurCode() {
        assertThat(FailureSummary.of(sql("55P03")))
                .matches("UncategorizedSQLException, SQLState 55P03, at DatabaseErrorsTest:\\d+( < DatabaseErrorsTest:\\d+)*");
        assertThat(FailureSummary.of(new IllegalArgumentException(SECRET)))
                .matches("IllegalArgumentException, at DatabaseErrorsTest:\\d+");
    }

    // An inner class, because tests that scan the whole application would create a static one.
    @RestController
    private class FailingController {
        private final RuntimeException failure;

        FailingController(RuntimeException failure) {
            this.failure = failure;
        }

        @GetMapping("/players/{player}")
        String read(@PathVariable String player) {
            throw failure;
        }
    }
}

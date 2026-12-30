package pl.lmuml.errors;

import java.sql.SQLException;
import java.util.Arrays;
import java.util.List;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * What a log may say about a failure: its class, SQLState and place in our code. The message stays out,
 * because it can hold personal data, provider content or values from a database row.
 */
public final class FailureSummary {

    private static final String OWN_CODE = "pl.lmuml.";
    private static final int MAX_FRAMES = 3;

    private FailureSummary() {}

    public static String of(Throwable failure) {
        var summary = new StringBuilder(failure.getClass().getSimpleName());
        var sqlState = sqlState(failure);
        if (sqlState != null) summary.append(", SQLState ").append(sqlState);
        var frames = ownFrames(failure);
        if (!frames.isEmpty()) summary.append(", at ").append(String.join(" < ", frames));
        return summary.toString();
    }

    static String sqlState(Throwable failure) {
        return causes(failure).filter(SQLException.class::isInstance)
                .map(cause -> ((SQLException) cause).getSQLState())
                .filter(state -> state != null).findFirst().orElse(null);
    }

    // A failure passed on from another thread has our code only in the trace of its cause.
    private static List<String> ownFrames(Throwable failure) {
        return causes(failure).map(cause -> Arrays.stream(cause.getStackTrace())
                        .filter(frame -> frame.getClassName().startsWith(OWN_CODE) && frame.getLineNumber() > 0)
                        .limit(MAX_FRAMES)
                        .map(frame -> frame.getClassName().substring(frame.getClassName().lastIndexOf('.') + 1)
                                + ":" + frame.getLineNumber())
                        .collect(Collectors.toList()))
                .filter(frames -> !frames.isEmpty()).findFirst().orElse(List.of());
    }

    private static Stream<Throwable> causes(Throwable failure) {
        return Stream.iterate(failure, cause -> cause != null, Throwable::getCause).limit(10);
    }
}

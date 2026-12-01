package pl.lmuml.player;

import java.util.List;
import java.util.Optional;

final class PredictionScoring {

    static final List<String> SETTLED_STATUS_CODES = List.of("FT", "AET", "PEN");

    private PredictionScoring() {}

    static Optional<Settlement> settle(int predictedHome, int predictedAway, String status,
            Integer actualHome, Integer actualAway) {
        if (actualHome == null || actualAway == null || status == null || !SETTLED_STATUS_CODES.contains(status)) {
            return Optional.empty();
        }
        return Optional.of(settlement(predictedHome, predictedAway, actualHome, actualAway));
    }

    static long points(int predictedHome, int predictedAway, int actualHome, int actualAway) {
        return settlement(predictedHome, predictedAway, actualHome, actualAway).points();
    }

    static Optional<Long> provisionalPoints(int predictedHome, int predictedAway, String status,
            Integer liveHome, Integer liveAway, Integer regulationHome, Integer regulationAway) {
        return switch (status) {
            case "1H", "HT", "2H", "LIVE" -> pointsIfKnown(predictedHome, predictedAway, liveHome, liveAway);
            case "ET", "BT", "P" -> pointsIfKnown(predictedHome, predictedAway, regulationHome, regulationAway);
            case null, default -> Optional.empty();
        };
    }

    private static Optional<Long> pointsIfKnown(int predictedHome, int predictedAway,
            Integer actualHome, Integer actualAway) {
        return actualHome == null || actualAway == null
                ? Optional.empty()
                : Optional.of(points(predictedHome, predictedAway, actualHome, actualAway));
    }

    private static Settlement settlement(int predictedHome, int predictedAway, int actualHome, int actualAway) {
        boolean correctOutcome = Integer.compare(predictedHome, predictedAway)
                == Integer.compare(actualHome, actualAway);
        boolean exactScore = predictedHome == actualHome && predictedAway == actualAway;
        int base = correctOutcome ? 10 : 5;
        long goalError = Math.abs((long) predictedHome - actualHome) + Math.abs((long) predictedAway - actualAway);
        return new Settlement(base - goalError, exactScore, correctOutcome);
    }

    record Settlement(long points, boolean exactScore, boolean correctOutcome) {}
}

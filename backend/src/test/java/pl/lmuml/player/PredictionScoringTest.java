package pl.lmuml.player;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvFileSource;
import org.junit.jupiter.params.provider.CsvSource;

import static org.assertj.core.api.Assertions.assertThat;

class PredictionScoringTest {

    // The web client checks its own copy of the rule against the same file.
    @ParameterizedTest
    @CsvFileSource(resources = "/scoring-examples.csv", numLinesToSkip = 1)
    void appliesTheLegacyPointsRule(int predictedHome, int predictedAway, int actualHome, int actualAway,
            long expected) {
        assertThat(PredictionScoring.points(predictedHome, predictedAway, actualHome, actualAway)).isEqualTo(expected);
    }

    @ParameterizedTest
    @CsvSource({"1H", "HT", "2H"})
    void appliesTheSamePointsRuleAfterOneGoalInRegulation(String status) {
        assertThat(PredictionScoring.provisionalPoints(2, 1, status, 1, 1, null, null)).contains(4L);
        assertThat(PredictionScoring.nextGoal(2, 1, status, 1, 1))
                .contains(new PredictionScoring.NextGoal(1, 1, 10, 3));
    }

    @ParameterizedTest
    @CsvSource(value = {
        "1H, ?, 0", "2H, 0, ?", "NS, 0, 0", "LIVE, 0, 0", "ET, 0, 0", "BT, 0, 0",
        "P, 0, 0", "FT, 0, 0", "AET, 0, 0", "PEN, 0, 0", "SUSP, 0, 0", "?, 0, 0"
    }, nullValues = "?")
    void requiresAKnownScoreAndARegulationPhase(String status, Integer liveHome, Integer liveAway) {
        assertThat(PredictionScoring.nextGoal(1, 0, status, liveHome, liveAway)).isEmpty();
    }
}

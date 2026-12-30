package pl.lmuml.football.apifootball;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;

class ApiFootballRoundNameTest {

    @ParameterizedTest
    @CsvSource(delimiter = '|', ignoreLeadingAndTrailingWhitespace = false, value = {
            "league stage - 3|League Stage - 3",
            " LEAGUE STAGE - 8 |League Stage - 8",
            "Knockout round play-offs|Knockout Round Play-offs",
            "Round Of 16|Round of 16",
            "Quarter-Finals|Quarter-finals",
            "Semi-finals |Semi-finals",
            "\tSEMI-FINALS|Semi-finals",
            "FINAL|Final",
    })
    void usesOneSpellingForKnownRounds(String provided, String expected) {
        assertThat(ApiFootballRoundName.normalize(provided)).isEqualTo(expected);
    }

    @ParameterizedTest
    @ValueSource(strings = {"1st Qualifying Round", "play-offs", "Finals", "3rd Place Final", "8th Finals",
            "Semi Finals", "Round of  16", "League Stage", "League Stage - 3a", "Preliminary round - Final"})
    void leavesOtherNamesUnchanged(String provided) {
        assertThat(ApiFootballRoundName.normalize(" " + provided)).isEqualTo(provided);
    }

    @Test
    void treatsABlankNameAsMissing() {
        assertThat(ApiFootballRoundName.normalize(null)).isNull();
        assertThat(ApiFootballRoundName.normalize("  ")).isNull();
    }
}

package pl.lmuml.bettingrounds;

import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import pl.lmuml.bettingrounds.AdminRoundModels.Match;

import static org.assertj.core.api.Assertions.assertThat;

class FixtureGroupsTest {

    private static final String FIRST_LEGS = "semi-final:first-leg";
    private static final String SECOND_LEGS = "semi-final:second-leg";
    private static final String ROUND_OF_16 = "Round of 16";
    private static final String MATCHDAY_7 = "round:League Stage - 7";

    @Test
    void replacesACancelledMatchThatIsInNoRound() {
        var season = semifinals();
        var replacement = season.reschedule(season.fixtures.getFirst(), "2027-04-28T19:00:00Z");
        assertThat(ids(season, FIRST_LEGS)).hasSize(2).contains(replacement.match().id());
        assertThat(ids(season, SECOND_LEGS)).hasSize(2);

        var league = new SeasonSchedule("2027-01-10T12:00:00Z").league(7, "2027-01-19T20:00:00Z");
        var moved = league.reschedule(league.fixtures.getFirst(), "2027-01-20T20:00:00Z");
        assertThat(ids(league, "round:League Stage - 7")).hasSize(18).contains(moved.match().id());
    }

    @Test
    void keepsACancelledMatchWithoutAReplacement() {
        var season = semifinals();
        var cancelled = season.fixtures.getFirst();
        season.cancel(cancelled);
        assertThat(ids(season, FIRST_LEGS)).hasSize(2).contains(cancelled.match().id());
    }

    @Test
    void keepsTheCancelledMatchOfAPublishedRoundAndStillOffersTheSecondLegs() {
        var season = semifinals().published(8, FIRST_LEGS);
        var cancelled = season.fixtures.getFirst();
        season.reschedule(cancelled, "2027-04-28T19:00:00Z");
        assertThat(ids(season, FIRST_LEGS)).hasSize(2).contains(cancelled.match().id());
        assertThat(season.proposal().groupKeys()).containsExactly(SECOND_LEGS);
    }

    @Test
    void asksToRebuildADraftWithACancelledMatchThatHasAReplacement() {
        var season = semifinals().draft(8, FIRST_LEGS);
        season.reschedule(season.fixtures.getFirst(), "2027-04-28T19:00:00Z");
        assertThat(season.proposal().draftId()).isNotNull();
        assertThat(season.proposal().obstacle()).contains("Usuń szkic");
    }

    @Test
    void usesTheNewFinalInsteadOfTheCancelledOne() {
        var season = semifinals();
        var cancelled = season.match("Final", 0, 2, "2027-06-05T19:00:00Z", "CANC");
        var replacement = season.match("Final", 2, 0, "2027-06-06T19:00:00Z", "NS");
        assertThat(ids(season, "final")).containsExactly(replacement.match().id()).doesNotContain(cancelled.match().id());
        assertThat(FixtureGroups.confirmedFinal(season.current())).isEqualTo(replacement.match());

        var other = season.match("Final", 0, 3, "2027-06-06T19:00:00Z", "NS");
        assertThat(FixtureGroups.confirmedFinal(season.current())).as("two different finals stay ambiguous").isNull();
        season.cancel(other);
        assertThat(FixtureGroups.confirmedFinal(season.current())).as("a season has one final").isEqualTo(replacement.match());
        season.fixtures.removeLast();
        season.dropFromSchedule(season.match("Final", 0, 3, "2027-06-06T19:00:00Z", "NS"));
        assertThat(FixtureGroups.confirmedFinal(season.current())).isEqualTo(replacement.match());
    }

    @Test
    void offersACompleteStageDespiteMatchesTheProviderLeftBehind() {
        var season = roundOf16();
        season.dropFromSchedule(season.match(ROUND_OF_16, 0, 17, "2027-03-09T20:00:00Z", "NS"));
        season.dropFromSchedule(season.match(ROUND_OF_16, 20, 21, "2027-03-09T20:00:00Z", "NS"));
        season.match(ROUND_OF_16, 0, 19, "2027-03-09T20:00:00Z", "CANC");
        season.match(ROUND_OF_16, 2, 3, "2027-03-02T20:00:00Z", "PST");
        assertThat(ids(season, "round-of-16:first-leg")).hasSize(8);
        assertThat(ids(season, "round-of-16:second-leg")).hasSize(8);
        assertThat(season.group("round-of-16:first-leg").warning()).isNull();
        assertThat(season.problems()).isEmpty();
    }

    @Test
    void offersTheSecondLegsWhenAMatchOfThePublishedFirstLegsGetsANewNumber() {
        var season = roundOf16().published(5, "round-of-16:first-leg");
        season.reschedule(season.fixtures.getFirst(), "2027-03-10T20:00:00Z");
        season.change(season.fixtures.getFirst(), "PST", true);
        assertThat(ids(season, "round-of-16:second-leg")).hasSize(8);
        assertThat(season.proposal().groupKeys()).containsExactly("round-of-16:second-leg");

        var corrected = roundOf16().published(5, "round-of-16:first-leg");
        corrected.fixtures.stream().filter(fixture -> fixture.homeTeamId().equals(corrected.fixtures.getFirst().homeTeamId())
                || fixture.awayTeamId().equals(corrected.fixtures.getFirst().homeTeamId())).toList()
                .forEach(corrected::dropFromSchedule);
        corrected.pairs(ROUND_OF_16, 10, 1, "2027-03-09T20:00:00Z", "2027-03-16T20:00:00Z");
        assertThat(ids(corrected, "round-of-16:second-leg")).as("the draw was corrected").hasSize(8);
    }

    @Test
    void keepsAndNamesAMatchThatNothingReplaced() {
        var season = roundOf16();
        season.dropFromSchedule(season.fixtures.getFirst());
        assertThat(ids(season, "round-of-16:first-leg")).hasSize(8);
        assertThat(season.group("round-of-16:first-leg").warning()).startsWith("Ostatni terminarz nie zawiera: Klub 0 – Klub 1.");
        assertThat(season.group("round-of-16:second-leg").warning()).isNull();

        var league = new SeasonSchedule("2027-01-10T12:00:00Z").league(7, "2027-01-19T20:00:00Z")
                .league(8, "2027-01-27T20:00:00Z");
        var skipped = league.fixtures.getFirst();
        league.dropFromSchedule(skipped);
        assertThat(ids(league, MATCHDAY_7)).hasSize(18);
        assertThat(league.group(MATCHDAY_7).warning()).startsWith("Ostatni terminarz nie zawiera: "
                + skipped.match().homeTeam() + " – " + skipped.match().awayTeam() + ".");
        league.draft(4, MATCHDAY_7);
        assertThat(league.group(MATCHDAY_7).warning()).isNotNull();
        league.rounds.clear();
        league.saved.clear();

        var other = league.match("League Stage - 7", 0, 40, "2027-01-19T20:00:00Z", "NS");
        assertThat(ids(league, MATCHDAY_7)).as("its team plays someone else").hasSize(18)
                .contains(other.match().id()).doesNotContain(skipped.match().id());
        assertThat(league.group(MATCHDAY_7).warning()).startsWith("Bez meczu w tej kolejce: " + skipped.match().awayTeam() + ".");
    }

    @Test
    void trustsTheLastScheduleMoreThanAnOldEntryOfTheSameMatch() {
        var league = new SeasonSchedule("2027-01-10T12:00:00Z").league(7, "2027-01-19T20:00:00Z");
        var listed = league.reschedule(league.fixtures.getFirst(), "2027-01-20T20:00:00Z");
        league.change(league.fixtures.getFirst(), "NS", false);
        league.cancel(listed);
        assertThat(ids(league, MATCHDAY_7)).hasSize(18).contains(listed.match().id());
    }

    private static SeasonSchedule roundOf16() {
        return new SeasonSchedule("2027-03-01T12:00:00Z")
                .pairs(ROUND_OF_16, 0, 8, "2027-03-09T20:00:00Z", "2027-03-16T20:00:00Z");
    }

    private static SeasonSchedule semifinals() {
        return new SeasonSchedule("2027-04-20T12:00:00Z")
                .pairs("Semi-finals", 0, 2, "2027-04-27T19:00:00Z", "2027-05-04T19:00:00Z");
    }

    private static List<UUID> ids(SeasonSchedule season, String key) {
        return season.group(key).matches().stream().map(Match::id).toList();
    }
}

package pl.lmuml.bettingrounds;

import org.junit.jupiter.api.Test;
import pl.lmuml.bettingrounds.AdminRoundModels.Problem;

import static org.assertj.core.api.Assertions.assertThat;

class RoundProblemsTest {

    private static final String MATCHDAY_7 = "round:League Stage - 7";
    private static final String MATCHDAY_8 = "round:League Stage - 8";

    @Test
    void saysNothingAboutACompleteScheduleAndSkippedQualifiers() {
        var season = new SeasonSchedule("2026-08-15T12:00:00Z").league(1, "2026-09-16T19:00:00Z");
        season.match("Preliminary Round", 40, 41, "2026-08-18T19:00:00Z", "NS");
        season.match("3rd Qualifying Round", 40, 41, "2026-08-19T19:00:00Z", "NS");
        season.match("Play-offs", 40, 41, "2026-08-20T19:00:00Z", "NS");
        assertThat(season.problems("2026-08-15T04:00:00Z")).isEmpty();
        assertThat(season.group("round:League Stage - 1").warning()).isNull();
    }

    @Test
    void namesTheTeamsMissingFromALeagueRoundOrPlayingTwice() {
        var season = new SeasonSchedule("2027-01-10T12:00:00Z")
                .league(7, "2027-01-19T20:00:00Z").league(8, "2027-01-27T20:00:00Z");
        var moved = season.fixtures.removeFirst();
        assertThat(season.group(MATCHDAY_7).warning()).isEqualTo("Bez meczu w tej kolejce: "
                + moved.match().homeTeam() + ", " + moved.match().awayTeam() + ".");
        assertThat(season.group(MATCHDAY_8).warning()).isNull();
        assertThat(season.proposal().obstacle()).as("a warning, not a block").isNull();

        season.match("League Stage - 8", 0, 1, "2027-01-27T20:00:00Z", "NS");
        assertThat(season.group(MATCHDAY_8).warning()).isEqualTo("Więcej niż jeden mecz: Klub 0, Klub 1.");
        season.draft(4, MATCHDAY_8);
        assertThat(season.group(MATCHDAY_8).warning()).contains("Klub 0");
    }

    @Test
    void shortensALongListOfTeams() {
        var season = new SeasonSchedule("2027-01-10T12:00:00Z").league(7, "2027-01-19T20:00:00Z");
        season.match("League Stage - 8", 0, 1, "2027-01-27T20:00:00Z", "NS");
        assertThat(season.group(MATCHDAY_8).warning()).endsWith(" i jeszcze 28.");
    }

    @Test
    void explainsWhyAKnockoutStageHasNoBlocks() {
        var season = new SeasonSchedule("2027-04-01T12:00:00Z")
                .pairs("Semi-finals", 0, 1, "2027-04-27T19:00:00Z", "2027-05-04T19:00:00Z");
        season.match("Semi-finals", 2, 3, "2027-04-28T19:00:00Z", "NS");
        assertThat(season.problems()).containsExactly(new Problem("Półfinały: tych meczów nie można jeszcze dodać do rundy. "
                + "Klub 2 – Klub 3: brakuje drugiego meczu.", false));
        season.at("2027-04-23T12:00:00Z");
        assertThat(season.problems()).singleElement().matches(Problem::urgent);

        var second = season.match("Semi-finals", 2, 3, "2027-05-05T19:00:00Z", "NS");
        assertThat(only(season)).endsWith("w obu meczach gospodarzem jest Klub 2.");
        season.fixtures.remove(second);
        season.match("Semi-finals", 3, 2, null, "TBD");
        assertThat(only(season)).endsWith("brakuje terminu meczu.");
        season.match("Semi-finals", 3, 2, "2027-05-05T19:00:00Z", "NS");
        assertThat(only(season)).endsWith("meczów w terminarzu jest 3 zamiast 2.");
        season.pairs("Semi-finals", 2, 1, "2027-04-27T19:00:00Z", "2027-05-04T19:00:00Z");
        assertThat(only(season)).contains("Par w terminarzu: 3 zamiast 2.");
        season.at("2027-05-06T12:00:00Z").fixtures.removeIf(fixture -> fixture.match().kickoffAt() == null);
        assertThat(season.problems()).as("a stage that was played").isEmpty();
    }

    @Test
    void countsUpcomingMatchesWithAnUnknownStageName() {
        var season = new SeasonSchedule("2027-04-25T12:00:00Z").league(8, "2027-01-27T20:00:00Z").published(3, MATCHDAY_8);
        season.match("Semi-Finals", 0, 1, "2027-04-27T19:00:00Z", "NS");
        season.match("Semi-Finals", 1, 0, "2027-05-04T19:00:00Z", "NS");
        season.match(null, 2, 3, "2027-05-04T19:00:00Z", "NS");
        season.match("League Stage", 2, 3, "2027-01-20T19:00:00Z", "FT");
        season.match("Play-offs", 4, 5, "2027-05-04T19:00:00Z", "NS");
        assertThat(season.problems()).containsExactly(
                new Problem("Mecze bez nazwy etapu, liczba meczów: 1. Aplikacja nie doda ich do żadnej rundy.", false),
                new Problem("Nieznana nazwa etapu „Play-offs”, liczba meczów: 1. Aplikacja nie doda ich do żadnej rundy.", false),
                new Problem("Nieznana nazwa etapu „Semi-Finals”, liczba meczów: 2. Aplikacja nie doda ich do żadnej rundy.", true));
    }

    @Test
    void remindsAboutTheReservedFinalAndAdmitsWhenItWasMissed() {
        var season = new SeasonSchedule("2027-04-20T12:00:00Z")
                .pairs("Semi-finals", 0, 2, "2027-04-27T19:00:00Z", "2027-05-04T19:00:00Z")
                .published(9, "semi-final:first-leg", "semi-final:second-leg", "final").at("2027-05-20T12:00:00Z");
        assertThat(season.problems()).isEmpty();
        var fixture = season.match("Final", 0, 2, "2027-06-05T19:00:00Z", "NS");
        assertThat(season.problems()).containsExactly(new Problem("Finału Klub 0 – Klub 2 nie ma jeszcze w rundzie 9. "
                + "Dodaj go w „Zapisanych rundach” przed 5.06.2027, 21:00, potem się nie da.", false));
        season.at("2027-06-01T12:00:00Z");
        assertThat(season.problems()).singleElement().matches(Problem::urgent);
        season.at("2027-06-05T19:00:00Z");
        assertThat(season.problems()).containsExactly(new Problem(
                "Finał Klub 0 – Klub 2 rozpoczął się, zanim trafił do rundy 9. Nie da się go już dodać.", false));

        season.at("2027-06-01T12:00:00Z").match("Final", 0, 3, "2027-06-05T19:00:00Z", "NS");
        assertThat(only(season)).isEqualTo("W terminarzu jest kilka finałów: Klub 0 – Klub 2, Klub 0 – Klub 3. "
                + "Finał dodasz do rundy, gdy zostanie jeden.");
        season.cancel(fixture);
        assertThat(only(season)).as("the cancelled one no longer counts").startsWith("Finału Klub 0 – Klub 3 nie ma jeszcze");
    }

    @Test
    void reportsAScheduleOlderThanTheDailyImport() {
        var season = new SeasonSchedule("2027-01-30T12:00:00Z").league(8, "2027-01-27T20:00:00Z").published(3, MATCHDAY_8);
        assertThat(season.problems("2027-01-29T10:00:00Z")).isEmpty();
        assertThat(season.problems("2027-01-29T09:59:59Z")).singleElement().satisfies(problem -> {
            assertThat(problem.message()).startsWith("Terminarz pobrano ostatnio 29.01.2027, 10:59,");
            assertThat(problem.urgent()).isTrue();
        });
        season.match("Final", 0, 2, "2027-01-30T11:00:00Z", "FT");
        season.published(4, "final");
        assertThat(season.problems("2027-01-01T00:00:00Z")).as("nothing is imported after the final").isEmpty();
    }

    @Test
    void reportsDraftsAndBlocksThatMissTheirDeadline() {
        var season = new SeasonSchedule("2027-01-15T12:00:00Z")
                .league(7, "2027-01-19T20:00:00Z").league(8, "2027-01-27T20:00:00Z").draft(4, MATCHDAY_8);
        assertThat(season.problems()).singleElement().satisfies(problem -> {
            assertThat(problem.message()).startsWith("Faza ligowa · kolejka 7: pierwszy mecz 19.01.2027, 21:00, wcześniej");
            assertThat(problem.urgent()).isTrue();
        });
        season.at("2027-01-20T12:00:00Z");
        assertThat(only(season)).startsWith("Faza ligowa · kolejka 7: pierwszy mecz już się rozpoczął");
        season.at("2027-01-24T12:00:00Z");
        assertThat(season.problems()).isEmpty();
        season.at("2027-01-27T20:00:00Z");
        assertThat(only(season)).startsWith("Szkic rundy 4: mecz już się rozpoczął");
    }

    private static String only(SeasonSchedule season) {
        assertThat(season.problems()).hasSize(1);
        return season.problems().getFirst().message();
    }
}

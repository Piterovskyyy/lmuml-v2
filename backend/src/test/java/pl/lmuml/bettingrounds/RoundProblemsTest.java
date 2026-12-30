package pl.lmuml.bettingrounds;

import java.util.List;

import org.junit.jupiter.api.Test;
import pl.lmuml.bettingrounds.AdminRoundModels.Problem;

import static org.assertj.core.api.Assertions.assertThat;

class RoundProblemsTest {

    private static final String MATCHDAY_7 = "round:League Stage - 7";
    private static final String MATCHDAY_8 = "round:League Stage - 8";
    private static final String MATCHDAY_9 = "round:League Stage - 9";
    private static final String NOTHING_TO_DO = " Na razie nic nie trzeba robić: blok pojawi się, gdy dostawca "
            + "poprawi terminarz. Jeśli nie zdąży przed pierwszym meczem, bloku nie będzie w typowaniu.";
    private static final String UNKNOWN_STAGE = "Aplikacja nie doda ich do żadnej rundy. Jeśli to mecze Ligi Mistrzów, "
            + "potrzebna jest poprawka w aplikacji.";
    private static final String BEFORE_APPROVAL = " Po zatwierdzeniu nie da się dodać ani usunąć meczu. Najpierw naciśnij "
            + "„Pobierz wyniki”, a jeśli to nie zadziała i jest czas, poczekaj na jutrzejsze pobranie terminarza. "
            + "Gdy ostrzeżenie zostanie, i tak zatwierdź rundę przed pierwszym meczem.";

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
                + moved.match().homeTeam() + ", " + moved.match().awayTeam() + "." + BEFORE_APPROVAL);
        assertThat(season.group(MATCHDAY_8).warning()).isNull();
        assertThat(season.proposal().obstacle()).as("a warning, not a block").isNull();

        season.match("League Stage - 8", 0, 1, "2027-01-27T20:00:00Z", "NS");
        assertThat(season.group(MATCHDAY_8).warning()).isEqualTo("Więcej niż jeden mecz: Klub 0, Klub 1." + BEFORE_APPROVAL);
        season.draft(4, MATCHDAY_8);
        assertThat(season.group(MATCHDAY_8).warning()).contains("Klub 0");
    }

    @Test
    void namesAMatchThatCameAfterItsBlockWasPublished() {
        var season = new SeasonSchedule("2027-01-22T07:00:00Z")
                .league(7, "2027-01-19T20:00:00Z").published(1, MATCHDAY_7).league(8, "2027-01-27T20:00:00Z");
        var late = season.fixtures.remove(18);
        season.published(2, MATCHDAY_8);
        assertThat(season.problems()).isEmpty();
        season.fixtures.add(late);
        assertThat(season.problems()).containsExactly(new Problem("Faza ligowa · kolejka 8: meczu " + late.teams()
                + " (27.01.2027, 21:00) nie ma w typowaniu. Pojawił się w terminarzu po zatwierdzeniu rundy, "
                + "więc nie da się go już dodać.", false));
        season.dropFromSchedule(late);
        assertThat(season.problems()).as("nobody will play it").isEmpty();
        season.fixtures.removeLast();

        var undated = season.match("League Stage - 7", 0, 1, null, "TBD");
        assertThat(only(season)).startsWith("Faza ligowa · kolejka 7: meczu Klub 0 – Klub 1 (bez terminu)");
        season.published(3).saved.add(new FixtureGroups.SavedGroup(MATCHDAY_9, "League Stage - 9",
                season.rounds.getLast().id(), true, List.of(undated.match().id())));
        assertThat(season.problems()).as("players have it in another round").isEmpty();
    }

    @Test
    void namesTheNewEntryOfAMatchCalledOffInAPublishedRound() {
        for (var status : List.of("CANC", "PST")) {
            var league = new SeasonSchedule("2027-01-17T07:00:00Z").league(7, "2027-01-19T20:00:00Z").published(1, MATCHDAY_7);
            var added = league.reschedule(league.fixtures.getFirst(), "2027-02-10T20:00:00Z");
            league.change(league.fixtures.getFirst(), status, true);
            assertThat(only(league)).startsWith("Faza ligowa · kolejka 7: meczu " + added.teams() + " (10.02.2027, 21:00)");
            league.at("2027-02-10T20:00:00Z");
            assertThat(league.problems()).isEmpty();

            var legs = new SeasonSchedule("2027-04-26T07:00:00Z")
                    .pairs("Semi-finals", 0, 2, "2027-04-27T19:00:00Z", "2027-05-04T19:00:00Z")
                    .published(8, "semi-final:first-leg");
            legs.reschedule(legs.fixtures.getFirst(), "2027-04-29T19:00:00Z");
            legs.change(legs.fixtures.getFirst(), status, true);
            assertThat(only(legs)).startsWith("Półfinały: meczu Klub 0 – Klub 1 (29.04.2027, 21:00) nie ma w typowaniu.");
        }
    }

    @Test
    void namesLateMatchesOfAWholePublishedStageAndOfTheFinal() {
        var season = new SeasonSchedule("2027-04-20T12:00:00Z")
                .pairs("Semi-finals", 0, 2, "2027-04-27T19:00:00Z", "2027-05-04T19:00:00Z")
                .published(9, "semi-final:first-leg", "semi-final:second-leg");
        season.match("Semi-finals", 4, 5, "2027-05-04T19:00:00Z", "NS");
        assertThat(only(season)).startsWith("Półfinały: meczu Klub 4 – Klub 5 ");
        season.fixtures.removeLast();

        season.at("2027-05-20T12:00:00Z").match("Final", 0, 2, "2027-06-05T19:00:00Z", "NS");
        season.published(10, "final").cancel(season.fixtures.getLast());
        season.match("Final", 0, 3, "2027-06-06T19:00:00Z", "NS");
        assertThat(only(season)).startsWith("Finał: meczu Klub 0 – Klub 3 (6.06.2027, 21:00) nie ma w typowaniu.");
    }

    @Test
    void namesACalledOffMatchAndTheEntrySkippedForIt() {
        for (var status : List.of("CANC", "PST")) {
            var league = new SeasonSchedule("2027-01-17T07:00:00Z").league(7, "2027-01-19T20:00:00Z");
            var added = league.reschedule(league.fixtures.getFirst(), "2027-01-20T20:00:00Z");
            var calledOff = league.change(league.fixtures.getFirst(), status, true);
            assertThat(league.group(MATCHDAY_7).warning()).as("the new entry is in the block").isNull();
            league.dropFromSchedule(added);
            var skipped = "Odwołane lub przełożone: " + added.teams() + ". Pominięte terminy, których nie ma w ostatnim "
                    + "terminarzu: " + added.teams() + " (20.01.2027, 21:00)." + BEFORE_APPROVAL;
            assertThat(league.group(MATCHDAY_7).matches()).hasSize(18).contains(calledOff.match());
            assertThat(league.group(MATCHDAY_7).warning()).isEqualTo(skipped);
            league.draft(4, MATCHDAY_7);
            assertThat(league.group(MATCHDAY_7).warning()).as("a draft").isEqualTo(skipped);
            league.fixtures.removeLast();
            assertThat(league.group(MATCHDAY_7).warning())
                    .isEqualTo("Odwołane lub przełożone: " + added.teams() + "." + BEFORE_APPROVAL);
            league.saved.clear();
            assertThat(league.published(4, MATCHDAY_7).group(MATCHDAY_7).warning()).as("nothing left to decide").isNull();

            var legs = new SeasonSchedule("2027-04-26T07:00:00Z")
                    .pairs("Semi-finals", 0, 2, "2027-04-27T19:00:00Z", "2027-05-04T19:00:00Z");
            legs.dropFromSchedule(legs.reschedule(legs.fixtures.getFirst(), "2027-04-29T19:00:00Z"));
            legs.change(legs.fixtures.getFirst(), status, true);
            assertThat(legs.group("semi-final:first-leg").warning()).isEqualTo("Odwołane lub przełożone: Klub 0 – Klub 1. "
                    + "Pominięte terminy, których nie ma w ostatnim terminarzu: Klub 0 – Klub 1 (29.04.2027, 21:00)."
                    + BEFORE_APPROVAL);
            assertThat(legs.group("semi-final:second-leg").warning()).isNull();
        }
    }

    @Test
    void namesACalledOffFinalAndTheEntrySkippedForIt() {
        for (boolean reserved : List.of(true, false)) {
            var season = new SeasonSchedule("2027-04-20T12:00:00Z")
                    .pairs("Semi-finals", 0, 2, "2027-04-27T19:00:00Z", "2027-05-04T19:00:00Z")
                    .published(8, "semi-final:first-leg");
            season.published(9, reserved ? new String[]{"semi-final:second-leg", "final"} : new String[]{"semi-final:second-leg"})
                    .at("2027-05-20T12:00:00Z");
            season.match("Final", 0, 2, "2027-05-29T19:00:00Z", "PST");
            var calledOff = "Finał Klub 0 – Klub 2 jest odwołany lub przełożony, więc nie da się go teraz dodać do rundy.";
            assertThat(season.problems()).containsExactly(new Problem(calledOff
                    + " Będzie to możliwe, jeśli terminarz poda nowy termin. Na razie nic nie trzeba robić.", false));
            season.at("2027-05-25T12:00:00Z");
            assertThat(season.problems()).as("the old date is near").singleElement().matches(Problem::urgent);

            season.dropFromSchedule(season.match("Final", 0, 2, "2027-06-05T19:00:00Z", "NS"));
            season.at("2027-05-30T12:00:00Z");
            var skipped = calledOff + " Pominięte terminy, których nie ma w ostatnim terminarzu: Klub 0 – Klub 2 "
                    + "(5.06.2027, 21:00). Naciśnij „Pobierz wyniki”, a jeśli to nie pomoże, poczekaj na następne pobranie "
                    + "terminarza.";
            assertThat(season.problems()).containsExactly(new Problem(skipped, false));
            season.at("2027-06-01T12:00:00Z");
            assertThat(season.problems()).as("the skipped date is near").containsExactly(new Problem(skipped, true));
        }

        var draft = new SeasonSchedule("2027-05-20T12:00:00Z");
        var fixture = draft.match("Final", 0, 2, "2027-05-29T19:00:00Z", "NS");
        draft.draft(9, "final").change(fixture, "PST", true);
        draft.dropFromSchedule(draft.match("Final", 0, 2, "2027-06-05T19:00:00Z", "NS"));
        assertThat(draft.group("final").warning()).startsWith("Odwołane lub przełożone: Klub 0 – Klub 2. Pominięte terminy, "
                + "których nie ma w ostatnim terminarzu: Klub 0 – Klub 2 (5.06.2027, 21:00).");
    }

    @Test
    void shortensALongListOfTeams() {
        var season = new SeasonSchedule("2027-01-10T12:00:00Z").league(7, "2027-01-19T20:00:00Z");
        season.match("League Stage - 8", 0, 1, "2027-01-27T20:00:00Z", "NS");
        assertThat(season.group(MATCHDAY_8).warning()).contains(" i jeszcze 28." + BEFORE_APPROVAL);
    }

    @Test
    void explainsWhyAKnockoutStageHasNoBlocks() {
        var season = new SeasonSchedule("2027-04-01T12:00:00Z")
                .pairs("Semi-finals", 0, 1, "2027-04-27T19:00:00Z", "2027-05-04T19:00:00Z");
        season.match("Semi-finals", 2, 3, "2027-04-28T19:00:00Z", "NS");
        assertThat(season.problems()).containsExactly(new Problem("Półfinały: tych meczów nie można jeszcze dodać do rundy. "
                + "Klub 2 – Klub 3: brakuje drugiego meczu." + NOTHING_TO_DO, false));
        season.at("2027-04-23T12:00:00Z");
        assertThat(season.problems()).singleElement().matches(Problem::urgent);

        var second = season.match("Semi-finals", 2, 3, "2027-05-05T19:00:00Z", "NS");
        assertThat(only(season)).contains("w obu meczach gospodarzem jest Klub 2.");
        season.fixtures.remove(second);
        season.match("Semi-finals", 3, 2, null, "TBD");
        assertThat(only(season)).contains("brakuje terminu meczu.");
        season.match("Semi-finals", 3, 2, "2027-05-05T19:00:00Z", "NS");
        assertThat(only(season)).contains("meczów w terminarzu jest 3 zamiast 2.");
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
        season.match("Finals", 0, 2, null, "TBD");
        assertThat(season.problems()).containsExactly(
                new Problem("Mecze bez nazwy etapu, liczba meczów: 1. " + UNKNOWN_STAGE, true),
                new Problem("Nieznana nazwa etapu „Finals”, liczba meczów: 1. " + UNKNOWN_STAGE, false),
                new Problem("Nieznana nazwa etapu „Play-offs”, liczba meczów: 1. " + UNKNOWN_STAGE, true),
                new Problem("Nieznana nazwa etapu „Semi-Finals”, liczba meczów: 2. " + UNKNOWN_STAGE, true));
        for (var fixture : List.copyOf(season.fixtures)) {
            season.dropFromSchedule(fixture);
        }
        assertThat(season.problems()).as("the provider has listed them again under the right name").isEmpty();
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
                + "Finał dodasz do rundy, gdy zostanie jeden. Na razie nic nie trzeba robić.");
        season.cancel(fixture);
        assertThat(only(season)).as("the cancelled one no longer counts").startsWith("Finału Klub 0 – Klub 3 nie ma jeszcze");
        season.fixtures.removeIf(entry -> entry.providerStatus().equals("CANC"));
        season.dropFromSchedule(season.fixtures.getLast());
        assertThat(only(season)).endsWith("Ostatni terminarz go nie zawiera, więc najpierw sprawdź, czy ten mecz jest aktualny.");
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
            assertThat(problem.message()).isEqualTo("Faza ligowa · kolejka 7: pierwszy mecz 19.01.2027, 21:00, a blok nie "
                    + "jest w żadnej rundzie. Zapisz go w panelu w nowej rundzie, bo szkic rundy 4 jest późniejszy.");
            assertThat(problem.urgent()).isTrue();
        });
        season.at("2027-01-20T12:00:00Z");
        assertThat(only(season)).startsWith("Faza ligowa · kolejka 7: co najmniej jeden mecz już się rozpoczął");
        season.at("2027-01-24T12:00:00Z");
        assertThat(season.problems()).isEmpty();
        season.at("2027-01-27T20:00:00Z");
        assertThat(only(season)).startsWith("Szkic rundy 4: mecz już się rozpoczął");
    }

    @Test
    void warnsAboutALostBlockUntilItsLastMatch() {
        var season = new SeasonSchedule("2027-01-22T07:00:00Z").league(8, "2027-01-27T20:00:00Z");
        season.match("League Stage - 8", 40, 41, "2027-01-12T20:00:00Z", "FT");
        assertThat(only(season)).isEqualTo("Faza ligowa · kolejka 8: co najmniej jeden mecz już się rozpoczął, a blok nie jest "
                + "w żadnej opublikowanej rundzie. Nie da się go już dodać do typowania.");
        season.at("2027-01-27T19:00:00Z");
        assertThat(only(season)).startsWith("Faza ligowa · kolejka 8:");
        season.match("League Stage - 8", 42, 43, null, "PST");
        season.at("2027-01-31T19:00:00Z");
        assertThat(season.problems()).as("a postponed match without a date does not keep the warning forever").isEmpty();
    }

    @Test
    void ignoresOldCalledOffMatchesOfAPlayedStage() {
        var season = new SeasonSchedule("2027-05-06T12:00:00Z")
                .pairs("Semi-finals", 0, 1, "2027-04-27T19:00:00Z", "2027-05-04T19:00:00Z");
        season.match("Semi-finals", 2, 3, "2027-04-27T19:00:00Z", "CANC");
        season.match("Semi-Finals", 2, 3, "2027-04-27T19:00:00Z", "PST");
        assertThat(season.problems()).isEmpty();
    }

    @Test
    void doesNotLetADraftWithoutDatesHideANearerBlock() {
        var season = new SeasonSchedule("2027-01-17T07:00:00Z").league(7, "2027-01-19T20:00:00Z");
        season.match("League Stage - 8", 0, 1, null, "TBD");
        season.draft(2, MATCHDAY_8);
        assertThat(season.problems()).singleElement().satisfies(problem -> {
            assertThat(problem.message()).startsWith("Faza ligowa · kolejka 7: pierwszy mecz 19.01.2027, 21:00, a blok");
            assertThat(problem.urgent()).isTrue();
        });
    }

    private static String only(SeasonSchedule season) {
        assertThat(season.problems()).hasSize(1);
        return season.problems().getFirst().message();
    }
}

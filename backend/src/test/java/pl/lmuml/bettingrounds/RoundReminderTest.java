package pl.lmuml.bettingrounds;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Optional;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.support.StaticListableBeanFactory;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.mail.MailSendException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import pl.lmuml.bettingrounds.AdminRoundModels.*;
import tools.jackson.databind.json.JsonMapper;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class RoundReminderTest {

    private static final String SEASON = "api-football-2-2026";
    private static final String MATCHDAY_7 = "round:League Stage - 7";

    private final RoundBuilder rounds = mock(RoundBuilder.class);
    private final JavaMailSender sender = mock(JavaMailSender.class);

    @Test
    void remindsAboutARoundFromFiveDaysBeforeItsFirstMatch() {
        var season = new SeasonSchedule("2027-01-14T20:00:00Z").league(7, "2027-01-19T20:00:00Z");
        var moved = season.fixtures.removeFirst();
        season.league(8, "2027-01-27T20:00:00Z").match("League Stage - 9", 0, 1, "2027-02-27T20:00:00Z", "NS");
        assertThat(RoundReminder.content(plan(season), season.now.minusSeconds(1))).isEmpty();

        var content = RoundReminder.content(plan(season), season.now).orElseThrow();
        assertThat(content.subject()).isEqualTo("LMuML: runda 1 czeka na zatwierdzenie");
        assertThat(content.text()).isEqualTo("""
                Runda 1: Faza ligowa · kolejka 7. Liczba meczów: 17.
                Pierwszy mecz: 19.01.2027, 21:00. Zatwierdź rundę przed tą godziną, potem nie da się jej opublikować.
                Faza ligowa · kolejka 7: Bez meczu w tej kolejce: %s, %s. Po zatwierdzeniu nie da się dodać ani usunąć \
                meczu. Najpierw naciśnij „Pobierz wyniki”, a jeśli to nie zadziała i jest czas, poczekaj na jutrzejsze \
                pobranie terminarza. Gdy ostrzeżenie zostanie, i tak zatwierdź rundę przed pierwszym meczem."""
                .formatted(moved.match().homeTeam(), moved.match().awayTeam()));
    }

    @Test
    void namesACalledOffMatchAndTheEntrySkippedForIt() {
        var season = new SeasonSchedule("2027-01-17T07:00:00Z").league(7, "2027-01-19T20:00:00Z");
        var added = season.reschedule(season.fixtures.getFirst(), "2027-01-20T20:00:00Z");
        season.dropFromSchedule(added);
        assertThat(RoundReminder.content(plan(season), season.now).orElseThrow().text())
                .contains("Faza ligowa · kolejka 7: Odwołane lub przełożone: " + added.teams() + ". Pominięte terminy, "
                        + "których nie ma w ostatnim terminarzu: " + added.teams() + " (20.01.2027, 21:00).");
    }

    @Test
    void doesNotAskToApproveARoundThatCannotBeApprovedYet() {
        var undated = new SeasonSchedule("2027-01-18T07:00:00Z");
        undated.match("League Stage - 7", 0, 1, "2027-01-19T20:00:00Z", "TBD");
        var waiting = RoundReminder.content(plan(undated), undated.now).orElseThrow();
        assertThat(waiting.subject()).isEqualTo("LMuML: rundy 1 nie da się jeszcze zatwierdzić");
        assertThat(waiting.text()).isEqualTo("""
                Runda 1: Faza ligowa · kolejka 7. Liczba meczów: 1.
                Pierwszy mecz: 19.01.2027, 21:00.
                Żaden mecz nie ma jeszcze potwierdzonej godziny. Rundę zatwierdzisz, gdy terminarz poda choć jedną. \
                Na razie nic nie trzeba robić.""");

        var changed = new SeasonSchedule("2027-01-18T07:00:00Z").league(7, "2027-01-19T20:00:00Z").draft(4, MATCHDAY_7);
        changed.match("League Stage - 7", 0, 1, "2027-01-19T20:00:00Z", "NS");
        var rebuild = RoundReminder.content(plan(changed), changed.now).orElseThrow();
        assertThat(rebuild.subject()).isEqualTo("LMuML: rundy 4 nie da się jeszcze zatwierdzić");
        assertThat(rebuild.text()).endsWith("Usuń szkic, a pojawi się propozycja z aktualnych meczów.")
                .doesNotContain("Zatwierdź rundę");
    }

    @Test
    void remindsAboutUrgentProblemsOnly() {
        var season = new SeasonSchedule("2027-01-28T07:00:00Z").league(8, "2027-01-27T20:00:00Z").published(3, "round:League Stage - 8");
        assertThat(RoundReminder.content(plan(season), season.now)).isEmpty();
        season.match("Semi-Finals", 0, 1, "2027-04-27T19:00:00Z", "NS");
        assertThat(season.problems()).hasSize(1);
        assertThat(RoundReminder.content(plan(season), season.now)).as("months ahead").isEmpty();
        season.at("2027-04-13T07:00:00Z");
        assertThat(RoundReminder.content(plan(season), season.now)).as("more than two weeks ahead").isEmpty();
        season.at("2027-04-14T07:00:00Z");
        var content = RoundReminder.content(plan(season), season.now).orElseThrow();
        assertThat(content.subject()).isEqualTo("LMuML: sprawdź rundy w panelu");
        assertThat(content.text()).startsWith("Do sprawdzenia:\n- Nieznana nazwa etapu „Semi-Finals”")
                .endsWith("Jeśli to mecze Ligi Mistrzów, potrzebna jest poprawka w aplikacji.");
    }

    @Test
    void sendsOneMailWithALinkToThePanel() {
        waitingRound();
        new RoundReminder(rounds, mail("organiser@example.test", "https://lmuml.example.test")).schedule();

        var message = ArgumentCaptor.forClass(SimpleMailMessage.class);
        verify(sender, timeout(5000)).send(message.capture());
        assertThat(message.getValue().getTo()).containsExactly("organiser@example.test");
        assertThat(message.getValue().getFrom()).isEqualTo("no-reply@example.test");
        assertThat(message.getValue().getText())
                .endsWith("\n\nPanel: https://lmuml.example.test/admin/?season=" + SEASON + "\n");
    }

    @Test
    void sendsNothingWithoutACompleteSetupOrWithoutAnythingToDo() {
        assertThat(mail("", "").problem()).as("reminders nobody asked for").isNull();
        for (var incomplete : List.of(mail("", "https://lmuml.example.test"), mail("organiser@example.test", ""),
                new RoundReminderMail(new StaticListableBeanFactory().getBeanProvider(JavaMailSender.class),
                        "organiser@example.test", "no-reply@example.test", "https://lmuml.example.test"))) {
            assertThat(incomplete.enabled()).isFalse();
            new RoundReminder(rounds, incomplete).schedule();
        }
        verifyNoInteractions(rounds);

        var mail = mail("organiser@example.test", "https://lmuml.example.test");
        assertThat(mail.enabled()).isTrue();
        when(rounds.activeSeason()).thenReturn(Optional.empty());
        new RoundReminder(rounds, mail).remind();
        when(rounds.activeSeason()).thenReturn(Optional.of(SEASON));
        when(rounds.plan(SEASON)).thenReturn(plan(new SeasonSchedule("2027-01-10T12:00:00Z")));
        new RoundReminder(rounds, mail).remind();
        verify(sender, never()).send(any(SimpleMailMessage.class));
    }

    @Test
    void reportsAWrongSetupInsteadOfFailingEveryMorning() {
        var valid = "https://lmuml.example.test";
        for (var to : List.of("a@example.test, b@example.test", "to nie adres", "organiser")) {
            assertThat(mail(to, valid).problem()).as(to).startsWith("LMUML_ADMIN_REMINDER_EMAIL");
        }
        for (var url : List.of("", "lmuml.example.test", "http://lmuml.example.test", "https://lmuml example.test")) {
            assertThat(mail("organiser@example.test", url).problem()).as(url)
                    .startsWith("LMUML_PLAYER_PASSWORD_RESET_PUBLIC_URL");
        }
        assertThat(mail("organiser@example.test", "bez adresu", valid).problem()).startsWith("LMUML_PLAYER_PASSWORD_RESET_FROM");
        assertThat(new RoundReminderMail(new StaticListableBeanFactory().getBeanProvider(JavaMailSender.class),
                "organiser@example.test", "no-reply@example.test", valid).problem()).contains("serwera poczty");

        var wrong = mail("a@example.test, b@example.test", valid);
        assertThat(wrong.enabled()).isFalse();
        new RoundReminder(rounds, wrong).schedule();
        verifyNoInteractions(rounds, sender);
        for (var correct : List.of("organiser@example.test", "Organizator <organiser@example.test>")) {
            assertThat(mail(correct, valid).problem()).isNull();
            assertThat(mail(correct, valid).enabled()).isTrue();
        }
        assertThat(mail("organiser@example.test", "http://localhost:5173").enabled()).isTrue();
    }

    @Test
    void survivesAMailOrDatabaseFailure() {
        waitingRound();
        var reminder = new RoundReminder(rounds, mail("organiser@example.test", "https://lmuml.example.test"));
        doThrow(new MailSendException("SMTP unavailable")).when(sender).send(any(SimpleMailMessage.class));
        assertThatCode(reminder::remind).doesNotThrowAnyException();
        when(rounds.plan(SEASON)).thenThrow(new DataAccessResourceFailureException("down"));
        assertThatCode(reminder::remind).doesNotThrowAnyException();
    }

    @Test
    void tellsThePanelWhetherRemindersAreOnNextToThePlan() {
        var season = new SeasonSchedule("2027-01-14T20:00:00Z").league(7, "2027-01-19T20:00:00Z");
        var json = JsonMapper.builder().build().valueToTree(new Workspace(plan(season), false, "Zły adres."));
        assertThat(json.path("remindersEnabled").asBoolean(true)).isFalse();
        assertThat(json.path("remindersProblem").asString()).isEqualTo("Zły adres.");
        assertThat(json.path("proposal").path("groupKeys").path(0).asString()).isEqualTo(MATCHDAY_7);
        assertThat(json.has("plan")).isFalse();
    }

    private void waitingRound() {
        var season = new SeasonSchedule(Instant.now().toString())
                .league(7, Instant.now().plus(Duration.ofDays(2)).toString());
        when(rounds.activeSeason()).thenReturn(Optional.of(SEASON));
        when(rounds.plan(SEASON)).thenReturn(plan(season));
    }

    private RoundReminderMail mail(String to, String publicUrl) {
        return mail(to, "no-reply@example.test", publicUrl);
    }

    private RoundReminderMail mail(String to, String from, String publicUrl) {
        var beans = new StaticListableBeanFactory();
        beans.addBean("sender", sender);
        return new RoundReminderMail(beans.getBeanProvider(JavaMailSender.class), to, from, publicUrl);
    }

    private static Plan plan(SeasonSchedule season) {
        return new Plan(new Season(SEASON, "Sezon testowy"), 1, season.groups(), List.of(), List.of(), season.proposal(),
                null, season.problems());
    }
}

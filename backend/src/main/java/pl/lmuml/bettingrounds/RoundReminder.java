package pl.lmuml.bettingrounds;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Optional;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import static pl.lmuml.bettingrounds.AdminRoundModels.*;

/** A morning mail for the organiser, only when a round or a problem waits. It never changes any round. */
@Component
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
final class RoundReminder {

    private static final Logger LOG = LoggerFactory.getLogger(RoundReminder.class);

    private final RoundBuilder rounds;
    private final RoundReminderMail mail;

    RoundReminder(RoundBuilder rounds, RoundReminderMail mail) {
        this.rounds = rounds;
        this.mail = mail;
    }

    /** The scheduler thread also delivers live results, so a slow mail server must not hold it. */
    @Scheduled(cron = "0 0 8 * * *", zone = "Europe/Warsaw")
    void schedule() {
        if (mail.enabled()) {
            Thread.ofVirtual().name("round-reminder").start(this::remind);
        }
    }

    void remind() {
        try {
            rounds.activeSeason().map(rounds::plan).ifPresent(plan -> content(plan, Instant.now())
                    .ifPresent(content -> mail.send(plan.season().code(), content)));
        } catch (RuntimeException failure) {
            // The exception may include the address or the message.
            LOG.warn("Unable to send the round reminder ({})", failure.getClass().getSimpleName());
        }
    }

    static Optional<Content> content(Plan plan, Instant now) {
        var parts = new ArrayList<String>();
        var proposal = plan.proposal();
        boolean roundWaits = proposal != null && RoundOutlook.soon(proposal.firstKickoffAt(), now);
        if (roundWaits) parts.add(describe(plan, proposal));
        var problems = plan.problems().stream().filter(Problem::urgent).map(problem -> "- " + problem.message()).toList();
        if (!problems.isEmpty()) parts.add("Do sprawdzenia:\n" + String.join("\n", problems));
        if (parts.isEmpty()) return Optional.empty();
        String subject = !roundWaits ? "LMuML: sprawdź rundy w panelu"
                : proposal.obstacle() == null ? "LMuML: runda " + proposal.number() + " czeka na zatwierdzenie"
                : "LMuML: rundy " + proposal.number() + " nie da się jeszcze zatwierdzić";
        return Optional.of(new Content(subject, String.join("\n\n", parts)));
    }

    private static String describe(Plan plan, Proposal proposal) {
        var blocks = plan.groups().stream().filter(group -> proposal.groupKeys().contains(group.key())).toList();
        var text = new StringBuilder("Runda ").append(proposal.number()).append(": ")
                .append(String.join(", ", blocks.stream().map(Group::label).toList()))
                .append(". Liczba meczów: ").append(blocks.stream().mapToInt(group -> group.matches().size()).sum())
                .append(".\nPierwszy mecz: ").append(RoundOutlook.format(proposal.firstKickoffAt()))
                .append('.');
        if (proposal.obstacle() != null) return text.append('\n').append(proposal.obstacle()).toString();
        text.append(" Zatwierdź rundę przed tą godziną, potem nie da się jej opublikować.");
        blocks.stream().filter(group -> group.warning() != null)
                .forEach(group -> text.append('\n').append(group.label()).append(": ").append(group.warning()));
        return text.toString();
    }

    record Content(String subject, String text) {}
}

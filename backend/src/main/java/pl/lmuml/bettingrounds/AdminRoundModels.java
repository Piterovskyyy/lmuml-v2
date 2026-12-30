package pl.lmuml.bettingrounds;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonUnwrapped;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

final class AdminRoundModels {

    private AdminRoundModels() {}

    record Season(String code, String name) {}

    record Match(UUID id, Instant kickoffAt, String homeTeam, String awayTeam) {}

    /** The warning names missing, repeated or no longer listed matches. It never blocks the organiser. */
    record Group(String key, String label, String tournamentRound, List<Match> matches, UUID assignedRoundId,
                 String warning) {
        Group {
            matches = List.copyOf(matches);
        }
    }

    enum Status { DRAFT, PUBLISHED }

    record Round(UUID id, int number, String name, Status status, List<String> groupKeys, int matchCount,
                 Instant publishedAt, boolean awaitingFinal, Match pendingFinalMatch, Instant firstKickoffAt) {}

    record CalendarEntry(String tournamentRound, String label, List<LocalDate> dates) {
        CalendarEntry {
            dates = List.copyOf(dates);
        }
    }

    /** The round the organiser can approve now. A saved draft has an id, a computed proposal does not. */
    record Proposal(UUID draftId, int number, List<String> groupKeys, Instant firstKickoffAt, String obstacle) {}

    /** Urgent problems affect a match in the next few days. */
    record Problem(String message, boolean urgent) {}

    record Plan(Season season, int nextNumber, List<Group> groups, List<Round> rounds,
                List<CalendarEntry> calendar, Proposal proposal, String noProposalReason, List<Problem> problems) {}

    /** The reminders problem says which server setting is wrong. Without an organiser address there is none. */
    record Workspace(@JsonUnwrapped Plan plan, boolean remindersEnabled, String remindersProblem) {}

    @JsonIgnoreProperties("name")
    record DraftRequest(String seasonCode, Integer number, List<GroupSelection> groups) {}

    record GroupSelection(String key, List<UUID> matchIds) {}

    record PublishRequest(List<GroupSelection> groups) {}

    record AttachFinalRequest(UUID matchId) {}
}

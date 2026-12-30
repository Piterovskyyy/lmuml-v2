package pl.lmuml.bettingrounds;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

import pl.lmuml.football.seasons.SeasonCode;

import static pl.lmuml.bettingrounds.AdminRoundModels.*;
import static pl.lmuml.bettingrounds.FixtureGroups.*;

@Service
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
final class RoundBuilder {

    private static final int MAX_ROUND_NUMBER = 9999;

    private final RoundStore store;
    private final TransactionTemplate read;
    private final TransactionTemplate write;

    RoundBuilder(RoundStore store, PlatformTransactionManager transactions) {
        this.store = store;
        this.write = new TransactionTemplate(transactions);
        write.setIsolationLevel(TransactionDefinition.ISOLATION_READ_COMMITTED);
        this.read = new TransactionTemplate(transactions);
        read.setReadOnly(true);
        read.setIsolationLevel(TransactionDefinition.ISOLATION_REPEATABLE_READ);
    }

    List<Season> seasons() {
        return store.seasons();
    }

    Optional<String> activeSeason() {
        return store.activeSeason();
    }

    Plan plan(String seasonCode) {
        validateSeasonCode(seasonCode);
        return read.execute(transaction -> {
            var season = season(seasonCode);
            var saved = store.groups(season.id());
            var schedule = store.schedule(season.id());
            var fixtures = withoutReplaced(schedule, saved);
            var rows = store.rounds(season.id());
            var rounds = rows.stream().map(round -> summary(round, saved, fixtures)).toList();
            int nextNumber = rounds.isEmpty() ? 1 : Math.min(MAX_ROUND_NUMBER, rounds.getLast().number() + 1);
            var groups = FixtureGroups.plan(schedule, saved, season.championsLeague());
            var calendar = store.calendar(season.id()).stream()
                    .filter(phase -> includesCalendarRound(phase.tournamentRound(), season.championsLeague()))
                    .map(phase -> new CalendarEntry(phase.tournamentRound(), phaseLabel(phase.tournamentRound()),
                            phase.dates()))
                    .toList();
            var outlook = new RoundOutlook(schedule, saved, groups, rows, calendar, season.championsLeague(),
                    store.publicationTime().toInstant());
            var proposal = outlook.proposal(nextNumber);
            return new Plan(season.season(), nextNumber, groups, rounds, calendar, proposal,
                    proposal == null ? outlook.noProposalReason() : null,
                    outlook.problems(proposal, store.lastActiveImport(season.id()).orElse(null)));
        });
    }

    Round create(DraftRequest request) {
        validateDraft(request);
        return write.execute(transaction -> {
            var season = season(request.seasonCode());
            var saved = store.groups(season.id());
            var schedule = store.schedule(season.id());
            var fixtures = withoutReplaced(schedule, saved);
            var round = insert(season, request, saved, schedule);
            return summary(round, store.groups(season.id()), fixtures);
        });
    }

    /** Creates and publishes exactly the matches the organiser has on screen, or changes nothing. */
    Round approve(DraftRequest request) {
        validateDraft(request);
        return write.execute(transaction -> {
            var season = season(request.seasonCode());
            // A second click or tab waits here and then finds the round already published.
            store.lockSeasonFixtures(season.id());
            var saved = store.groups(season.id());
            var schedule = store.schedule(season.id());
            var fixtures = withoutReplaced(schedule, saved);
            for (var round : store.rounds(season.id())) {
                if (round.publishedAt() != null && sameMatches(groupsFor(round, saved), request.groups())) {
                    return summary(round, saved, fixtures);
                }
            }
            var round = insert(season, request, saved, schedule);
            var updated = store.groups(season.id());
            return summary(open(round, updated, fixtures, season.championsLeague()), updated, fixtures);
        });
    }

    Round publish(UUID id, List<GroupSelection> seen) {
        validateGroups(seen);
        return write.execute(transaction -> {
            var round = lockRound(id);
            if (round.publishedAt() == null) {
                store.lockSeasonFixtures(round.seasonId());
            }
            var saved = store.groups(round.seasonId());
            var fixtures = store.fixtures(round.seasonId(), saved);
            if (round.publishedAt() == null) {
                if (seen != null && !sameMatches(groupsFor(round, saved), seen)) {
                    throw conflict("Skład szkicu zmienił się od czasu podglądu. Odśwież widok i sprawdź mecze.");
                }
                round = open(round, saved, fixtures, store.isChampionsLeague(round.seasonId()));
            }
            return summary(round, saved, fixtures);
        });
    }

    private RoundStore.RoundRow insert(RoundStore.SeasonRow season, DraftRequest request, List<SavedGroup> saved,
                                       List<Fixture> schedule) {
        var available = FixtureGroups.plan(schedule, saved, season.championsLeague()).stream()
                .collect(Collectors.toMap(Group::key, Function.identity()));
        var selected = new ArrayList<Group>();
        for (var selection : request.groups()) {
            var group = available.get(selection.key());
            if (group == null || group.assignedRoundId() != null) {
                throw conflict("Co najmniej jeden blok jest już zajęty lub niedostępny. Odśwież listę.");
            }
            var currentIds = group.matches().stream().map(Match::id).collect(Collectors.toSet());
            if (!currentIds.equals(new HashSet<>(selection.matchIds()))) {
                throw conflict("Skład bloku zmienił się od czasu podglądu. Odśwież listę i sprawdź mecze.");
            }
            selected.add(group);
        }
        if (selected.stream().allMatch(group -> group.matches().isEmpty())) {
            throw invalid("Dodaj przynajmniej jeden blok z meczami.");
        }

        var round = store.insertRound(season.id(), request.number());
        selected.stream().sorted(java.util.Comparator.comparing(Group::key)).forEach(group -> store.insertGroup(round, group));
        return round;
    }

    /** The caller holds the season lock, so the catalog cannot change between these checks and the commit. */
    private RoundStore.RoundRow open(RoundStore.RoundRow round, List<SavedGroup> saved, List<Fixture> fixtures,
                                     boolean championsLeague) {
        var selected = groupsFor(round, saved);
        if (!FixtureGroups.matchesCatalog(fixtures, saved, selected, championsLeague)) {
            throw new Rejected(Failure.STALE_DRAFT,
                    "Skład bloku zmienił się od zapisu szkicu. Odśwież dane, usuń szkic i wybierz aktualne bloki.");
        }
        var matchIds = selected.stream().flatMap(group -> group.matchIds().stream())
                .collect(Collectors.toSet());
        var included = fixtures.stream().filter(fixture -> matchIds.contains(fixture.match().id())).toList();
        var publishedAt = store.publicationTime();
        if (included.stream().anyMatch(fixture -> fixture.startedBy(publishedAt.toInstant()))) {
            throw new Rejected(Failure.MATCH_STARTED, "Nie można opublikować rundy. Co najmniej jeden mecz już się rozpoczął "
                    + "lub minął jego termin. Żaden mecz nie trafił do typowania.");
        }
        if (included.stream().noneMatch(Fixture::confirmed)) {
            throw new Rejected(Failure.NO_CONFIRMED_KICKOFF,
                    "Do publikacji potrzebny jest co najmniej jeden mecz z potwierdzonym terminem.");
        }
        return store.publish(round, publishedAt);
    }

    private static boolean sameMatches(List<SavedGroup> stored, List<GroupSelection> seen) {
        return stored.stream().collect(Collectors.toMap(SavedGroup::key, group -> Set.copyOf(group.matchIds())))
                .equals(seen.stream().collect(Collectors.toMap(GroupSelection::key, group -> Set.copyOf(group.matchIds()))));
    }

    Round attachFinal(UUID id, UUID matchId) {
        if (matchId == null) {
            throw invalid("Wybierz mecz finałowy.");
        }
        return write.execute(transaction -> {
            var round = lockRound(id);
            store.lockSeasonFixtures(round.seasonId());
            var saved = store.groups(round.seasonId());
            var fixtures = store.fixtures(round.seasonId(), saved);
            var reservation = groupsFor(round, saved).stream()
                    .filter(group -> FINAL_KEY.equals(group.key()))
                    .findFirst().orElseThrow(() -> conflict("Ta kolejka nie ma rezerwacji finału."));
            if (reservation.matchIds().contains(matchId)) {
                return summary(round, saved, fixtures);
            }
            var available = confirmedFinal(fixtures);
            if (!reservation.matchIds().isEmpty() || available == null || !available.id().equals(matchId)) {
                throw conflict("Ten mecz finałowy nie jest dostępny do przypisania. Odśwież listę.");
            }

            if (round.publishedAt() != null) {
                var now = store.publicationTime().toInstant();
                if (fixtures.stream().anyMatch(f -> f.match().id().equals(matchId) && f.startedBy(now))) {
                    throw new Rejected(Failure.MATCH_STARTED, "Nie można dołączyć finału po terminie rozpoczęcia meczu.");
                }
            }
            store.insertMatch(round.seasonId(), FINAL_KEY, matchId);
            return summary(round, store.groups(round.seasonId()), fixtures);
        });
    }

    void delete(UUID id) {
        write.executeWithoutResult(transaction -> {
            var round = lockRound(id);
            if (round.publishedAt() != null) {
                throw conflict("Opublikowanej kolejki nie można usunąć.");
            }
            store.delete(id);
        });
    }

    private RoundStore.SeasonRow season(String code) {
        return store.season(code).orElseThrow(() -> missing("Nie znaleziono sezonu."));
    }

    private RoundStore.RoundRow lockRound(UUID id) {
        return store.lockRound(id).orElseThrow(() -> missing("Nie znaleziono kolejki."));
    }

    private static List<SavedGroup> groupsFor(RoundStore.RoundRow round, List<SavedGroup> saved) {
        return saved.stream().filter(group -> group.roundId().equals(round.id())).toList();
    }

    private Round summary(RoundStore.RoundRow round, List<SavedGroup> saved, List<Fixture> fixtures) {
        var groups = groupsFor(round, saved);
        boolean awaitingFinal = groups.stream()
                .anyMatch(group -> FINAL_KEY.equals(group.key()) && group.matchIds().isEmpty())
                && !FixtureGroups.finalOmitted(fixtures, store.publicationTime().toInstant());
        var matchIds = groups.stream().flatMap(group -> group.matchIds().stream()).collect(Collectors.toSet());
        var matches = fixtures.stream().filter(fixture -> matchIds.contains(fixture.match().id())).toList();
        return new Round(round.id(), round.number(), round.name(),
                round.publishedAt() == null ? Status.DRAFT : Status.PUBLISHED,
                groups.stream().map(SavedGroup::key).toList(),
                matchIds.size(), round.publishedAt(), awaitingFinal, awaitingFinal ? confirmedFinal(fixtures) : null,
                firstKickoff(matches));
    }

    private static void validateDraft(DraftRequest request) {
        validateSeasonCode(request.seasonCode());
        if (request.number() == null || request.number() < 1 || request.number() > MAX_ROUND_NUMBER) {
            throw invalid("Podaj numer rundy od 1 do 9999.");
        }
        if (request.groups() == null || request.groups().isEmpty()) {
            throw invalid("Wybierz co najmniej jeden blok meczów.");
        }
        validateGroups(request.groups());
    }

    private static void validateGroups(List<GroupSelection> groups) {
        if (groups == null) return;
        Set<String> keys = new HashSet<>();
        for (var selection : groups) {
            if (selection == null || selection.key() == null || selection.key().isBlank() || !keys.add(selection.key())
                    || selection.matchIds() == null || selection.matchIds().stream().anyMatch(Objects::isNull)
                    || new HashSet<>(selection.matchIds()).size() != selection.matchIds().size()) {
                throw invalid("Każdy blok i mecz można wybrać tylko raz.");
            }
        }
    }

    private static void validateSeasonCode(String code) {
        if (!SeasonCode.isValid(code)) {
            throw invalid("Wybierz poprawny kod sezonu.");
        }
    }

    private static Rejected invalid(String detail) { return new Rejected(Failure.INVALID, detail); }

    private static Rejected missing(String detail) { return new Rejected(Failure.MISSING, detail); }

    private static Rejected conflict(String detail) { return new Rejected(Failure.CONFLICT, detail); }

    enum Failure { INVALID, MISSING, CONFLICT, STALE_DRAFT, MATCH_STARTED, NO_CONFIRMED_KICKOFF }

    static final class Rejected extends RuntimeException {
        final Failure failure;

        Rejected(Failure failure, String detail) {
            super(detail);
            this.failure = failure;
        }
    }
}

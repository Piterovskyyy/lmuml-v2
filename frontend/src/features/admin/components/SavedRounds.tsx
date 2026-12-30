import { ClipboardList } from "lucide-react";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { polishCount } from "@/lib/polish-count";
import { groupWarnings, RoundStatus, selectGroups, type RoundWorkspace } from "../api/admin-rounds";
import { formatKickoff } from "../model/kickoff-format";
import { RoundActionKind, type RoundAction } from "../model/round-action";

export function SavedRounds({
  workspace,
  busy,
  onAction,
}: {
  workspace: RoundWorkspace;
  busy: boolean;
  onAction: (action: RoundAction) => void;
}) {
  const groupLabels = new Map(workspace.groups.map((group) => [group.key, group.label]));
  return (
    <section className="admin-panel admin-rounds" aria-labelledby="saved-rounds-title">
      <h2 id="saved-rounds-title">
        <ClipboardList size={20} aria-hidden="true" /> Zapisane rundy
      </h2>
      {workspace.rounds.length === 0 && (
        <p className="admin-muted">W tym sezonie nie zapisano jeszcze żadnej rundy.</p>
      )}
      <ul>
        {workspace.rounds.map((round) => {
          const final = round.pendingFinalMatch;
          const draft = round.status === RoundStatus.Draft;
          const groups = workspace.groups.filter((group) => round.groupKeys.includes(group.key));
          const warnings = groupWarnings(groups);
          const kickoffs = groups
            .flatMap((group) => group.matches)
            .flatMap(({ kickoffAt }) => (kickoffAt ? [Date.parse(kickoffAt)] : []));
          // The server leaves out matches that were called off. Their old dates do not matter.
          const deadline = draft && round.firstKickoffAt ? Date.parse(round.firstKickoffAt) : null;
          const startedCount =
            deadline !== null && deadline <= Date.now()
              ? kickoffs.filter((kickoff) => kickoff <= Date.now()).length
              : 0;
          const publicationDeadline =
            deadline !== null
              ? `Pierwszy mecz według terminarza: ${formatKickoff(deadline)}. Po tym terminie rundy nie da się opublikować.`
              : "";
          return (
            <li key={round.id} className="admin-saved-round">
              <div className="admin-saved-heading">
                <h3>{round.name}</h3>
                <span className="admin-round-badge" data-published={!draft}>
                  {draft ? "Szkic" : "Opublikowana"}
                </span>
              </div>
              <p className="admin-muted">
                {polishCount(round.matchCount, "mecz", "mecze", "meczów")} ·{" "}
                {round.groupKeys.map((key) => groupLabels.get(key) ?? key).join(", ")}
              </p>
              {publicationDeadline && <p>{publicationDeadline}</p>}
              {warnings && <p className="admin-error">{warnings.trim()}</p>}
              {round.awaitingFinal && (
                <p className="admin-final-note">
                  {final
                    ? `Finał do dodania: ${final.homeTeam} – ${final.awayTeam}.${final.kickoffAt ? ` Dodaj go przed ${formatKickoff(final.kickoffAt)}, potem się nie da.` : ""}`
                    : "Zarezerwowano finał. Czekamy na spotkanie w terminarzu."}
                </p>
              )}
              <div className="admin-round-actions">
                {draft && (
                  <>
                    <ConfirmAction
                      label="Opublikuj rundę"
                      description={
                        `${workspace.season.name}. Opublikujesz rundę ${round.number}. Liczba spotkań w rundzie: ${round.matchCount}. Publikacji nie można cofnąć. ${publicationDeadline}${warnings}` +
                        (startedCount > 0
                          ? ` Według zegara urządzenia minął termin rozpoczęcia ${startedCount} z ${round.matchCount} ${round.matchCount === 1 ? "spotkania" : "spotkań"}. Jeśli serwer to potwierdzi, cała runda pozostanie szkicem.`
                          : "")
                      }
                      busy={busy}
                      onConfirm={() =>
                        onAction({
                          kind: RoundActionKind.Publish,
                          id: round.id,
                          groups: selectGroups(groups),
                        })
                      }
                    />
                    <ConfirmAction
                      label="Usuń szkic"
                      description={`Usuniesz szkic „${round.name}” i zwolnisz przypisane bloki.`}
                      busy={busy}
                      destructive
                      onConfirm={() => onAction({ kind: RoundActionKind.Discard, id: round.id })}
                    />
                  </>
                )}
                {round.awaitingFinal && final && (
                  <ConfirmAction
                    label="Dodaj finał"
                    description={`Dodasz mecz ${final.homeTeam} – ${final.awayTeam} do rundy ${round.number}.`}
                    busy={busy}
                    onConfirm={() =>
                      onAction({
                        kind: RoundActionKind.AttachFinal,
                        id: round.id,
                        matchId: final.id,
                      })
                    }
                  />
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

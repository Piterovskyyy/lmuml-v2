import { ConfirmAction } from "@/components/ui/confirm-action";
import { polishCount } from "@/lib/polish-count";
import {
  groupWarnings,
  selectGroups,
  type GroupSelection,
  type RoundProposal,
  type RoundWorkspace,
} from "../api/admin-rounds";
import { formatKickoff } from "../model/kickoff-format";
import { GroupFixtures } from "./GroupFixtures";

export type RoundApproval = {
  proposal: RoundProposal;
  groups: GroupSelection[];
};

export function NextRound({
  workspace,
  busy,
  onApprove,
}: {
  workspace: RoundWorkspace;
  busy: boolean;
  onApprove: (approval: RoundApproval) => void;
}) {
  const { proposal } = workspace;
  const urgentFirst = [...workspace.problems].sort(
    (a, b) => Number(b.urgent) - Number(a.urgent),
  );
  return (
    <section className="admin-panel admin-next-round" aria-labelledby="next-round-title">
      <h2 id="next-round-title">Następna runda</h2>
      {urgentFirst.length > 0 && (
        <ul aria-label="Do sprawdzenia">
          {urgentFirst.map(({ message, urgent }) => (
            <li key={message} className={urgent ? "admin-error" : "admin-muted"}>
              {message}
            </li>
          ))}
        </ul>
      )}
      {proposal ? (
        <Proposal proposal={proposal} workspace={workspace} busy={busy} onApprove={onApprove} />
      ) : (
        <p>{workspace.noProposalReason ?? "Nie ma teraz rundy do zatwierdzenia."}</p>
      )}
      {workspace.remindersProblem ? (
        <p className="admin-error">
          Przypomnienia e-mail nie działają. {workspace.remindersProblem}
        </p>
      ) : (
        workspace.remindersEnabled === false && (
          <p className="admin-muted">
            Przypomnienia e-mail są wyłączone. Na serwerze nie ustawiono adresu organizatora.
          </p>
        )
      )}
    </section>
  );
}

function Proposal({
  proposal,
  workspace,
  busy,
  onApprove,
}: {
  proposal: RoundProposal;
  workspace: RoundWorkspace;
  busy: boolean;
  onApprove: (approval: RoundApproval) => void;
}) {
  const groups = workspace.groups.filter((group) => proposal.groupKeys.includes(group.key));
  const labels = groups.map((group) => group.label).join(", ");
  const matchCount = groups.reduce((total, group) => total + group.matches.length, 0);
  const matches = polishCount(matchCount, "mecz", "mecze", "meczów");
  const deadline = proposal.firstKickoffAt
    ? `Pierwszy mecz: ${formatKickoff(proposal.firstKickoffAt)}.${proposal.obstacle ? "" : " Zatwierdź rundę przed tą godziną, potem nie da się jej opublikować."}`
    : "";
  return (
    <>
      <div>
        <h3 className="font-semibold">
          Runda {proposal.number}: {labels}
        </h3>
        <p className="admin-muted">
          {matches}
          {proposal.draftId && ", zapisany szkic"}
        </p>
      </div>
      {deadline && <p>{deadline}</p>}
      {groups
        .filter((group) => group.matches.length > 0)
        .map((group) => (
          <div className="admin-group" key={group.key}>
            <GroupFixtures
              matches={group.matches}
              label={groups.length > 1 ? group.label : "Mecze do sprawdzenia"}
              open
            />
            {group.warning && <p className="admin-group-warning">{group.warning}</p>}
          </div>
        ))}
      {proposal.obstacle ? (
        <p className="admin-error">{proposal.obstacle}</p>
      ) : (
        <div className="admin-round-actions">
          <ConfirmAction
            label="Zatwierdź rundę"
            triggerVariant="default"
            description={`${workspace.season.name}. Gracze zobaczą rundę ${proposal.number}: ${labels}, ${matches}. Publikacji nie można cofnąć. ${deadline}${groupWarnings(groups)}`}
            busy={busy}
            onConfirm={() => onApprove({ proposal, groups: selectGroups(groups) })}
          />
        </div>
      )}
    </>
  );
}

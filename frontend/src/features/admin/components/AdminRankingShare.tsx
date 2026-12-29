import { useEffect, useId, useState } from "react";
import { ClipboardCopy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { commonCopy } from "@/lib/common-copy";
import { formatKickoff } from "../model/kickoff-format";
import type { PlayerRanking, RankingScope } from "@/features/ranking/api/player-ranking";
import { RankingScopeSelect } from "@/features/ranking/components/RankingScopeSelect";
import {
  adminApi,
  isAdminSessionError,
  RoundStatus,
  type RoundWorkspace,
} from "../api/admin-rounds";

type Props = {
  workspace: RoundWorkspace;
  /** Changes with every refresh of the panel, so an open preview never outlives it. */
  refreshCount: number;
  onSessionExpired: () => void;
};

type Preview =
  | { status: "loading" | "error" }
  | { status: "ready"; data: PlayerRanking; readAt: number; refreshCount: number };

function shareText(data: PlayerRanking, scopeLabel: string, readAt: number) {
  return [
    `Ranking LMuML · ${data.seasonName}`,
    `${scopeLabel}, stan z ${formatKickoff(readAt)}`,
    "",
    ...data.entries.map(
      ({ position, displayName, points, exactScores, correctOutcomes }) =>
        `${position}. ${displayName.replace(/\s+/g, " ").trim()} — ${points} pkt | Dokładne: ${exactScores} | 1/X/2: ${correctOutcomes}`,
    ),
  ].join("\n");
}

export function AdminRankingShare(props: Props) {
  const headingId = useId();
  const panelId = useId();
  const [expanded, setExpanded] = useState(false);

  return (
    <section className="admin-panel admin-ranking-share" aria-labelledby={headingId}>
      <div className="admin-sync-heading">
        <h2 id={headingId}>Ranking do udostępnienia</h2>
        <Button
          type="button"
          variant="outline"
          aria-expanded={expanded}
          aria-controls={panelId}
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? "Zwiń podgląd" : "Pokaż podgląd"}
        </Button>
      </div>
      <div id={panelId} hidden={!expanded}>
        {expanded && <RankingPreview {...props} />}
      </div>
    </section>
  );
}

function RankingPreview({ workspace, refreshCount, onSessionExpired }: Props) {
  const scopeId = useId();
  const [scope, setScope] = useState<RankingScope>(null);
  const [preview, setPreview] = useState<Preview>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [copyFeedback, setCopyFeedback] = useState<{ text: string; copied: boolean }>();
  const seasonCode = workspace.season.code;
  const rounds = workspace.rounds.filter(({ status }) => status === RoundStatus.Published);

  useEffect(() => {
    const controller = new AbortController();
    void adminApi.ranking(seasonCode, scope, controller.signal).then(
      (data) => {
        if (controller.signal.aborted) return;
        setPreview({ status: "ready", data, readAt: Date.now(), refreshCount });
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        if (isAdminSessionError(error)) onSessionExpired();
        else setPreview({ status: "error" });
      },
    );
    return () => controller.abort();
  }, [attempt, onSessionExpired, refreshCount, scope, seasonCode]);

  function refresh() {
    setPreview({ status: "loading" });
    setCopyFeedback(undefined);
    setAttempt((value) => value + 1);
  }

  const data = preview.status === "ready" ? preview.data : undefined;
  const target = rounds.find(({ id }) => id === (scope?.roundId ?? scope?.throughRoundId));
  const scopeLabel = target
    ? scope?.throughRoundId
      ? `Do rundy ${target.number}`
      : target.name
    : "Cały sezon";
  const ready = preview.status === "ready" && preview.refreshCount === refreshCount;
  const text =
    ready && preview.data.entries.length
      ? shareText(preview.data, scopeLabel, preview.readAt)
      : "";
  const feedback = copyFeedback?.text === text ? copyFeedback : undefined;

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopyFeedback({ text, copied: true });
    } catch {
      setCopyFeedback({ text, copied: false });
    }
  }

  return (
    <div className="grid min-w-0 gap-3">
      <div className="admin-ranking-controls">
        <div className="admin-field">
          <label htmlFor={scopeId}>Zakres rankingu</label>
          <RankingScopeSelect
            id={scopeId}
            scope={scope}
            rounds={rounds}
            onChange={(selection) => {
              setPreview({ status: "loading" });
              setCopyFeedback(undefined);
              setScope(selection);
            }}
          />
        </div>
        <Button type="button" disabled={!text} onClick={() => void copy()}>
          <ClipboardCopy aria-hidden="true" /> Kopiuj ranking
        </Button>
      </div>
      {preview.status === "loading" && <p role="status">Wczytuję ranking…</p>}
      {preview.status === "error" && (
        <div>
          <p className="admin-error" role="alert">
            Nie udało się pobrać rankingu.
          </p>
          <Button type="button" variant="outline" onClick={refresh}>
            {commonCopy.retry}
          </Button>
        </div>
      )}
      {data && data.entries.length === 0 && (
        <p className="admin-muted">W tym zakresie nie ma rozliczonych typów.</p>
      )}
      {preview.status === "ready" && (
        <p className="admin-muted">
          {ready ? `Stan z ${formatKickoff(preview.readAt)}` : "Odświeżam ranking…"}
        </p>
      )}
      {data && data.entries.length > 0 && (
        <ol className="admin-ranking-preview" aria-label={scopeLabel}>
          {data.entries.map(
            ({ position, displayName, points, exactScores, correctOutcomes }, index) => (
              <li key={index}>
                <span className="admin-muted">{position}.</span>
                <div>
                  <strong>{displayName}</strong>
                  <p className="admin-muted">
                    Dokładne {exactScores} · 1/X/2 {correctOutcomes}
                  </p>
                </div>
                <strong className="admin-ranking-points">{points} pkt</strong>
              </li>
            ),
          )}
        </ol>
      )}
      {feedback?.copied && <p role="status">Ranking skopiowany do schowka.</p>}
      {feedback && !feedback.copied && (
        <label className="admin-field">
          Skopiuj tekst ręcznie
          <textarea
            className="admin-ranking-copy-text"
            rows={5}
            readOnly
            value={text}
            onFocus={(event) => event.currentTarget.select()}
          />
        </label>
      )}
    </div>
  );
}

import { PlayerAccountError } from "@/features/account/api/player-account";
import { HttpStatus, isAccessDeniedStatus } from "@/lib/http-status";
import { commonCopy } from "@/lib/common-copy";
import { History } from "lucide-react";
import { useEffect, useEffectEvent, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { DISPLAY_TIME_ZONE } from "@/features/matches/model/match-presentation";
import { useDialogHistory } from "@/lib/use-dialog-history";
import {
  fetchPredictionChanges,
  PredictionChangeAction,
  type PredictionChange,
} from "../api/player-predictions";

const labels = {
  [PredictionChangeAction.Initial]: "Wcześniejszy typ",
  [PredictionChangeAction.Saved]: "Zapisano",
  [PredictionChangeAction.Changed]: "Zmieniono",
  [PredictionChangeAction.Withdrawn]: "Wycofano",
} satisfies Record<PredictionChangeAction, string>;

const timestamp = new Intl.DateTimeFormat("pl-PL", {
  dateStyle: "medium",
  timeStyle: "medium",
  timeZone: DISPLAY_TIME_ZONE,
});

type Props = { refreshSession: () => void; playerId: string; roundId: string; roundName: string };

function HistoryList({ playerId, roundId, refreshSession }: Props) {
  const recheck = useEffectEvent(refreshSession);
  const [changes, setChanges] = useState<PredictionChange[]>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    fetchPredictionChanges(roundId, playerId, controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) setChanges(data);
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        if (
          error instanceof PlayerAccountError &&
          (isAccessDeniedStatus(error.status) || error.status === HttpStatus.Conflict)
        ) {
          recheck();
          return;
        }
        setFailed(true);
      },
    );
    return () => controller.abort();
  }, [roundId, playerId, attempt]);

  if (failed)
    return (
      <div>
        <p role="alert">Nie udało się pobrać historii typów.</p>
        <Button
          variant="outline"
          type="button"
          onClick={() => {
            setFailed(false);
            setAttempt(attempt + 1);
          }}
        >
          {commonCopy.retry}
        </Button>
      </div>
    );
  if (!changes) return <p role="status">Wczytuję historię…</p>;
  if (!changes.length) return <p>Nie masz jeszcze zapisów w tej rundzie.</p>;
  return (
    <ol
      tabIndex={0}
      aria-label="Zmiany typów"
      className="min-h-0 overflow-y-auto overscroll-contain divide-y divide-border pr-2"
    >
      {changes.map((change, index) => (
        <li key={index} className="grid gap-1 py-3">
          <div className="flex flex-wrap justify-between gap-x-2 text-sm text-muted-foreground">
            <strong
              className={
                change.action === PredictionChangeAction.Withdrawn
                  ? "text-destructive"
                  : "text-primary"
              }
            >
              {labels[change.action]}
            </strong>
            {change.recordedAt ? (
              <time dateTime={change.recordedAt}>
                {timestamp.format(new Date(change.recordedAt))}
              </time>
            ) : (
              "Brak daty zapisu"
            )}
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="min-w-0 wrap-anywhere">
              {change.homeName} — {change.awayName}
            </span>
            <strong className="shrink-0 tabular-nums">
              {change.homeGoals} : {change.awayGoals}
            </strong>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function PredictionHistoryDialog(props: Props) {
  const { open, changeOpen, onCloseAutoFocus } = useDialogHistory();
  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" className="min-h-11">
          <History aria-hidden="true" /> Historia typów
        </Button>
      </DialogTrigger>
      <DialogContent
        className="max-h-[90dvh] grid-rows-[auto_auto_minmax(0,1fr)] overflow-y-auto"
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <DialogTitle>Historia typów</DialogTitle>
        <DialogDescription>
          {props.roundName} · Tylko Twoje zapisy, od najnowszego. Czas polski.
        </DialogDescription>
        <HistoryList key={`${props.playerId}:${props.roundId}`} {...props} />
      </DialogContent>
    </Dialog>
  );
}

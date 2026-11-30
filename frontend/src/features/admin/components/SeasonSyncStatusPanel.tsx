import { useEffect, useId, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DISPLAY_TIME_ZONE } from "@/features/matches/model/match-presentation";
import {
  adminApi,
  AdminApiError,
  isAdminSessionError,
  ManualSyncKind,
  ManualSyncState,
  SyncAttemptOutcome,
  type SeasonSyncStatus,
} from "../api/admin-rounds";

const dateTime = new Intl.DateTimeFormat("pl-PL", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: DISPLAY_TIME_ZONE,
});

type LoadState = { status: "loading" | "error" } | { status: "ready"; data: SeasonSyncStatus };

const manualActions = [
  { kind: ManualSyncKind.Results, label: "Pobierz wyniki" },
  { kind: ManualSyncKind.Standings, label: "Pobierz tabelę" },
];

const manualStates = {
  [ManualSyncState.Queued]: "W kolejce",
  [ManualSyncState.Running]: "Trwa pobieranie",
  [ManualSyncState.Succeeded]: "Ukończono",
  [ManualSyncState.Failed]: "Pobranie nieudane",
  [ManualSyncState.Limited]: "Osiągnięto limit zapytań",
};

function isSyncPending(state: ManualSyncState | undefined) {
  return state === ManualSyncState.Queued || state === ManualSyncState.Running;
}

function SyncTime({ instant }: { instant: string }) {
  return <time dateTime={instant}>{dateTime.format(new Date(instant))}</time>;
}

function SyncFacts({ lastSuccessfulAt, lastAttempt }: SeasonSyncStatus) {
  const failed = lastAttempt?.outcome === SyncAttemptOutcome.Failed;
  return (
    <dl className="admin-sync-facts">
      <div>
        <dt className="admin-muted">Ostatnie udane pobranie wyników</dt>
        <dd>
          {lastSuccessfulAt ? <SyncTime instant={lastSuccessfulAt} /> : "Brak danych o pobraniu"}
        </dd>
      </div>
      <div>
        <dt className="admin-muted">Ostatnia zakończona próba automatyczna</dt>
        <dd>
          {lastAttempt ? (
            <>
              <strong className="admin-sync-outcome" data-outcome={lastAttempt.outcome}>
                {failed ? "Nieudana" : "Udana"}
              </strong>
              <span className="admin-muted">
                Start · <SyncTime instant={lastAttempt.startedAt} />
              </span>
              <span className="admin-muted">
                Koniec · <SyncTime instant={lastAttempt.finishedAt} />
              </span>
            </>
          ) : (
            "Brak zapisanej próby"
          )}
        </dd>
      </div>
    </dl>
  );
}

export function SeasonSyncStatusPanel({
  seasonCode,
  csrfToken,
  onSessionExpired,
}: {
  seasonCode: string;
  csrfToken: string;
  onSessionExpired: () => void;
}) {
  const headingId = useId();
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [reload, setReload] = useState(0);
  const [sending, setSending] = useState<ManualSyncKind | null>(null);
  const [message, setMessage] = useState("");
  const manual = state.status === "ready" ? state.data.manual : undefined;

  useEffect(() => {
    const controller = new AbortController();
    void adminApi
      .seasonSyncStatus(seasonCode, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setState({ status: "ready", data });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (isAdminSessionError(error)) onSessionExpired();
        else setState({ status: "error" });
      });
    return () => controller.abort();
  }, [onSessionExpired, reload, seasonCode]);

  useEffect(() => {
    if (!manual?.available || !manual.requests.some(({ state }) => isSyncPending(state))) return;
    const timeout = window.setTimeout(() => setReload((value) => value + 1), 4_000);
    return () => window.clearTimeout(timeout);
  }, [manual]);

  function refresh() {
    setState({ status: "loading" });
    setReload((value) => value + 1);
  }

  async function queue(kind: ManualSyncKind) {
    if (sending || !manual?.available) return;
    setSending(kind);
    setMessage("");
    try {
      await adminApi.queueManualSync(csrfToken, seasonCode, kind);
      setMessage("Dodano synchronizację do kolejki.");
      refresh();
    } catch (error) {
      if (isAdminSessionError(error)) {
        onSessionExpired();
        return;
      }
      setMessage(
        error instanceof AdminApiError && error.status === 409
          ? "To pobranie jest już w kolejce lub trwa."
          : "Nie udało się zlecić pobrania. Odśwież status i spróbuj ponownie.",
      );
      refresh();
    } finally {
      setSending(null);
    }
  }

  return (
    <section className="admin-panel admin-sync" aria-labelledby={headingId}>
      <div className="admin-sync-heading">
        <h2 id={headingId}>Synchronizacja wyników</h2>
        <Button
          type="button"
          variant="outline"
          disabled={state.status === "loading"}
          onClick={refresh}
        >
          <RefreshCw aria-hidden="true" /> Odśwież status
        </Button>
      </div>
      <div aria-live="polite" aria-atomic="true">
        {state.status === "loading" && (
          <p className="admin-muted">Sprawdzam status synchronizacji…</p>
        )}
        {state.status === "ready" && <SyncFacts {...state.data} />}
      </div>
      {manual && (
        <div className="admin-manual-sync">
          {manualActions.map(({ kind, label }) => {
            const latest = manual.requests.find((request) => request.kind === kind);
            return (
              <div key={kind}>
                <Button
                  type="button"
                  variant="outline"
                  disabled={!manual.available || sending !== null || isSyncPending(latest?.state)}
                  onClick={() => void queue(kind)}
                >
                  {sending === kind ? "Zlecam pobranie…" : label}
                </Button>
                {latest && (
                  <p className="admin-muted" role="status">
                    {manualStates[latest.state]} · <SyncTime instant={latest.changedAt} />
                  </p>
                )}
              </div>
            );
          })}
          {!manual.available && (
            <p className="admin-muted">
              Ręczne pobranie jest dostępne dla sezonów z API-Football przy działającej
              synchronizacji.
            </p>
          )}
        </div>
      )}
      {message && <p role="status">{message}</p>}
      {state.status === "error" && (
        <p className="admin-error" role="alert">
          Nie udało się wczytać statusu synchronizacji. Spróbuj ponownie.
        </p>
      )}
    </section>
  );
}

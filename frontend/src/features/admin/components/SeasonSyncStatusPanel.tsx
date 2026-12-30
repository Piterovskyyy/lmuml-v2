import { useCallback, useEffect, useId, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { FootballMonitorPanel } from "./FootballMonitorPanel";
import { Button } from "@/components/ui/button";
import { DISPLAY_TIME_ZONE } from "@/features/matches/model/match-presentation";
import { HttpStatus } from "@/lib/http-status";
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

enum LoadStatus {
  Loading = "loading",
  Ready = "ready",
  Error = "error",
}

type LoadState =
  | { status: LoadStatus.Loading | LoadStatus.Error; data?: SeasonSyncStatus }
  | { status: LoadStatus.Ready; data: SeasonSyncStatus };

const pollIntervalMs = 4_000;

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
} satisfies Record<ManualSyncState, string>;

function isSyncPending(state: ManualSyncState | undefined) {
  return state === ManualSyncState.Queued || state === ManualSyncState.Running;
}

function SyncTime({ instant }: { instant: string }) {
  return <time dateTime={instant}>{dateTime.format(new Date(instant))}</time>;
}

function SkippedFixtures({ count, matches }: NonNullable<SeasonSyncStatus["skippedFixtures"]>) {
  return (
    <p>
      <strong className="font-semibold">
        Mecze pominięte przy ostatnim pobraniu terminarza: {count}.
      </strong>{" "}
      Pozostałe zapisano. Pominięte wrócą same przy następnym pobraniu, gdy dostawca poda poprawne
      dane.
      {matches.length > 0 && ` Ostatnie pobranie nie potwierdziło: ${matches.join(", ")}.`}
    </p>
  );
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
  onSessionExpired: (lostOperation?: string) => void;
}) {
  const headingId = useId();
  const [state, setState] = useState<LoadState>({ status: LoadStatus.Loading });
  const [reload, setReload] = useState(0);
  const [sending, setSending] = useState<ManualSyncKind | null>(null);
  const [message, setMessage] = useState("");
  const pendingWrite = useRef(false);
  const awaitingQueueStatus = useRef(false);
  const manual = state.data?.manual;
  const monitor = state.data?.monitor;
  const details = manual?.requests.find((row) => row.kind === ManualSyncKind.Details);

  useEffect(() => {
    const controller = new AbortController();
    void adminApi
      .seasonSyncStatus(seasonCode, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        awaitingQueueStatus.current = false;
        setState({ status: LoadStatus.Ready, data });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (isAdminSessionError(error)) onSessionExpired();
        else setState((previous) => ({ status: LoadStatus.Error, data: previous.data }));
      });
    return () => controller.abort();
  }, [onSessionExpired, reload, seasonCode]);

  const refresh = useCallback(() => {
    setState((previous) => ({ status: LoadStatus.Loading, data: previous.data }));
    setReload((value) => value + 1);
  }, []);

  const hasPendingSync =
    manual?.available && manual.requests.some(({ state }) => isSyncPending(state));
  useEffect(() => {
    if (state.status === LoadStatus.Loading) return;
    const interval = hasPendingSync || awaitingQueueStatus.current ? pollIntervalMs : 60_000;
    const check = () => {
      if (!document.hidden) refresh();
    };
    const timeout = window.setTimeout(check, interval);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearTimeout(timeout);
      document.removeEventListener("visibilitychange", check);
    };
  }, [hasPendingSync, refresh, state]);

  async function queue(kind: ManualSyncKind) {
    if (pendingWrite.current || state.status !== LoadStatus.Ready || !manual?.available) return;
    const latest = manual.requests.find((request) => request.kind === kind);
    if (isSyncPending(latest?.state)) return;
    pendingWrite.current = true;
    setSending(kind);
    setMessage("");
    try {
      await adminApi.queueManualSync(csrfToken, seasonCode, kind);
      awaitingQueueStatus.current = true;
      setMessage("Dodano synchronizację do kolejki.");
      refresh();
    } catch (error) {
      if (isAdminSessionError(error)) {
        onSessionExpired("Pobranie nie zostało zlecone.");
        return;
      }
      setMessage(
        error instanceof AdminApiError && error.status === HttpStatus.Conflict
          ? "To pobranie jest już w kolejce lub brak nowych danych do uzupełnienia."
          : "Nie udało się zlecić pobrania. Odśwież status i spróbuj ponownie.",
      );
      refresh();
    } finally {
      pendingWrite.current = false;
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
          disabled={state.status === LoadStatus.Loading}
          onClick={refresh}
        >
          <RefreshCw aria-hidden="true" /> Odśwież status
        </Button>
      </div>
      <div className="grid gap-3" aria-live="polite" aria-atomic="true">
        {state.status === LoadStatus.Loading && !state.data && (
          <p className="admin-muted">Sprawdzam status synchronizacji…</p>
        )}
        {!!state.data?.staleFixtures && (
          <p role="alert" className="font-semibold text-destructive">
            Brak aktualizacji od ponad 5 minut. Liczba spotkań bez świeżego wyniku:{" "}
            {state.data.staleFixtures}. Sprawdź synchronizację wyników na żywo.
          </p>
        )}
        {!!state.data?.skippedFixtures?.count && (
          <SkippedFixtures {...state.data.skippedFixtures} />
        )}
        {state.data && <SyncFacts {...state.data} />}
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
                  disabled={
                    state.status !== LoadStatus.Ready ||
                    !manual.available ||
                    sending !== null ||
                    isSyncPending(latest?.state)
                  }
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
      {monitor && (
        <FootballMonitorPanel
          data={monitor}
          action={
            <div className="monitor-action">
              <Button
                type="button"
                variant="outline"
                disabled={
                  state.status !== LoadStatus.Ready ||
                  !manual?.available ||
                  sending !== null ||
                  isSyncPending(details?.state) ||
                  !monitor.coverage.eligible ||
                  monitor.manualReserved >= monitor.manualCap
                }
                onClick={() => void queue(ManualSyncKind.Details)}
              >
                {sending === ManualSyncKind.Details ? "Zlecam pobranie…" : "Uzupełnij braki"}
              </Button>
              {details && (
                <p role="status">
                  {manualStates[details.state]} · <SyncTime instant={details.changedAt} />
                </p>
              )}
              {!manual?.available && monitor.coverage.eligible > 0 && (
                <p>Uruchom proces ręcznej synchronizacji, aby pobrać dane.</p>
              )}
              {monitor.manualReserved >= monitor.manualCap && (
                <p>Wyczerpano dzisiejszy limit ręcznych zapytań.</p>
              )}
            </div>
          }
        />
      )}
      {state.status === LoadStatus.Error && (
        <p className="admin-error" role="alert">
          {state.data
            ? "Nie udało się odświeżyć statusu synchronizacji. Pokazuję ostatni odczyt."
            : "Nie udało się wczytać statusu synchronizacji. Spróbuj ponownie."}
        </p>
      )}
    </section>
  );
}

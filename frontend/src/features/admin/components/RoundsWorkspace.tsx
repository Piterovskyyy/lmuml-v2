import { FieldSelect } from "@/components/ui/field-select";
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { commonCopy } from "@/lib/common-copy";
import { HttpStatus } from "@/lib/http-status";
import {
  AdminApiError,
  adminApi,
  isAdminSessionError,
  RoundConflictCode,
  type AdminRound,
  type AdminSeason,
  type RoundWorkspace,
  type SaveDraft,
} from "../api/admin-rounds";
import { RoundActionKind, type RoundAction } from "../model/round-action";
import { ActiveSeasonControl } from "./ActiveSeasonControl";
import { AdminRankingShare } from "./AdminRankingShare";
import { NextRound, type RoundApproval } from "./NextRound";
import { RoundBuilder, type RoundSelection } from "./RoundBuilder";
import { SavedRounds } from "./SavedRounds";
import { SeasonSyncStatusPanel } from "./SeasonSyncStatusPanel";

const conflictMessages: Record<RoundConflictCode, string> = {
  [RoundConflictCode.NoConfirmedKickoff]:
    "Żaden mecz tej rundy nie ma jeszcze potwierdzonej godziny. Opublikujesz ją, gdy terminarz poda choć jedną. Nic się nie zmieniło.",
  [RoundConflictCode.StaleDraft]:
    "Skład bloku zmienił się od zapisu. Odśwież dane, usuń szkic i wybierz aktualne bloki ponownie.",
  [RoundConflictCode.MatchStarted]:
    "Mecz już się rozpoczął lub minął jego termin. Nie dodano żadnego meczu do typowania. Bloku z takim meczem nie można opublikować nawet częściowo. Odśwież dane. Szkic z kilkoma blokami możesz usunąć i zapisać na nowo bez tego bloku.",
};

type RunOutcome<T> = {
  success: string | ((result: T) => string);
  lost: string;
  resetBuilder?: boolean;
};

const published = ({ name }: AdminRound) => `${name} została opublikowana.`;

type WorkspaceChoices = { seasonCode: string; selections: Record<string, RoundSelection> };

export const noChoices: WorkspaceChoices = { seasonCode: "", selections: {} };

export function RoundsWorkspace({
  csrfToken,
  choices,
  onChoicesChange,
  onSessionExpired,
}: {
  csrfToken: string;
  choices: WorkspaceChoices;
  onChoicesChange: Dispatch<SetStateAction<WorkspaceChoices>>;
  onSessionExpired: (lostOperation?: string) => void;
}) {
  const [seasons, setSeasons] = useState<AdminSeason[] | null>(null);
  const { seasonCode, selections } = choices;
  function keepSelection(selection: RoundSelection) {
    onChoicesChange((previous) => ({
      ...previous,
      selections: { ...previous.selections, [seasonCode]: selection },
    }));
  }
  const [data, setData] = useState<RoundWorkspace | null>(null);
  const [reload, setReload] = useState(0);
  const [seasonReload, setSeasonReload] = useState(0);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [refreshRequired, setRefreshRequired] = useState(false);
  const pendingWrite = useRef(false);
  const notice = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if ((!message && !error) || busy) return;
    const frame = requestAnimationFrame(() => {
      notice.current?.focus({ preventScroll: true });
      notice.current?.scrollIntoView?.({ block: "center" });
    });
    return () => cancelAnimationFrame(frame);
  }, [message, error, busy]);

  useEffect(() => {
    const controller = new AbortController();
    void adminApi
      .seasons(controller.signal)
      .then((available) => {
        if (controller.signal.aborted) return;
        const requestedSeason = new URLSearchParams(location.search).get("season");
        const find = (code: string | null) => available.find((season) => season.code === code);
        setSeasons(available);
        onChoicesChange((previous) => {
          const initial = find(previous.seasonCode) ?? find(requestedSeason) ?? available[0];
          return { ...previous, seasonCode: initial?.code ?? "" };
        });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (isAdminSessionError(error)) onSessionExpired();
        else setError("Nie udało się wczytać sezonów. Spróbuj ponownie.");
      });
    return () => controller.abort();
  }, [onChoicesChange, onSessionExpired, seasonReload]);

  useEffect(() => {
    if (!seasonCode) return;
    const controller = new AbortController();
    void adminApi
      .rounds(seasonCode, controller.signal)
      .then((workspace) => {
        if (!controller.signal.aborted) {
          setData(workspace);
          setRefreshRequired(false);
        }
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (isAdminSessionError(error)) onSessionExpired();
        else setError("Nie udało się wczytać bloków i kolejek. Spróbuj ponownie.");
      });
    return () => controller.abort();
  }, [onSessionExpired, reload, seasonCode]);

  function reloadWorkspace() {
    setError("");
    setRefreshRequired(true);
    setReload((value) => value + 1);
  }

  async function run<T>(
    operation: () => Promise<T>,
    { success, lost, resetBuilder = false }: RunOutcome<T>,
  ) {
    if (pendingWrite.current) return;
    pendingWrite.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const result = await operation();
      if (resetBuilder) {
        keepSelection({ selectedKeys: [] });
        setData(null);
      }
      setMessage(typeof success === "string" ? success : success(result));
      reloadWorkspace();
    } catch (error) {
      if (isAdminSessionError(error)) onSessionExpired(lost);
      else if (
        error instanceof AdminApiError &&
        (error.status === HttpStatus.NotFound || error.status === HttpStatus.Conflict)
      ) {
        setRefreshRequired(true);
        setError(
          error.code
            ? conflictMessages[error.code]
            : "Dane rundy się zmieniły albo blok jest już zajęty. Odśwież widok przed kolejną próbą.",
        );
      } else if (error instanceof AdminApiError && error.status === HttpStatus.BadRequest) {
        setError("Sprawdź numer rundy i wybrane bloki.");
      } else {
        setRefreshRequired(true);
        setError("Nie udało się potwierdzić operacji. Odśwież widok i sprawdź zapisane rundy.");
      }
    } finally {
      pendingWrite.current = false;
      setBusy(false);
    }
  }

  function save(draft: SaveDraft) {
    void run(() => adminApi.save(csrfToken, draft), {
      success: "Szkic został zapisany.",
      lost: "Szkic nie został zapisany.",
      resetBuilder: true,
    });
  }

  function approve({ proposal: { draftId, number }, groups }: RoundApproval) {
    void run(
      () =>
        draftId
          ? adminApi.publish(csrfToken, draftId, groups)
          : adminApi.approve(csrfToken, { seasonCode, number, groups }),
      {
        success: published,
        lost: `Runda ${number} nie została opublikowana.`,
      },
    );
  }

  function changeRound(action: RoundAction) {
    switch (action.kind) {
      case RoundActionKind.Publish:
        void run(() => adminApi.publish(csrfToken, action.id, action.groups), {
          success: published,
          lost: "Runda nie została opublikowana.",
        });
        break;
      case RoundActionKind.Discard:
        void run(() => adminApi.discard(csrfToken, action.id), {
          success: "Szkic został usunięty.",
          lost: "Szkic nie został usunięty.",
        });
        break;
      case RoundActionKind.AttachFinal:
        void run(() => adminApi.attachFinal(csrfToken, action.id, action.matchId), {
          success: "Finał został dodany.",
          lost: "Finał nie został dodany.",
        });
        break;
    }
  }

  if (!seasons) {
    return error ? (
      <div>
        <p role="alert" className="admin-error">
          {error}
        </p>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setError("");
            setSeasonReload((value) => value + 1);
          }}
        >
          {commonCopy.retry}
        </Button>
      </div>
    ) : (
      <p role="status">Wczytuję sezony…</p>
    );
  }

  if (seasons.length === 0) return <p>Brak sezonów w katalogu.</p>;

  const selectedSeason = seasons.find((season) => season.code === seasonCode);

  return (
    <>
      <p className="admin-muted">
        Zatwierdź proponowaną rundę albo ułóż własną z całych bloków meczowych.
      </p>
      <div className="admin-season-controls">
        <label className="admin-field">
          Sezon
          <FieldSelect
            label="Sezon"
            value={seasonCode}
            disabled={busy}
            onChange={(next) => {
              setData(null);
              setError("");
              setMessage("");
              setRefreshRequired(false);
              onChoicesChange((previous) => ({ ...previous, seasonCode: next }));
            }}
            options={seasons.map((season) => ({ value: season.code, label: season.name }))}
          />
        </label>
        <Button type="button" variant="outline" disabled={busy} onClick={reloadWorkspace}>
          <RefreshCw aria-hidden="true" /> Odśwież dane
        </Button>
      </div>
      {message && (
        <p ref={notice} tabIndex={-1} className="admin-success" role="status">
          {message}
        </p>
      )}
      {error && (
        <p ref={notice} tabIndex={-1} className="admin-error" role="alert">
          {error}
        </p>
      )}
      {data && <NextRound workspace={data} busy={busy || refreshRequired} onApprove={approve} />}
      {selectedSeason && (
        <>
          <ActiveSeasonControl
            season={selectedSeason}
            seasons={seasons}
            csrfToken={csrfToken}
            onSessionExpired={onSessionExpired}
          />
          <SeasonSyncStatusPanel
            key={seasonCode}
            seasonCode={seasonCode}
            csrfToken={csrfToken}
            onSessionExpired={onSessionExpired}
            onResultsImported={reloadWorkspace}
          />
        </>
      )}
      {data ? (
        <>
          <AdminRankingShare
            workspace={data}
            refreshCount={reload}
            onSessionExpired={onSessionExpired}
          />
          <div className="admin-workspace">
            <RoundBuilder
              selection={selections[seasonCode] ?? { selectedKeys: [] }}
              onSelectionChange={keepSelection}
              workspace={data}
              busy={busy || refreshRequired}
              onSave={save}
            />
            <SavedRounds workspace={data} busy={busy || refreshRequired} onAction={changeRound} />
          </div>
        </>
      ) : (
        !error && <p role="status">Wczytuję bloki meczowe…</p>
      )}
    </>
  );
}

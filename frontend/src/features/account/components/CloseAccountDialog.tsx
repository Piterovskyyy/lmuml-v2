import { useEffect, useRef, useState, type FormEvent } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { clearLastVisit } from "@/features/home/model/last-visit";
import { clearPlayerDrafts } from "@/features/predictions/model/round-draft-store";
import { HttpStatus } from "@/lib/http-status";
import { playerAccountApi, PlayerAccountError, type PlayerSession } from "../api/player-account";
import { PlayerPasswordInput } from "./PlayerPasswordInput";

type Props = {
  session: Extract<PlayerSession, { authenticated: true }>;
  disabled: boolean;
  onFinish: (closed: boolean) => void;
};

export function CloseAccountDialog({ session, disabled, onFinish }: Props) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const passwordField = useRef<HTMLInputElement>(null);

  // The field is disabled while the request runs, so it has to get the focus back.
  useEffect(() => {
    if (error) passwordField.current?.focus();
  }, [error]);

  async function closeAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const password = String(new FormData(form).get("currentPassword") ?? "");
    setError("");
    setBusy(true);
    try {
      await playerAccountApi.closeAccount(session.csrfToken, session.player.id, password);
    } catch (failure) {
      setBusy(false);
      form.reset();
      const status = failure instanceof PlayerAccountError ? failure.status : undefined;
      if (
        status === HttpStatus.Conflict ||
        status === HttpStatus.Forbidden ||
        status === HttpStatus.Unauthorized
      ) {
        onFinish(false);
        return;
      }
      setError(
        status === HttpStatus.UnprocessableContent
          ? "Obecne hasło jest nieprawidłowe."
          : "Nie udało się potwierdzić usunięcia. Odśwież stronę i sprawdź stan konta.",
      );
      return;
    }
    clearPlayerDrafts(session.player.id);
    clearLastVisit(session.player.id);
    onFinish(true);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) {
          setOpen(next);
          setError("");
        }
      }}
    >
      <DialogTrigger asChild>
        <Button type="button" disabled={disabled} variant="ghost" className="text-destructive">
          <Trash2 aria-hidden="true" /> Usuń konto
        </Button>
      </DialogTrigger>
      <DialogContent
        className="max-h-[90dvh] overflow-y-auto"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          passwordField.current?.focus();
        }}
      >
        <DialogTitle>Usunąć konto gracza?</DialogTitle>
        <DialogDescription className="break-words">
          Konto {session.player.displayName} zostanie usunięte bezpowrotnie. Wylogujemy Cię na
          wszystkich urządzeniach i usuniemy historię zmian. Twoje zapisane typy i punkty pozostaną
          w grze pod losową nazwą.
        </DialogDescription>
        <form className="player-account-form" onSubmit={closeAccount}>
          <label htmlFor="close-password">Obecne hasło</label>
          <PlayerPasswordInput
            ref={passwordField}
            id="close-password"
            name="currentPassword"
            autoComplete="current-password"
            required
            disabled={busy}
          />
          {error && (
            <p role="alert" className="player-account-field-error">
              {error}
            </p>
          )}
          <Button
            type="submit"
            className="min-h-12 bg-destructive text-background hover:bg-destructive/90"
            disabled={busy}
          >
            {busy ? "Usuwanie…" : "Usuń konto na zawsze"}
          </Button>
          <Button type="button" variant="outline" disabled={busy} onClick={() => setOpen(false)}>
            Anuluj
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

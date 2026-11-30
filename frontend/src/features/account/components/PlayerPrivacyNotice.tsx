import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

export function PlayerPrivacyNotice({ disabled }: { disabled: boolean }) {
  return (
    <div className="player-privacy-notice">
      <label>
        <input type="checkbox" name="privacyNoticeRead" required disabled={disabled} />
        Potwierdzam zapoznanie się z polityką prywatności.
      </label>
      <Dialog>
        <DialogTrigger asChild>
          <Button type="button" variant="link" className="player-privacy-link">
            Polityka prywatności
          </Button>
        </DialogTrigger>
        <DialogContent className="player-privacy-dialog">
          <DialogTitle>Prywatność w LMuML</DialogTitle>
          <DialogDescription>Jak korzystamy z danych konta i typów.</DialogDescription>
          <div className="player-privacy-details">
            <section>
              <h3>Konto i logowanie</h3>
              <p>
                Adres e-mail służy do logowania i odzyskiwania hasła. Hasło przechowujemy w postaci
                skrótu. Ciasteczko sesji pozwala pozostać zalogowanym.
              </p>
            </section>
            <section>
              <h3>Nazwa gracza, typy i punkty</h3>
              <p>
                Nazwa gracza może być widoczna publicznie w rankingu i w typach graczy. Typy
                udostępniamy po rozpoczęciu poszczególnych meczów. Punkty wynikają z zapisanych
                typów i rezultatów spotkań.
              </p>
            </section>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { focusPageOnClose, useDialogHistory } from "@/lib/use-dialog-history";
import "./privacy-policy.css";

/** Opens the policy over the page, so nothing typed in a form is lost. */
export function PrivacyPolicy() {
  const { open, changeOpen, openedAt } = useDialogHistory();

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="link" className="player-privacy-link">
          Polityka prywatności
        </Button>
      </DialogTrigger>
      <DialogContent
        className="player-privacy-dialog"
        onCloseAutoFocus={(event) => {
          if (openedAt.current !== window.location.hash) focusPageOnClose(event);
        }}
      >
        <DialogTitle>Prywatność w LMuML</DialogTitle>
        <DialogDescription>Jak korzystamy z danych konta i typów.</DialogDescription>
        <div className="player-privacy-details">
          <section>
            <h3>Konto i logowanie</h3>
            <p>
              Adres e-mail służy do logowania i odzyskiwania hasła. Hasło przechowujemy w postaci
              skrótu. Zwykła sesja wygasa po 30 minutach bez połączenia z serwerem. Automatyczne
              odświeżanie wyników też może ją przedłużyć. Na wspólnym urządzeniu wyloguj się po
              grze. Wylogowanie usuwa lokalne szkice tego konta w tej przeglądarce. Jeśli wybierzesz
              „Zapamiętaj mnie”, zapiszemy w tej przeglądarce ciasteczko logowania na 30 dni. W
              zakładce Konto możesz wylogować się tutaj lub na wszystkich urządzeniach.
            </p>
          </section>
          <section>
            <h3>Nazwa gracza, typy i punkty</h3>
            <p>
              Nazwa gracza może być widoczna publicznie w rankingu i w typach graczy. Typy
              udostępniamy po rozpoczęciu poszczególnych meczów. Punkty wynikają z zapisanych typów
              i rezultatów spotkań. W historii swojej rundy zobaczysz zapisane wyniki, poprawki i
              wycofania. Inni gracze nie widzą tej historii.
            </p>
          </section>
          <section>
            <h3>Usunięcie konta</h3>
            <p>
              W zakładce Konto wybierz „Usuń konto” i potwierdź hasłem. Usuniemy e-mail, nazwę, dane
              logowania i historię zmian. Zapisane typy i punkty pozostaną pod losową nazwą,
              powiązane jednym identyfikatorem gracza. Po zakończeniu meczów nadal naliczymy punkty
              za te typy. Dane w starszych kopiach zapasowych mogą pozostać do czasu wygaśnięcia
              tych kopii.
            </p>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}

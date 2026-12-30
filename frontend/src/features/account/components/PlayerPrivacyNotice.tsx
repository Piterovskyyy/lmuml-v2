import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useDialogHistory } from "@/lib/use-dialog-history";
import { AccountField, fieldAria, type AccountFieldIssue } from "../account-field";
import { AccountFieldError } from "./AccountFieldError";

export function PlayerPrivacyNotice({
  disabled,
  issue,
}: {
  disabled: boolean;
  issue: AccountFieldIssue | null;
}) {
  const { open, changeOpen } = useDialogHistory();

  return (
    <div className="player-privacy-notice">
      <label>
        <Checkbox
          name={AccountField.PrivacyNotice}
          required
          disabled={disabled}
          {...fieldAria(AccountField.PrivacyNotice, issue)}
        />
        Potwierdzam zapoznanie się z polityką prywatności.
      </label>
      <AccountFieldError field={AccountField.PrivacyNotice} issue={issue} />
      <Dialog open={open} onOpenChange={changeOpen}>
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
                skrótu. Zwykła sesja wygasa po 30 minutach bez połączenia z serwerem. Automatyczne
                odświeżanie wyników też może ją przedłużyć. Na wspólnym urządzeniu wyloguj się po
                grze. Wylogowanie usuwa lokalne szkice tego konta w tej przeglądarce. Jeśli
                wybierzesz „Zapamiętaj mnie”, zapiszemy w tej przeglądarce ciasteczko logowania na
                30 dni. W zakładce Konto możesz wylogować się tutaj lub na wszystkich urządzeniach.
              </p>
            </section>
            <section>
              <h3>Nazwa gracza, typy i punkty</h3>
              <p>
                Nazwa gracza może być widoczna publicznie w rankingu i w typach graczy. Typy
                udostępniamy po rozpoczęciu poszczególnych meczów. Punkty wynikają z zapisanych
                typów i rezultatów spotkań. W historii swojej rundy zobaczysz zapisane wyniki,
                poprawki i wycofania. Inni gracze nie widzą tej historii.
              </p>
            </section>
            <section>
              <h3>Usunięcie konta</h3>
              <p>
                W zakładce Konto wybierz „Usuń konto” i potwierdź hasłem. Usuniemy e-mail, nazwę,
                dane logowania i historię zmian. Zapisane typy i punkty pozostaną pod losową nazwą,
                powiązane jednym identyfikatorem gracza. Po zakończeniu meczów nadal naliczymy
                punkty za te typy. Dane w starszych kopiach zapasowych mogą pozostać do czasu
                wygaśnięcia tych kopii.
              </p>
            </section>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

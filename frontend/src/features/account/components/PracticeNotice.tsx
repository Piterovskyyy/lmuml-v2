import { Button } from "@/components/ui/button";
import { PRACTICE_HREF } from "@/features/matches/model/season-selection";

export function PracticeNotice() {
  return (
    <section className="grid gap-4" aria-label="Wersja pokazowa">
      <h2 className="text-xl font-bold">Wypróbuj grę bez konta</h2>
      <p>
        W tej wersji pokazowej nie można się logować ani rejestrować. Typy treningowe znikną po
        odświeżeniu strony i nie wpłyną na ranking.
      </p>
      <Button asChild>
        <a href={PRACTICE_HREF}>Wypróbuj typowanie</a>
      </Button>
    </section>
  );
}

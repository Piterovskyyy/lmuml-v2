import { Button } from "@/components/ui/button";
import { PORTFOLIO_SEASON_CODE, PRACTICE_HREF } from "@/features/matches/model/season-selection";
import { predictionSignInHref, registrationHref } from "@/lib/player-routes";

export function GuestHeader({
  seasonCode,
  roundId,
  offerAccount,
  seasonResult,
}: {
  seasonCode?: string;
  /** The round to open after signing in. */
  roundId?: string;
  offerAccount: boolean;
  /** Set after the final of the season. */
  seasonResult?: string;
}) {
  return (
    <header>
      <h1 id="home-title" className="page-title">
        Typuj wyniki meczów ze znajomymi
      </h1>
      <p className="home-lead">
        Wpisujesz wynik przed meczem. Im bliżej prawdziwego, tym więcej punktów, najwyżej 10.
        {seasonResult && ` ${seasonResult}`}
      </p>
      {!offerAccount ? null : seasonCode === PORTFOLIO_SEASON_CODE ? (
        <div className="home-actions">
          <Button asChild>
            <a href={PRACTICE_HREF}>Wypróbuj typowanie</a>
          </Button>
          <p>Ćwicz bez konta. Typy znikną po odświeżeniu strony.</p>
        </div>
      ) : (
        <p className="home-actions">
          <Button asChild>
            <a href={registrationHref(roundId)}>Załóż konto</a>
          </Button>
          <Button asChild variant="outline">
            <a href={predictionSignInHref(roundId)}>Zaloguj się</a>
          </Button>
        </p>
      )}
    </header>
  );
}

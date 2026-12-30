import { PredictionWriteStatus, type PredictionFeedback } from "./prediction-status";

export const predictionCopy = {
  save: "Zapisz typy",
  signIn: "Zaloguj się",
  selectRound: "Wybierz rundę",
  loadingRounds: "Wczytuję rundy…",
  closed: "Typowanie zamknięte",
  postponed: "Czekamy na nowy termin meczu.",
  postponedDraft: "Nie zapisano zmian. Szkic wróci po ponownym otwarciu typowania.",
  cancelled: "Za odwołany mecz nie przyznajemy punktów.",
  cancelledDraft: "Nie zapisano zmian. Za odwołany mecz nie przyznajemy punktów.",
  awarded: "Walkower pomijamy w punktacji i statystykach typów.",
  alreadyRevealed: "Typy zostały już ujawnione. Zmiana terminu nie otwiera typowania.",
  alreadyRevealedDraft: "Nie zapisano zmian. Typy zostały już ujawnione.",
  lockedDraft: "Mecz został zamknięty przed zapisaniem zmian.",
  matchDetails: "Szczegóły meczu",
  lineupsReady: "Składy już są",
  noPick: "Brak typu",
  matchUnavailable: "Mecz nie należy już do tej rundy.",
  participantsChanged: "Zmieniono drużyny w tym meczu. Typ wymaga ponownego wpisania.",
  reviewDraft: "Sprawdź aktualny zapis przed wysłaniem szkicu.",
  reviewSavedScore: (home: number, away: number) => `Aktualny zapis: ${home} : ${away}.`,
  reviewNoSavedScore: "Obecnie brak zapisanego typu.",
  confirmDraft: "Potwierdź swój szkic",
  previousPick: (home: number, away: number) =>
    `Poprzedni typ dla wcześniejszych drużyn to ${home} : ${away}.`,
  previousPickClosed: "Poprzedni typ dotyczył innej pary drużyn i nie został rozliczony.",
  savedCount: "Zapisane typy",
  closedWithoutPick: "Zamknięte bez typu",
  missingCount: (count: number) => `Do uzupełnienia (${count})`,
  noMissingPicks: "Wszystkie otwarte mecze mają zapisany typ.",
  noOpenMatches: "W tej rundzie nie ma już meczów otwartych do typowania.",
  unsavedCount: (count: number) => `Niezapisane typy: ${count}`,
  readyToSave: (count: number) => `Gotowe do zapisania: ${count}.`,
  /** Matches without any saved pick, and those where an earlier pick still counts. */
  missedKickoff: (picks: number | string, changes: number | string) =>
    [
      picks && `Nie zapisano przed meczem: ${picks}.`,
      changes && `Nie zapisano zmiany przed meczem: ${changes}. Liczy się poprzedni typ.`,
    ]
      .filter(Boolean)
      .join(" "),
  serverUnavailable: "Brak połączenia z serwerem. Nie udało się sprawdzić sesji ani zapisu typów.",
  picksUnavailable: "Nie udało się pobrać Twoich typów.",
  draftsKept: "Wpisane wyniki są nadal na tym urządzeniu.",
  regulationTimeOnly:
    "Typujesz wynik po 90 minutach z doliczonym czasem. Dogrywka i karne się nie liczą.",
} as const;

const unconfirmedWriteCopy = {
  withdraw: "Nie udało się potwierdzić wycofania. Sprawdź, czy typ jest nadal zapisany.",
  "batch-withdraw": "Nie udało się potwierdzić wycofania. Sprawdź, które typy są nadal zapisane.",
} satisfies Record<Extract<PredictionFeedback, { kind: "write-unconfirmed" }>["operation"], string>;

export function formatPredictionFeedback(feedback: PredictionFeedback): string {
  switch (feedback.kind) {
    case "drafts-reset":
      return "Cofnięto niezapisane zmiany.";
    case "save-checked":
      if (feedback.total === 1) {
        return feedback.matching === 1
          ? "Twój typ jest zapisany."
          : "Tej zmiany nie ma w zapisanych typach. Jeśli mecz jest otwarty, zapisz szkic ponownie.";
      }
      return `Potwierdzono ${feedback.matching} z ${feedback.total} wysłanych typów.`;
    case "saved":
      return [
        feedback.saved > 0 ? `Zapisano teraz: ${feedback.saved}.` : "",
        feedback.rejectedMatchIds.length > 0
          ? `Odrzucone typy: ${feedback.rejectedMatchIds.length}.`
          : "",
        feedback.conflicts > 0 ? "Typy zmieniły się w innej sesji. Sprawdź aktualne zapisy." : "",
      ]
        .filter(Boolean)
        .join(" ");
    case "withdrawn":
      return "Typ wycofany.";
    case "batch-withdrawn":
      return (
        `Wycofane typy: ${feedback.withdrawn}.` +
        (feedback.missed > 0 ? ` Typy pozostawione bez zmian: ${feedback.missed}.` : "") +
        (feedback.conflicts > 0 ? " Typy zmieniły się w innej sesji. Sprawdź aktualne zapisy." : "")
      );
    case "withdrawal-rejected":
      switch (feedback.reason) {
        case PredictionWriteStatus.Locked:
          return "Typowanie jest już zamknięte. Nie wycofano typu.";
        case PredictionWriteStatus.NotInRound:
          return predictionCopy.matchUnavailable;
        case PredictionWriteStatus.PredictionChanged:
          return "Typ zmienił się w innej sesji. Sprawdź aktualny zapis przed wycofaniem.";
      }
    case "session-refresh":
      return "Sesja wymagała odświeżenia. Sprawdź typy przed ponownym zapisem.";
    case "write-unconfirmed":
      return unconfirmedWriteCopy[feedback.operation];
  }
}

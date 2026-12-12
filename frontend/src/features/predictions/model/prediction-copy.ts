import { PredictionWriteStatus, type PredictionFeedback } from "./prediction-status";

export const predictionCopy = {
  save: "Zapisz typy",
  signIn: "Zaloguj się",
  selectRound: "Wybierz rundę",
  loadingRounds: "Wczytuję rundy…",
  closed: "Typowanie zamknięte",
  matchDetails: "Szczegóły meczu",
  noPick: "Brak typu",
  matchUnavailable: "Mecz nie należy już do tej rundy.",
  participantsChanged: "Zmieniono drużyny w tym meczu. Typ wymaga ponownego wpisania.",
  previousPick: (home: number, away: number) =>
    `Poprzedni typ dla wcześniejszych drużyn to ${home} : ${away}.`,
  previousPickClosed: "Poprzedni typ dotyczył innej pary drużyn i nie został rozliczony.",
  savedCount: "Zapisane typy",
  missingCount: (count: number) => `Do uzupełnienia (${count})`,
  noMissingPicks: "Wszystkie otwarte mecze mają zapisany typ.",
  noOpenMatches: "W tej rundzie nie ma już meczów otwartych do typowania.",
  readyToSave: (count: number) => `Gotowe do zapisania: ${count}.`,
} as const;

const matchPlural = new Intl.PluralRules("pl-PL");

export function formatPredictionMatchCount(count: number): string {
  const form = matchPlural.select(count);
  return `${count} ${form === "one" ? "mecz" : form === "few" ? "mecze" : "meczów"}`;
}

const unconfirmedWriteCopy = {
  save: "Nie udało się potwierdzić zapisu. Sprawdź, które zmiany nadal czekają na zapis.",
  withdraw: "Nie udało się potwierdzić wycofania. Sprawdź, czy typ jest nadal zapisany.",
  "batch-withdraw": "Nie udało się potwierdzić wycofania. Sprawdź, które typy są nadal zapisane.",
} satisfies Record<Extract<PredictionFeedback, { kind: "write-unconfirmed" }>["operation"], string>;

export function formatPredictionFeedback(feedback: PredictionFeedback): string {
  switch (feedback.kind) {
    case "drafts-reset":
      return "Cofnięto niezapisane zmiany.";
    case "saved":
      return [
        feedback.saved > 0 ? `Zapisane typy: ${feedback.saved}.` : "",
        feedback.rejected > 0 ? `Odrzucone typy: ${feedback.rejected}.` : "",
      ]
        .filter(Boolean)
        .join(" ");
    case "withdrawn":
      return "Typ wycofany.";
    case "batch-withdrawn":
      return (
        `Wycofane typy: ${feedback.withdrawn}.` +
        (feedback.missed > 0 ? ` Typy pozostawione bez zmian: ${feedback.missed}.` : "")
      );
    case "withdrawal-rejected":
      return feedback.reason === PredictionWriteStatus.Locked
        ? "Typowanie jest już zamknięte. Zapisany typ obowiązuje."
        : predictionCopy.matchUnavailable;
    case "session-refresh":
      return "Sesja wymagała odświeżenia. Sprawdź typy przed ponownym zapisem.";
    case "write-unconfirmed":
      return unconfirmedWriteCopy[feedback.operation];
  }
}

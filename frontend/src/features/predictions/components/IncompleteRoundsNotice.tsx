import type { PublishedRounds } from "../api/published-rounds";

export function IncompleteRoundsNotice({
  rounds,
}: {
  rounds: Readonly<PublishedRounds["rounds"]>;
}) {
  const affected = rounds.filter((round) => round.unavailableMatchCount);
  if (!affected.length) return null;
  return (
    <p className="published-message" role="alert">
      {affected
        .map((round) => `${round.name} · niedostępne mecze: ${round.unavailableMatchCount}.`)
        .join(" ")}{" "}
      Lista spotkań jest niepełna. Spróbuj odświeżyć dane.
    </p>
  );
}

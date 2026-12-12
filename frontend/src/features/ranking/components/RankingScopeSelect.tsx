import type { PlayerRanking, RankingScope } from "../api/player-ranking";
import { NativeSelect } from "@/components/ui/native-select";

const throughPrefix = "through:";

export function RankingScopeSelect({
  id,
  scope,
  rounds,
  onChange,
  disabled,
}: {
  id: string;
  scope: RankingScope;
  rounds: readonly PlayerRanking["rounds"][number][];
  onChange: (scope: RankingScope) => void;
  disabled?: boolean;
}) {
  const value = scope?.throughRoundId
    ? throughPrefix + scope.throughRoundId
    : (scope?.roundId ?? "");

  function changeScope(next: string) {
    if (next === value) return;
    if (next === "") onChange(null);
    else if (next.startsWith(throughPrefix)) {
      onChange({ throughRoundId: next.slice(throughPrefix.length) });
    } else {
      onChange({ roundId: next });
    }
  }

  return (
    <NativeSelect
      id={id}
      value={value}
      disabled={disabled}
      onChange={(event) => changeScope(event.target.value)}
    >
      <option value="">Cały sezon</option>
      {rounds.length > 0 && (
        <>
          <optgroup label="Pojedyncza runda">
            {rounds.map((round) => (
              <option key={round.id} value={round.id}>
                Tylko runda {round.number}
              </option>
            ))}
          </optgroup>
          <optgroup label="Od początku sezonu">
            {rounds.map((round) => (
              <option key={round.id} value={throughPrefix + round.id}>
                Do rundy {round.number}
              </option>
            ))}
          </optgroup>
        </>
      )}
    </NativeSelect>
  );
}

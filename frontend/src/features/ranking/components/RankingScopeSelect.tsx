import type { PlayerRanking, RankingScope } from "../api/player-ranking";
import { FieldSelect } from "@/components/ui/field-select";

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
    <FieldSelect
      id={id}
      value={value}
      disabled={disabled}
      onChange={changeScope}
      options={[
        { value: "", label: "Cały sezon" },
        ...rounds.map((round) => ({
          value: round.id,
          label: `Tylko runda ${round.number}`,
          group: "Pojedyncza runda",
        })),
        ...rounds.map((round) => ({
          value: throughPrefix + round.id,
          label: `Do rundy ${round.number}`,
          group: "Od początku sezonu",
        })),
      ]}
    />
  );
}

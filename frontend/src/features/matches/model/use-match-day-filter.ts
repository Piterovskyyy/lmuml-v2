import { useState } from "react";
import type { MatchDateGroup } from "./match-presentation";

export const ALL_MATCH_DAYS = "all";

export function useMatchDayFilter(groups: readonly MatchDateGroup[]) {
  const [selectedDay, selectDay] = useState(ALL_MATCH_DAYS);
  const selectedGroup =
    groups.length > 1 ? groups.find(({ key }) => key === selectedDay) : undefined;
  return {
    day: selectedGroup?.key ?? ALL_MATCH_DAYS,
    visibleDays: selectedGroup ? [selectedGroup] : groups,
    selectDay,
  };
}

import { useState } from "react";
import { z } from "zod";
import type { PlayersPredictions } from "../api/players-predictions";

const selections = z.record(
  z.string(),
  z.array(z.guid()).transform((ids) => [...new Set(ids)]),
);
type Selections = z.infer<typeof selections>;

function readSelections(key: string): Selections {
  try {
    return selections.parse(JSON.parse(sessionStorage.getItem(key) ?? "{}"));
  } catch {
    return {};
  }
}

export function useDuelSelection(seasonCode: string, data?: PlayersPredictions) {
  const key = `lmuml.duel.v1.${seasonCode}`;
  const [saved, setSaved] = useState(() => readSelections(key));
  const viewer = data?.players.find((player) => player.isCurrentPlayer);
  // Public IDs are round-specific. Without an identified participant,
  // only reuse the selection for that round. Never match by name.
  const scope = viewer?.id ?? data?.roundId;
  const playerIds = scope ? (saved[scope] ?? []) : [];

  function choose(ids: string[]) {
    if (!scope) return;
    const updated = { ...saved, [scope]: ids };
    setSaved(updated);
    try {
      sessionStorage.setItem(key, JSON.stringify(updated));
    } catch {
      // Selection still works in memory if browser storage is disabled.
    }
  }

  return { playerIds, choose };
}

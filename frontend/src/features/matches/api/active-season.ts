import { z } from "zod";
import { requestSignal } from "@/lib/request-signal";

export const activeSeasonSchema = z.object({
  seasonCode: z.string().min(1).nullable(),
});

export async function fetchActiveSeason(signal?: AbortSignal) {
  const response = await fetch("/api/v1/seasons/active", {
    cache: "no-store",
    headers: { Accept: "application/json" },
    signal: requestSignal(signal),
  });
  if (!response.ok) throw new Error("Nie udało się wczytać aktywnego sezonu.");
  return activeSeasonSchema.parse(await response.json());
}

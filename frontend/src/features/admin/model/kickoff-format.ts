import { DISPLAY_TIME_ZONE } from "@/features/matches/model/match-presentation";

export const unknownKickoffLabel = "Termin do ustalenia";

const polishKickoff = new Intl.DateTimeFormat("pl-PL", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: DISPLAY_TIME_ZONE,
});

export function formatKickoff(kickoff: string | number): string {
  return polishKickoff.format(new Date(kickoff));
}

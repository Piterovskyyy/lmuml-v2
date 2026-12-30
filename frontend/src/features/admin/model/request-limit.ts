import { DISPLAY_TIME_ZONE } from "@/features/matches/model/match-presentation";

const time = new Intl.DateTimeFormat("pl-PL", {
  timeZone: DISPLAY_TIME_ZONE,
  hour: "numeric",
  minute: "2-digit",
});

/** Request limits start a new day at midnight UTC, which is 1:00 or 2:00 in Poland. */
export function requestLimitReset(usedAt: string | number) {
  return new Date(usedAt).setUTCHours(24, 0, 0, 0);
}

export function requestLimitResetTime(usedAt: string | number) {
  return time.format(requestLimitReset(usedAt));
}

export type ServerAnswer = {
  /** How many milliseconds the server clock is ahead of this device. Unknown without its time. */
  serverClockOffset?: number;
};

/** A phone with a wrong clock cannot tell the age of data, but every HTTP answer has a time. */
export function serverClockOffset({ headers }: Response) {
  const answeredAt = Date.parse(headers.get("Date") ?? "");
  return Number.isNaN(answeredAt) ? undefined : answeredAt - Date.now();
}

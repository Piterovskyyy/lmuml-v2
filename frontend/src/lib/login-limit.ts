import { HttpStatus } from "./http-status";

export class LoginLimitError extends Error {
  constructor(readonly seconds: number) {
    super("Za dużo prób logowania.");
  }
}

export function checkLoginLimit(response: Response) {
  if (response.status !== HttpStatus.TooManyRequests) return;
  const seconds = Number(response.headers.get("Retry-After"));
  throw new LoginLimitError(
    Number.isSafeInteger(seconds) && seconds > 0 && seconds <= 60 ? seconds : 60,
  );
}

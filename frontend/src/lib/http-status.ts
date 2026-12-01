export enum HttpStatus {
  BadRequest = 400,
  Unauthorized = 401,
  Forbidden = 403,
  NotFound = 404,
  Conflict = 409,
  UnprocessableContent = 422,
  TooManyRequests = 429,
  ServiceUnavailable = 503,
}

export function isAccessDeniedStatus(status: number | undefined): boolean {
  return status === HttpStatus.Unauthorized || status === HttpStatus.Forbidden;
}

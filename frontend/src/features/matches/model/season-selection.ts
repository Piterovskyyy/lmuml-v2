export const DEFAULT_SEASON_CODE = "api-football-2-2024";
export const PORTFOLIO_SEASON_CODE = "portfolio-2026";
export const PRACTICE_HREF = `?season=${encodeURIComponent(PORTFOLIO_SEASON_CODE)}&demo=1#typy`;

export function readRequestedSeasonCode(): string | null {
  return new URLSearchParams(window.location.search).get("season") || null;
}

export function readSeasonCode(): string {
  return readRequestedSeasonCode() ?? DEFAULT_SEASON_CODE;
}

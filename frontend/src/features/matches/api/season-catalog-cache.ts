import { createContext } from "react";
import type { SeasonMatchesResponse } from "./season-matches";

const reuseWindowMs = 15_000;

// One public catalog per app instance. Never store player data or failed requests.
export class SeasonCatalogCache {
  private latest?: { data: SeasonMatchesResponse; expiresAt: number };

  read(seasonCode: string) {
    const entry = this.latest;
    if (entry?.data.season.code === seasonCode && Date.now() < entry.expiresAt) {
      return entry.data;
    }
  }

  remember(data: SeasonMatchesResponse) {
    this.latest = { data, expiresAt: Date.now() + reuseWindowMs };
  }

  invalidate(seasonCode: string) {
    if (this.latest?.data.season.code === seasonCode) this.latest = undefined;
  }
}

export const SeasonCatalogContext = createContext<SeasonCatalogCache | null>(null);

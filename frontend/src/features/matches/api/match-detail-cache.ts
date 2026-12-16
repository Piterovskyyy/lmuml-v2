import { createContext } from "react";

export type MatchDetailLoader<T> = (matchId: string, signal: AbortSignal) => Promise<T | null>;

type Entry<T> = { matchId: string; receivedAt: number; data: T };

// Each open dialog owns its entries. A loader uniquely identifies its response type.
export class MatchDetailCache {
  private readonly entries = new Map<MatchDetailLoader<unknown>, Entry<unknown>>();

  read<T>(matchId: string, loader: MatchDetailLoader<T>) {
    const entry = this.entries.get(loader);
    return entry?.matchId === matchId ? (entry as Entry<T>) : undefined;
  }

  remember<T>(matchId: string, loader: MatchDetailLoader<T>, data: T | null) {
    if (data === null) this.entries.delete(loader);
    else this.entries.set(loader, { matchId, data, receivedAt: Date.now() });
  }
}

export const MatchDetailCacheContext = createContext<MatchDetailCache | null>(null);

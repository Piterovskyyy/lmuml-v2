import { useCallback, useSyncExternalStore } from "react";
import { z } from "zod";
import { isPredictionGoalDraft } from "./prediction-score";

const draftGoals = z.string().refine(isPredictionGoalDraft);
const storedRoundDrafts = z.record(
  z.guid(),
  z.object({
    homeTeamId: z.guid(),
    awayTeamId: z.guid(),
    expectedRevision: z.guid().nullable().optional(),
    score: z.object({ home: draftGoals, away: draftGoals }),
  }),
);
export type RoundDrafts = z.infer<typeof storedRoundDrafts>;
type DraftSnapshot = { raw: string | null; drafts: RoundDrafts };

const emptyDrafts: RoundDrafts = {};
const snapshots = new Map<string, DraftSnapshot>();
const memoryOnly = new Set<string>();
const activeWrites = new Set<string>();
const updateEvent = "lmuml:round-drafts";

function readDrafts(key: string) {
  const cached = snapshots.get(key);
  let raw: string | null;
  try {
    raw = localStorage.getItem(key);
  } catch {
    return cached?.drafts ?? emptyDrafts;
  }
  if (cached?.raw === raw) return cached.drafts;
  if (raw === null) {
    snapshots.delete(key);
    return emptyDrafts;
  }
  let drafts = emptyDrafts;
  try {
    const stored = storedRoundDrafts.safeParse(JSON.parse(raw));
    if (stored.success) drafts = stored.data;
  } catch {
    // An invalid browser record can be replaced by the player's next edit.
  }
  snapshots.set(key, { raw, drafts });
  return drafts;
}

function notify(key: string) {
  window.dispatchEvent(new CustomEvent(updateEvent, { detail: key }));
}

function updateDrafts(key: string, change: (drafts: RoundDrafts) => RoundDrafts) {
  const previous = readDrafts(key);
  const drafts = change(previous);
  if (drafts === previous) return;

  const raw = Object.keys(drafts).length === 0 ? null : JSON.stringify(drafts);
  try {
    if (raw === null) {
      localStorage.removeItem(key);
      snapshots.delete(key);
    } else {
      localStorage.setItem(key, raw);
      snapshots.set(key, { raw, drafts });
    }
    memoryOnly.delete(key);
  } catch {
    memoryOnly.add(key);
    // Keep edits shared across views even when browser storage is unavailable.
    snapshots.set(key, { raw: snapshots.get(key)?.raw ?? null, drafts });
  }
  notify(key);
}

function playerPrefix(playerId: string) {
  return `lmuml.round-drafts.v1.${playerId}.`;
}

function playerDraftKeys(playerId: string) {
  const prefix = playerPrefix(playerId);
  const keys = new Set(snapshots.keys());
  try {
    for (const key of Object.keys(localStorage)) keys.add(key);
  } catch {
    // The browser may only allow drafts in memory.
  }
  return [...keys].filter((key) => key.startsWith(prefix) && !key.endsWith(".saved"));
}

export function hasPlayerDrafts(playerId: string) {
  return playerDraftKeys(playerId).some((key) => Object.keys(readDrafts(key)).length > 0);
}

/** The drafts kept now. A view that has to follow their changes uses useRoundDrafts. */
export function readRoundDrafts(playerId: string, roundId: string) {
  return readDrafts(playerPrefix(playerId) + roundId);
}

export function hasMatchDraft(playerId: string, roundId: string, matchId: string) {
  return matchId in readRoundDrafts(playerId, roundId);
}

export function clearPlayerDrafts(playerId: string) {
  for (const key of playerDraftKeys(playerId)) {
    memoryOnly.delete(key);
    snapshots.delete(key);
    try {
      localStorage.removeItem(key);
    } catch {
      // Storage access can be revoked while the page is open.
    }
    notify(key);
  }
}

export function useRoundDrafts(playerId: string, roundId: string) {
  const key = playerPrefix(playerId) + roundId;
  const subscribe = useCallback(
    (listener: () => void) => {
      function onLocalChange(event: Event) {
        if ((event as CustomEvent<string>).detail === key) listener();
      }
      function onStorageChange(event: StorageEvent) {
        if (event.key === key || event.key === null) listener();
      }
      window.addEventListener(updateEvent, onLocalChange);
      window.addEventListener("storage", onStorageChange);
      return () => {
        window.removeEventListener(updateEvent, onLocalChange);
        window.removeEventListener("storage", onStorageChange);
      };
    },
    [key],
  );
  const read = useCallback(() => readDrafts(key), [key]);
  const update = useCallback(
    (change: (drafts: RoundDrafts) => RoundDrafts) => updateDrafts(key, change),
    [key],
  );
  const isWriting = useCallback(() => activeWrites.has(key), [key]);
  const drafts = useSyncExternalStore(subscribe, read);
  const writing = useSyncExternalStore(subscribe, isWriting);
  const temporary = useSyncExternalStore(subscribe, () => memoryOnly.has(key));
  const savedKey = key + ".saved";

  function beginWrite() {
    if (isWriting()) return false;
    activeWrites.add(key);
    notify(key);
    return true;
  }

  function finishWrite() {
    activeWrites.delete(key);
    // Other tabs need a fresh server revision even for a withdrawal with no local draft.
    try {
      localStorage.setItem(savedKey, String(Date.now()));
      localStorage.removeItem(savedKey);
    } catch {
      // Visibility and session checks also refresh the server state.
    }
    notify(key);
  }

  return { drafts, savedKey, temporary, read, update, writing, isWriting, beginWrite, finishWrite };
}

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
type RoundDrafts = z.infer<typeof storedRoundDrafts>;
type DraftSnapshot = { raw: string | null; drafts: RoundDrafts };

const emptyDrafts: RoundDrafts = {};
const snapshots = new Map<string, DraftSnapshot>();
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
  } catch {
    // Keep edits shared across views even when browser storage is unavailable.
    snapshots.set(key, { raw: snapshots.get(key)?.raw ?? null, drafts });
  }
  notify(key);
}

export function useRoundDrafts(playerId: string, roundId: string) {
  const key = `lmuml.round-drafts.v1.${playerId}.${roundId}`;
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

  function beginWrite() {
    if (isWriting()) return false;
    activeWrites.add(key);
    notify(key);
    return true;
  }

  function finishWrite() {
    activeWrites.delete(key);
    notify(key);
  }

  return { drafts, read, update, writing, isWriting, beginWrite, finishWrite };
}

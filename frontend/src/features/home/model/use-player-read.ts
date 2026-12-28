import { useEffect, useState } from "react";
import { PlayerAccountError } from "@/features/account/api/player-account";
import { isAccessDeniedStatus } from "@/lib/http-status";

type Read<T> = (signal: AbortSignal) => Promise<T>;

/**
 * Reads data that depends on who is signed in. It waits for the session check, keeps the last
 * answer through a refresh or an outage and never shows it to another player.
 */
export function usePlayerRead<T>(
  read: Read<T> | undefined,
  {
    checking,
    playerId,
    revision,
  }: { checking: boolean; playerId: string | undefined; revision: number | string },
) {
  const [snapshot, setSnapshot] = useState<{
    read: Read<T>;
    playerId: string | undefined;
    data?: T;
    failed: boolean;
  }>();

  useEffect(() => {
    if (!read || checking) return;
    const controller = new AbortController();
    read(controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) setSnapshot({ read, playerId, data, failed: false });
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        const denied = error instanceof PlayerAccountError && isAccessDeniedStatus(error.status);
        setSnapshot((previous) => ({
          read,
          playerId,
          data:
            !denied && previous?.read === read && previous.playerId === playerId
              ? previous.data
              : undefined,
          failed: true,
        }));
      },
    );
    return () => controller.abort();
  }, [read, checking, playerId, revision]);

  const current = snapshot?.read === read && snapshot?.playerId === playerId ? snapshot : undefined;
  return { data: current?.data, failed: current?.failed ?? false };
}

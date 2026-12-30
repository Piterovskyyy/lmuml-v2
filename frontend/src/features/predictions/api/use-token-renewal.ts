import { useRef } from "react";
import { PlayerAccountError, playerAccountApi } from "@/features/account/api/player-account";
import { HttpStatus } from "@/lib/http-status";

/**
 * A restarted server does not know the CSRF token of a page that was already open. It refuses a
 * write with 403 before reading it, so the same write can be sent once more with a new token.
 * After any other failure the write may have been stored and must be checked instead.
 */
export function useTokenRenewal(playerId: string, csrfToken: string) {
  const renewal = useRef<{ replaced: string; token: string }>(undefined);

  return async function write<Result>(send: (token: string) => Promise<Result>) {
    const token = renewal.current?.replaced === csrfToken ? renewal.current.token : csrfToken;
    try {
      return await send(token);
    } catch (error) {
      if (!(error instanceof PlayerAccountError) || error.status !== HttpStatus.Forbidden) {
        throw error;
      }
      const session = await playerAccountApi.session().catch(() => undefined);
      if (!session?.authenticated || session.player.id !== playerId) throw error;
      renewal.current = { replaced: csrfToken, token: session.csrfToken };
      return send(session.csrfToken);
    }
  };
}

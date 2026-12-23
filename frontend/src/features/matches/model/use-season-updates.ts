import { useEffect, useEffectEvent, useState } from "react";
import { z } from "zod";

const initialRetryDelayMs = 1_000;
const maxRetryDelayMs = 30_000;
const subscriptionTimeoutMs = 10_000;
// Live imports usually publish a revision every minute. Without them, an open page only
// reconnects and reads its data once per period.
const silenceTimeoutMs = 3 * 60_000;
const policyViolationCode = 1008;

const fixtureUpdateSchema = z.object({
  type: z.literal("fixtures"),
  fixturesCapturedAt: z.iso.datetime({ offset: true }).nullable(),
  fixturesRevision: z.int().nonnegative().optional(),
  standingsCapturedAt: z.iso.datetime({ offset: true }).nullable().optional(),
});

type SeasonUpdate = z.infer<typeof fixtureUpdateSchema>;

type FixtureVersion = Partial<Pick<SeasonUpdate, "fixturesCapturedAt" | "fixturesRevision">>;

function sameFixtures(update: SeasonUpdate, other: FixtureVersion | undefined) {
  return (
    update.fixturesCapturedAt === other?.fixturesCapturedAt &&
    update.fixturesRevision === other.fixturesRevision
  );
}

function fixtureUpdate(data: unknown) {
  if (typeof data !== "string") return undefined;
  try {
    return fixtureUpdateSchema.safeParse(JSON.parse(data)).data;
  } catch {
    return undefined;
  }
}

export function useSeasonUpdates(
  seasonCode: string,
  refresh: () => void,
  {
    enabled,
    fixturesCapturedAt,
    fixturesRevision,
    standingsCapturedAt,
    onFixturesChanged,
  }: FixtureVersion & {
    enabled: boolean;
    standingsCapturedAt?: string | null;
    onFixturesChanged?: () => void;
  },
) {
  const [connectedSeason, setConnectedSeason] = useState<string | null>(null);
  const trackStandings = standingsCapturedAt !== undefined;
  const refreshIfChanged = useEffectEvent(
    (update: SeasonUpdate, previous: SeasonUpdate | undefined) => {
      const fixturesChanged = !sameFixtures(update, { fixturesCapturedAt, fixturesRevision });
      const standingsChanged =
        update.standingsCapturedAt !== undefined &&
        standingsCapturedAt !== undefined &&
        update.standingsCapturedAt !== standingsCapturedAt;
      if (fixturesChanged || standingsChanged) refresh();
      if (fixturesChanged && !sameFixtures(update, previous)) {
        onFixturesChanged?.();
      }
    },
  );
  const canStream = enabled && fixturesCapturedAt !== undefined;

  useEffect(() => {
    setConnectedSeason(null);
    if (!canStream || typeof WebSocket === "undefined") return;

    const url = new URL("/api/v1/season-updates", window.location.href);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    let socket: WebSocket | undefined;
    let updateTimer: number | undefined;
    let retryTimer: number | undefined;
    let retryDelayMs = initialRetryDelayMs;

    function closeSocket() {
      window.clearTimeout(updateTimer);
      const previous = socket;
      socket = undefined;
      previous?.close();
    }

    function scheduleReconnect() {
      if (document.hidden) return;
      retryTimer = window.setTimeout(() => {
        retryTimer = undefined;
        connect();
      }, retryDelayMs);
      retryDelayMs = Math.min(retryDelayMs * 2, maxRetryDelayMs);
    }

    function connect() {
      if (document.hidden || socket || retryTimer !== undefined) return;
      const connection = new WebSocket(url);
      socket = connection;
      let receivedUpdate: SeasonUpdate | undefined;

      function expectUpdateWithin(timeoutMs: number) {
        window.clearTimeout(updateTimer);
        updateTimer = window.setTimeout(() => {
          if (socket !== connection) return;
          closeSocket();
          setConnectedSeason(null);
          scheduleReconnect();
        }, timeoutMs);
      }

      expectUpdateWithin(subscriptionTimeoutMs);

      connection.onopen = () => {
        if (socket !== connection) return;
        connection.send(JSON.stringify({ type: "subscribe", seasonCode }));
      };

      connection.onmessage = ({ data }) => {
        if (socket !== connection) return;
        const update = fixtureUpdate(data);
        if (!update) return;
        // The socket can still appear open after the network path is gone.
        expectUpdateWithin(silenceTimeoutMs);
        retryDelayMs = initialRetryDelayMs;
        // Seasons with local data can change before there is an imported fixture version.
        setConnectedSeason(update.fixturesCapturedAt === null ? null : seasonCode);
        if (
          receivedUpdate &&
          sameFixtures(update, receivedUpdate) &&
          (!trackStandings || update.standingsCapturedAt === receivedUpdate.standingsCapturedAt)
        ) {
          return;
        }
        const previous = receivedUpdate;
        receivedUpdate = update;
        refreshIfChanged(update, previous);
      };

      connection.onclose = ({ code }) => {
        if (socket !== connection) return;
        window.clearTimeout(updateTimer);
        socket = undefined;
        setConnectedSeason(null);
        if (code !== policyViolationCode) scheduleReconnect();
      };
    }

    function stop() {
      window.clearTimeout(retryTimer);
      retryTimer = undefined;
      retryDelayMs = initialRetryDelayMs;
      closeSocket();
    }

    function updateVisibility() {
      if (document.hidden) {
        stop();
        setConnectedSeason(null);
      } else {
        connect();
      }
    }

    function resumeOnline() {
      // The old socket can still appear open after a network change.
      // No socket or pending retry means the subscription was deliberately stopped.
      if (document.hidden || (!socket && retryTimer === undefined)) return;
      stop();
      setConnectedSeason(null);
      connect();
    }

    updateVisibility();
    document.addEventListener("visibilitychange", updateVisibility);
    window.addEventListener("online", resumeOnline);
    return () => {
      window.removeEventListener("online", resumeOnline);
      document.removeEventListener("visibilitychange", updateVisibility);
      stop();
    };
  }, [canStream, seasonCode, trackStandings]);

  return canStream && connectedSeason === seasonCode;
}

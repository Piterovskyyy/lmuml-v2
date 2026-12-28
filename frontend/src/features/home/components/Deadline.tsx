import { useEffect, useState } from "react";
import { predictionDeadline } from "@/features/matches/model/match-presentation";
import { timeLeft } from "../model/kickoff-groups";

const REFRESH_MS = 30_000;

export function Deadline({ kickoff }: { kickoff: string }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), REFRESH_MS);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <>
      Typuj do {predictionDeadline(kickoff, now)}, zostało {timeLeft(kickoff, now)}
    </>
  );
}

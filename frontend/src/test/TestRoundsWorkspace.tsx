import { useState } from "react";
import { noChoices, RoundsWorkspace } from "@/features/admin/components/RoundsWorkspace";

export function TestRoundsWorkspace({ onSessionExpired }: { onSessionExpired: () => void }) {
  const [choices, setChoices] = useState(noChoices);
  return (
    <RoundsWorkspace
      csrfToken="test-csrf"
      choices={choices}
      onChoicesChange={setChoices}
      onSessionExpired={onSessionExpired}
    />
  );
}

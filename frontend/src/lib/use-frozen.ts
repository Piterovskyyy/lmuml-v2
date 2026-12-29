import { useState } from "react";

/**
 * Keeps the last value for as long as the player types. WebKit does not make up for a change of
 * height above the fields, so the next tap would land in another match.
 */
export function useFrozen<Value>(value: Value, frozen: boolean) {
  const [kept, setKept] = useState(() => value);
  if (!frozen && kept !== value) setKept(() => value);
  return frozen ? kept : value;
}

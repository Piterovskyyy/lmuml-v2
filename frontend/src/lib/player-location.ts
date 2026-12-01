import { useSyncExternalStore } from "react";

function readHash() {
  return window.location.hash;
}

function subscribe(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

export function usePlayerHash() {
  return useSyncExternalStore(subscribe, readHash);
}

export function writePlayerHash(hash: `#${string}`, replace = false) {
  if (readHash() === hash) return;
  const previous = window.location.href;
  if (replace) window.history.replaceState(window.history.state, "", hash);
  else window.history.pushState(null, "", hash);
  window.dispatchEvent(
    new HashChangeEvent("hashchange", { oldURL: previous, newURL: window.location.href }),
  );
}

// Only signal that the cookie may have changed. Each tab reads its own session from the server.
const sessionEvent = "lmuml.player-session.v1";
let channel: BroadcastChannel | undefined;

export function notifySessionChange() {
  try {
    if (channel) channel.postMessage("changed");
    else localStorage.setItem(sessionEvent, crypto.randomUUID());
  } catch {
    // Login and logout must still work when browser storage is unavailable.
  }
}

export function subscribeToSessionChanges(refresh: () => void) {
  try {
    channel = new BroadcastChannel(sessionEvent);
    channel.onmessage = refresh;
  } catch {
    // Older or restricted browsers can still receive storage events.
  }
  function onStorage(event: StorageEvent) {
    if (event.key === sessionEvent) refresh();
  }
  function onPageShow(event: PageTransitionEvent) {
    if (event.persisted) refresh();
  }
  window.addEventListener("storage", onStorage);
  window.addEventListener("pageshow", onPageShow);
  return () => {
    channel?.close();
    channel = undefined;
    window.removeEventListener("storage", onStorage);
    window.removeEventListener("pageshow", onPageShow);
  };
}

const requestLimitMs = 12_000;

export function requestSignal(caller?: AbortSignal | null): AbortSignal {
  if (caller?.aborted) return caller;

  const timeout = AbortSignal.timeout?.(requestLimitMs);
  if (timeout) {
    if (!caller) return timeout;
    if (typeof AbortSignal.any === "function") return AbortSignal.any([caller, timeout]);
  }

  // Older browsers may support native timeouts but not signal composition.
  const controller = new AbortController();
  const cancel = () => controller.abort(caller?.reason);
  const expire = () =>
    controller.abort(timeout?.reason ?? new DOMException("Request timed out", "TimeoutError"));

  caller?.addEventListener("abort", cancel, { once: true });
  const timer = timeout ? undefined : setTimeout(expire, requestLimitMs);
  timeout?.addEventListener("abort", expire, { once: true });
  controller.signal.addEventListener(
    "abort",
    () => {
      caller?.removeEventListener("abort", cancel);
      timeout?.removeEventListener("abort", expire);
      if (timer !== undefined) clearTimeout(timer);
    },
    { once: true },
  );
  return controller.signal;
}

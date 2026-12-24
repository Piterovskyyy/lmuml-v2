import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { requestSignal } from "./request-signal";

const nativeAny = Object.getOwnPropertyDescriptor(AbortSignal, "any")!;

afterEach(() => {
  Object.defineProperty(AbortSignal, "any", nativeAny);
});

describe.each([
  { browser: "a current browser", any: nativeAny.value },
  { browser: "a browser without AbortSignal.any", any: undefined },
])("request signal in $browser", ({ any }) => {
  let limit: AbortController;

  beforeEach(() => {
    Object.defineProperty(AbortSignal, "any", { configurable: true, value: any });
    limit = new AbortController();
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(limit.signal);
  });

  it("stops at the time limit", () => {
    const signal = requestSignal(new AbortController().signal);
    expect(AbortSignal.timeout).toHaveBeenCalledWith(12_000);
    expect(signal.aborted).toBe(false);

    const reason = new DOMException("Request timed out", "TimeoutError");
    limit.abort(reason);
    expect(signal.reason).toBe(reason);
  });

  it("stops when the caller cancels and keeps that reason", () => {
    const caller = new AbortController();
    const signal = requestSignal(caller.signal);

    const reason = new DOMException("The view was closed", "AbortError");
    caller.abort(reason);
    limit.abort();
    expect(signal.reason).toBe(reason);
  });

  it("does not start for a caller that has already cancelled", () => {
    const reason = new DOMException("The view was closed", "AbortError");
    expect(requestSignal(AbortSignal.abort(reason)).reason).toBe(reason);
  });

  it("keeps the time limit without a caller", () => {
    expect(requestSignal()).toBe(limit.signal);
  });
});

describe("in a browser without native timeouts", () => {
  const nativeTimeout = Object.getOwnPropertyDescriptor(AbortSignal, "timeout")!;

  beforeEach(() => {
    vi.useFakeTimers();
    Reflect.deleteProperty(AbortSignal, "timeout");
    Reflect.deleteProperty(AbortSignal, "any");
  });

  afterEach(() => {
    Object.defineProperty(AbortSignal, "timeout", nativeTimeout);
    vi.useRealTimers();
  });

  it("expires after 12 seconds without an external signal", () => {
    const signal = requestSignal();
    vi.advanceTimersByTime(11_999);
    expect(signal.aborted).toBe(false);
    vi.advanceTimersByTime(1);
    expect(signal.reason).toMatchObject({ name: "TimeoutError" });
  });

  it("clears the timer when the caller cancels", () => {
    const caller = new AbortController();
    const signal = requestSignal(caller.signal);
    caller.abort();
    expect(signal.reason).toBe(caller.signal.reason);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps the timeout reason when the view closes later", () => {
    const caller = new AbortController();
    const signal = requestSignal(caller.signal);
    vi.advanceTimersByTime(12_000);
    caller.abort();
    expect(signal.reason).toMatchObject({ name: "TimeoutError" });
  });
});

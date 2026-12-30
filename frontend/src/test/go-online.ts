import { act } from "@testing-library/react";

/**
 * A page starts to listen for the connection just after it shows that the connection is lost.
 * A test that has only found the message can be faster, so finish that work first.
 */
export async function goOnline() {
  await act(async () => {});
  await act(async () => {
    window.dispatchEvent(new Event("online"));
  });
}

import { usePlayerHash } from "@/lib/player-location";
import { readPlayerPage } from "@/lib/player-routes";

export function useAppPage() {
  return readPlayerPage(usePlayerHash(), window.location.search);
}

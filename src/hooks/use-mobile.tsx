import { useSyncExternalStore } from "react";

const PHONE = "(max-width: 767px)";

/** Right from the first render in a browser, so nothing is drawn once for desktop and then again. */
export function useIsMobile() {
  return useSyncExternalStore(
    (changed) => {
      const query = window.matchMedia(PHONE);
      query.addEventListener("change", changed);
      return () => query.removeEventListener("change", changed);
    },
    () => window.matchMedia(PHONE).matches,
    () => false,
  );
}

import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { pageTransition } from "./lib/feel";
import { routeTree } from "./routeTree.gen";

// Turning the phone, or tapping on while a page still moves, ends the movement early. The new page
// is there either way, so that isn't an error.
if (typeof window !== "undefined")
  window.addEventListener("unhandledrejection", (event) => {
    if (/transition was (aborted|skipped)/i.test(String(event.reason?.message)))
      event.preventDefault();
  });

export const getRouter = () => {
  const queryClient = new QueryClient({
    // Going back and forth must not ask the server for the same wardrobe each time. Every change
    // made in the app refreshes what it touched, whatever its age.
    // Without a connection a change fails at once and says so, instead of hanging without a word.
    // Wears and plans are kept on the device instead: see lib/sync.ts.
    defaultOptions: { queries: { staleTime: 20_000 }, mutations: { networkMode: "always" } },
  });

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreload: "intent",
    defaultPreloadStaleTime: 0,
    defaultViewTransition: pageTransition,
  });

  return router;
};

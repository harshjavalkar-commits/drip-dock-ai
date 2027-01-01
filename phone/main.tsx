import { createRoot } from "react-dom/client";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { native } from "@/lib/native";
import { getRouter } from "@/router";
import { routeTree } from "@/routeTree.gen";
import "@/styles.css";

/**
 * The same screens as the website, started without a server. Used by the Android app, and by the
 * demo, which adds sample clothes and a stand-in for the database.
 */
const demo = import.meta.env.VITE_DEMO === "1";
if (demo) await (await import("./demo/backend")).start();

// The website's shell writes the whole <html> document. Here index.html already has one.
(routeTree.options as { shellComponent?: unknown }).shellComponent = undefined;
const router = getRouter();
const start = /^\/[a-z]+$/.test(location.pathname) ? location.pathname + location.search : "/home";
// The demo may run inside a page whose address can't change.
if (demo) router.update({ history: createMemoryHistory({ initialEntries: [start] }) } as never);
else if (location.pathname === "/") history.replaceState(null, "", start);

// Android also sets this whenever the bars change. Here it is right from the first frame.
if (native?.top) document.documentElement.style.setProperty("--inset-top", `${native.top()}px`);

const ready = router.subscribe("onResolved", () => {
  document.getElementById("start")?.remove();
  ready();
});
createRoot(document.getElementById("root")!).render(<RouterProvider router={router} />);

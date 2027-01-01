import {
  createContext,
  startTransition,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { Link, useCanGoBack, useNavigate, useRouter, useRouterState } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  BarChart3,
  CalendarDays,
  ChevronLeft,
  GalleryVertical,
  Heart,
  House,
  LayoutGrid,
  Layers3,
  Luggage,
  MonitorSmartphone,
  Plus,
  Smile,
  Sparkles,
  UserRound,
  LogOut,
} from "lucide-react";
import { leaveStep, PLACES, STAGE_AT_TOP, tick, underStatusBar } from "@/lib/feel";
import { DEMO } from "@/lib/native";
import { supabase } from "@/lib/supabase";
import { useSync } from "@/lib/sync";
import { useAuth } from "@/hooks/useAuth";
import { cn } from "@/lib/utils";

export const NAV = [
  { to: "/home", label: "Home", icon: House },
  { to: "/dock", label: "Wardrobe", icon: LayoutGrid },
  { to: "/studio", label: "Studio", icon: Layers3 },
  { to: "/stylist", label: "Stylist", icon: Sparkles },
  { to: "/calendar", label: "Planner", icon: CalendarDays },
] as const;
export const MORE_NAV = [
  { to: "/upload", label: "Add clothes", icon: Plus },
  { to: "/today", label: "Phone display", icon: MonitorSmartphone },
  { to: "/looks", label: "Quick cards", icon: GalleryVertical },
  { to: "/packing", label: "Packing", icon: Luggage },
  { to: "/analytics", label: "Insights", icon: BarChart3 },
  { to: "/wishlist", label: "Wishlist", icon: Heart },
  { to: "/miniyou", label: "MiniYou", icon: Smile },
] as const;

const toTop = () => window.scrollTo({ top: 0, behavior: "smooth" });

/** Lets a page give the bar its title. The bar shows it once the large one has scrolled away. */
const BarTitle = createContext<(title: string | null) => void>(() => {});

/**
 * What the phone's back button and back swipe do, called by the Android app: first close what is
 * open, then go back, then to Home, and only then leave the app. True when it was used up here.
 */
function useSystemBack() {
  const router = useRouter();
  const canGoBack = useCanGoBack();
  useEffect(() => {
    window.dripdockBack = () => {
      const open = document.querySelector(
        '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="listbox"][data-state="open"]',
      );
      if (open) {
        (document.activeElement ?? document.body).dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
        );
        return true;
      }
      if (leaveStep()) return true;
      const path = router.state.location.pathname;
      if (path === "/home") return false;
      if (canGoBack && !PLACES.includes(path)) router.history.back();
      else void router.navigate({ to: "/home", replace: true });
      return true;
    };
    return () => {
      delete window.dripdockBack;
    };
  }, [router, canGoBack]);
}

export function AppShell({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  // The studio is a workspace: it fills the screen instead of sitting in a page column.
  const path = useRouterState({ select: (s) => s.location.pathname });
  // The page on the screen. The dock follows the finger at once, a page needs a moment to come.
  const page = useRouterState({ select: (s) => s.matches.at(-1)?.pathname ?? path });
  const [arrived, setArrived] = useState({ page, fade: false });
  // Between the five places the new page is put together in small steps and then fades in, so that
  // the dock keeps moving. All at once, or as a picture of both pages, it held an old phone still.
  const coming = page !== arrived.page && PLACES.includes(page) && PLACES.includes(arrived.page);
  useLayoutEffect(() => {
    if (page !== arrived.page) startTransition(() => setArrived({ page, fade: coming }));
  }, [page, arrived.page, coming]);
  const main = coming ? null : children;
  const arrive = arrived.fade && !coming && "arrive";
  const [title, setTitle] = useState<string | null>(null);
  const workspace = page === "/studio";
  useSystemBack();
  useSync(useAuth().user?.id);
  const router = useRouter();
  // The other places are read once Home stands still, so that the first tap finds them ready.
  useEffect(() => {
    const timer = setTimeout(() => {
      for (const to of PLACES) void router.preloadRoute({ to });
    }, 2500);
    return () => clearTimeout(timer);
  }, [router]);
  useLayoutEffect(() => {
    if (DEMO)
      document.documentElement.style.setProperty("--strip", page === "/today" ? "0px" : "1.75rem");
  }, [page]);

  async function signOut() {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  // The phone display has the whole screen to itself.
  if (page === "/today")
    return (
      <>
        {children}
        {DEMO && (
          <span className="pointer-events-none fixed left-1/2 top-2 z-50 -translate-x-1/2 rounded-full bg-[#8f3f22] px-3 py-1 text-[11px] font-semibold text-white">
            Demo
          </span>
        )}
      </>
    );

  const link =
    "press flex items-center gap-3 rounded-xl px-3 py-2.5 text-[0.9375rem] font-medium text-muted-foreground hover:bg-accent hover:text-foreground data-[status=active]:bg-sun data-[status=active]:text-sun-foreground";
  return (
    <div className="min-h-dvh overflow-x-clip">
      {DEMO && (
        <p className="fixed inset-x-0 top-(--inset-top) z-40 flex h-(--strip) items-center justify-center bg-[#8f3f22] text-xs font-semibold leading-none text-white">
          Demo. These aren&apos;t your clothes
        </p>
      )}
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r bg-sidebar px-4 pb-6 pt-[calc(var(--top)+1.5rem)] lg:flex">
        <Link to="/home" className="px-3 pb-7 text-xl font-bold tracking-[-0.03em]">
          DripDock
        </Link>
        <nav className="flex flex-1 flex-col gap-0.5 overflow-y-auto">
          {[...NAV, ...MORE_NAV].map((item, index) => (
            <Link key={item.to} to={item.to} className={cn(link, index === NAV.length && "mt-5")}>
              <item.icon className="size-4.5" strokeWidth={1.75} />
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="flex flex-col gap-0.5 border-t pt-3">
          <Link to="/profile" className={link}>
            <UserRound className="size-4.5" strokeWidth={1.75} />
            Profile
          </Link>
          {!DEMO && (
            <button onClick={signOut} className={link}>
              <LogOut className="size-4.5" strokeWidth={1.75} />
              Sign out
            </button>
          )}
        </div>
      </aside>

      {!workspace && <TopBar path={page} title={title} />}
      <BarTitle.Provider value={setTitle}>
        {workspace ? (
          <main className={cn("workspace flex flex-col lg:pl-60", arrive)}>{main}</main>
        ) : (
          <main
            className={cn(
              "pb-[calc(var(--dock)+2rem)] pl-(--rail) pt-(--bar) lg:pb-16 lg:pl-60 lg:pt-(--top)",
              arrive,
            )}
          >
            <div className="mx-auto w-full max-w-5xl px-(--gutter) pt-1 lg:py-12">{main}</div>
          </main>
        )}
      </BarTitle.Provider>
      <Dock path={path} />
    </div>
  );
}

/** Clear at the top of a page. Once content slides under it, it turns to glass and names the page. */
function TopBar({ path, title }: { path: string; title: string | null }) {
  const router = useRouter();
  const canGoBack = useCanGoBack();
  const [under, setUnder] = useState(false);
  const place = PLACES.includes(path);
  useEffect(() => {
    const atTop = window.matchMedia(STAGE_AT_TOP);
    const read = () => {
      const stage = document.querySelector<HTMLElement>("[data-stage]");
      const tall = stage && atTop.matches ? stage.offsetHeight - 90 : 44;
      setUnder(window.scrollY > tall);
    };
    read();
    window.addEventListener("scroll", read, { passive: true });
    return () => window.removeEventListener("scroll", read);
  }, [path]);
  useEffect(() => underStatusBar({ covered: under }), [under]);
  const round =
    "press pointer-events-auto relative grid size-10 place-items-center rounded-full before:absolute before:-inset-1";
  const plate = under ? "text-foreground hover:bg-foreground/5" : "glass text-foreground";
  const name = title ?? [...NAV, ...MORE_NAV].find((item) => item.to === path)?.label ?? "DripDock";
  return (
    <header className="vt-bar pointer-events-none fixed inset-x-0 top-0 z-30 pt-(--top) lg:hidden">
      <div
        aria-hidden
        className={cn(
          "glass absolute inset-0 rounded-none shadow-[0_1px_0_var(--border)] transition-opacity duration-200",
          under ? "opacity-100" : "opacity-0",
        )}
      />
      <div className="relative grid h-13 grid-cols-[6rem_minmax(0,1fr)_6rem] items-center px-4 short:pl-[calc(var(--rail)+1rem)]">
        <span className="flex">
          {!place && (
            <button
              type="button"
              aria-label="Back"
              className={cn(round, plate)}
              onClick={() => {
                if (leaveStep()) return;
                if (canGoBack) router.history.back();
                else void router.navigate({ to: "/home" });
              }}
            >
              <ChevronLeft className="-ml-0.5 size-6" strokeWidth={2} />
            </button>
          )}
        </span>
        <button
          type="button"
          tabIndex={-1}
          aria-hidden
          onClick={toTop}
          className={cn(
            "truncate text-center text-[1.0625rem] font-semibold tracking-[-0.01em] transition-[opacity,transform] duration-200 ease-out",
            under ? "pointer-events-auto" : "translate-y-1.5 opacity-0",
          )}
        >
          {path === "/home" ? "Today" : name}
        </button>
        <span className="flex justify-end gap-2">
          {place && (
            <>
              <Link to="/upload" aria-label="Add clothes" className={cn(round, plate)}>
                <Plus className="size-5" strokeWidth={2} />
              </Link>
              <Link to="/profile" aria-label="Profile" className={cn(round, plate)}>
                <UserRound className="size-5" strokeWidth={1.75} />
              </Link>
            </>
          )}
        </span>
      </div>
    </header>
  );
}

function Dock({ path }: { path: string }) {
  const at = NAV.findIndex((item) => item.to === path);
  // The mark fades out where it was, instead of running back to Home.
  const last = useRef(0);
  if (at >= 0) last.current = at;
  return (
    <nav
      aria-label="Main"
      className="vt-dock dock glass fixed inset-x-3 bottom-(--dock-gap) z-30 mx-auto max-w-md rounded-full p-1 short:bottom-auto short:left-2 short:right-auto short:top-[calc((100dvh+var(--top))/2)] short:w-18 short:-translate-y-1/2 short:rounded-[1.75rem] lg:hidden"
    >
      <ul className="relative flex h-13.5 short:h-auto short:flex-col">
        <li
          aria-hidden
          className="dock-pill absolute inset-y-0 left-0 w-1/5 rounded-full bg-sun short:bottom-auto short:h-1/5 short:w-full"
          style={{ "--at": `${last.current * 100}%`, opacity: at < 0 ? 0 : 1 } as CSSProperties}
        />
        {NAV.map((item, i) => (
          <li key={item.to} className="relative min-w-0 flex-1">
            <Link
              to={item.to}
              // The five places sit side by side: going back from any of them leads to Home.
              replace={PLACES.includes(path) && path !== "/home"}
              onClick={(event) => {
                if (at !== i) return tick();
                event.preventDefault();
                toTop();
              }}
              className="flex h-full flex-col items-center justify-center gap-0.5 rounded-full short:h-[3.25rem] text-[11px] font-medium text-muted-foreground transition-[color,transform] duration-200 active:scale-[0.94] data-[status=active]:text-sun-foreground"
            >
              <item.icon className="size-5.5" strokeWidth={at === i ? 2.1 : 1.7} />
              <span className="leading-none">{item.label}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function PageHeader({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  const setBar = useContext(BarTitle);
  useLayoutEffect(() => {
    setBar(title.replace(/\.$/, ""));
    return () => setBar(null);
  }, [setBar, title]);
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-x-4 gap-y-4">
      <div className="min-w-0 max-w-xl">
        {eyebrow ? <span className="eyebrow">{eyebrow}</span> : null}
        <h1 className="text-[2.125rem] font-bold leading-[1.08] tracking-[-0.032em] lg:text-[2.5rem]">
          {title}
        </h1>
        {description ? (
          <p className="mt-2 text-[0.9375rem] leading-normal text-muted-foreground">
            {description}
          </p>
        ) : null}
      </div>
      {action}
    </header>
  );
}

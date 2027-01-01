import { Suspense, useEffect, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Check, Maximize, RefreshCw, SlidersHorizontal } from "lucide-react";
import { degrees, LazyFigure } from "@/components/today/TodayCard";
import { Scene } from "@/components/today/Scene";
import { TodaySettings, useFigureLook } from "@/components/today/TodaySettings";
import { native } from "@/lib/native";
import { useToday } from "@/hooks/useToday";
import { umbrella } from "@/lib/today";

export const Route = createFileRoute("/_authenticated/today")({
  head: () => ({ meta: [{ title: "Today's fit | DripDock" }] }),
  component: TodayDisplay,
});

/** Keeps the screen on. The browser drops the lock whenever the page is hidden, so ask again. */
function useWakeLock() {
  const [state, setState] = useState<"on" | "off" | "unsupported">("off");
  const lock = useRef<WakeLockSentinel | null>(null);
  const request = useRef(async () => {});
  useEffect(() => {
    if (native) {
      native.display(true);
      setState("on");
      return () => native?.display(false);
    }
    if (!("wakeLock" in navigator)) {
      setState("unsupported");
      return;
    }
    let gone = false;
    request.current = async () => {
      if (document.visibilityState !== "visible" || (lock.current && !lock.current.released))
        return;
      try {
        const next = await navigator.wakeLock.request("screen");
        if (gone) return void next.release();
        lock.current = next;
        setState("on");
        next.addEventListener("release", () => setState("off"));
      } catch {
        setState("off"); // Battery saver refuses it.
      }
    };
    const again = () => void request.current();
    again();
    document.addEventListener("visibilitychange", again);
    return () => {
      gone = true;
      document.removeEventListener("visibilitychange", again);
      void lock.current?.release();
    };
  }, []);
  return { state, request: () => void request.current() };
}

function TodayDisplay() {
  const today = useToday({ live: true });
  const [look, setLook] = useFigureLook();
  const wake = useWakeLock();
  // As Android's screen saver there is nothing to tap: a touch ends it.
  const [controls, setControls] = useState(!location.search.includes("screensaver"));
  const { fit, pieces, weather, now } = today;

  useEffect(() => {
    if (!controls) return;
    const timer = setTimeout(() => {
      // Don't take the controls away from an open dialog or a keyboard user.
      if (
        !document.querySelector('[role="dialog"]') &&
        !document.querySelector("footer :focus-visible")
      )
        setControls(false);
    }, 8000);
    return () => clearTimeout(timer);
  }, [controls, now]);

  const minute = now.getHours() * 60 + now.getMinutes();
  const night = minute >= 23 * 60 || minute < 6 * 60;
  // OLED screens keep a ghost of anything that never moves, so everything drifts a few pixels.
  const drift = `translate(${((minute % 7) - 3) * 2}px, ${((minute % 5) - 2) * 2}px)`;

  return (
    <main
      className="dark fixed inset-0 overflow-hidden bg-black text-foreground"
      onClick={() => setControls(true)}
    >
      <div
        className="grid h-full grid-rows-[auto_minmax(0,1fr)_auto] gap-x-8 px-7 py-8 transition-opacity duration-1000 landscape:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] landscape:grid-rows-[auto_minmax(0,1fr)]"
        style={{ transform: drift, opacity: night && !controls ? 0.35 : 1 }}
      >
        <header className="flex items-start justify-between gap-4 landscape:col-start-2">
          <div>
            <h1 className="text-3xl landscape:text-2xl">Today's fit</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {now.toLocaleDateString(undefined, {
                weekday: "long",
                day: "numeric",
                month: "long",
              })}
            </p>
          </div>
          <time className="text-3xl font-light tabular-nums">
            {now.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}
          </time>
        </header>

        {fit ? (
          <>
            <div className="relative my-5 min-h-0 overflow-hidden rounded-3xl landscape:col-start-1 landscape:row-span-2 landscape:row-start-1 landscape:my-0">
              <Scene weather={weather} hour={now.getHours()} />
              <Suspense>
                <LazyFigure items={today.wearing} look={look} className="h-full" />
              </Suspense>
            </div>
            <div className="landscape:col-start-2 landscape:self-end">
              <ul className="space-y-1.5">
                {pieces.slice(0, 5).map((item) => (
                  <li key={item.id} className="flex items-baseline justify-between gap-4">
                    <span className="min-w-0 truncate text-lg leading-snug">{item.name}</span>
                    <span className="max-w-[40%] shrink-0 truncate text-sm text-muted-foreground">
                      {item.brand || item.color || item.category}
                    </span>
                  </li>
                ))}
                {today.standIns.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-baseline justify-between gap-4 text-muted-foreground"
                  >
                    <span className="min-w-0 truncate text-lg leading-snug">{item.name}</span>
                    <span className="shrink-0 text-sm">Stand-in, not yours</span>
                  </li>
                ))}
              </ul>
              {today.next && <p className="mt-3 text-sm">{today.next}</p>}
              {weather && (
                <div className="mt-4 flex items-end justify-between gap-4 border-t border-white/15 pt-4">
                  <p>
                    <span className="text-4xl font-light tabular-nums">{degrees(weather.now)}</span>
                    <span className="ml-2 text-sm text-muted-foreground">feels like</span>
                  </p>
                  <p className="text-right text-sm leading-relaxed text-muted-foreground">
                    High {degrees(weather.high)}, low {degrees(weather.low)}
                    <br />
                    <span className="text-foreground">{umbrella(weather)}</span>
                  </p>
                </div>
              )}
              {!weather && today.weatherFailed && (
                <p className="mt-4 border-t border-white/15 pt-4 text-sm text-muted-foreground">
                  The weather isn't available right now.
                </p>
              )}
            </div>
          </>
        ) : (
          <p className="self-center text-center text-xl text-muted-foreground" role="status">
            {today.failed
              ? "Your wardrobe couldn't load. Check the connection."
              : "Getting today's fit"}
          </p>
        )}
      </div>

      {controls && (
        <footer
          className="absolute inset-x-0 bottom-0 bg-black/85 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4 backdrop-blur"
          onClick={(e) => e.stopPropagation()}
        >
          <nav aria-label="Display controls" className="mx-auto flex max-w-md justify-between">
            <Link to="/home" className={CONTROL}>
              <ArrowLeft size={20} /> Home
            </Link>
            <button
              className={CONTROL}
              disabled={!pieces.length || today.worn || today.wear.isPending}
              onClick={() => today.wear.mutate()}
            >
              <Check size={20} /> {today.worn ? "Worn" : "Wear this"}
            </button>
            <button
              className={CONTROL}
              disabled={fit?.source !== "pick" || pieces.length < 2}
              onClick={today.swap}
            >
              <RefreshCw size={20} /> Swap
            </button>
            <TodaySettings today={today} look={look} onLook={setLook}>
              <button className={CONTROL}>
                <SlidersHorizontal size={20} /> Settings
              </button>
            </TodaySettings>
            <button
              className={CONTROL}
              onClick={() => {
                wake.request();
                // Not available on iPhone, where the installed app is already full screen.
                void document.documentElement
                  .requestFullscreen?.({ navigationUI: "hide" })
                  .catch(() => {});
                setControls(false);
              }}
            >
              <Maximize size={20} /> Start
            </button>
          </nav>
          {native && (
            <div className="mt-3 text-center">
              <button
                className="min-h-11 rounded-full border border-white/25 px-5 text-sm"
                onClick={() => native?.openScreenSaver()}
              >
                Show this whenever the phone is charging
              </button>
              <p className="mx-auto mt-2 max-w-xs text-xs text-muted-foreground">
                In the settings that open, choose DripDock. Then tap &ldquo;When to start&rdquo; and
                pick &ldquo;While charging&rdquo;.
              </p>
            </div>
          )}
          <p className="mt-3 text-center text-xs text-muted-foreground" role="status">
            {wake.state === "on"
              ? "The screen will stay on while this page is open."
              : wake.state === "off"
                ? "The screen may switch off. Tap Start, and turn off battery saver."
                : "This browser can't keep the screen on. Set the phone's screen timeout instead."}
          </p>
        </footer>
      )}
    </main>
  );
}

const CONTROL =
  "flex min-w-16 flex-col items-center gap-1.5 rounded-xl px-2 py-2 text-xs disabled:opacity-40";

import { Suspense, type CSSProperties, useEffect, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Check, Maximize, RefreshCw, Shirt, SlidersHorizontal } from "lucide-react";
import { GarmentSticker } from "@/components/LookBoard";
import { tick } from "@/lib/feel";
import { cn } from "@/lib/utils";
import { degrees, LazyFigure } from "@/components/today/TodayCard";
import { Scene } from "@/components/today/Scene";
import { TodaySettings, useFigureLook } from "@/components/today/TodaySettings";
import { native } from "@/lib/native";
import { useToday } from "@/hooks/useToday";
import { followsClothes } from "@/lib/made-for";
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
  const [look, setLook] = useFigureLook();
  const today = useToday({ live: true, mixed: !followsClothes(look) });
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

  // The controls stay for the time it takes them to leave.
  const [shown, setShown] = useState(controls);
  useEffect(() => {
    if (controls) return setShown(true);
    const timer = setTimeout(() => setShown(false), 220);
    return () => clearTimeout(timer);
  }, [controls]);

  const minute = now.getHours() * 60 + now.getMinutes();
  const night = minute >= 23 * 60 || minute < 6 * 60;
  // OLED screens keep a ghost of anything that never moves, so everything drifts a few pixels.
  const drift = `translate(${((minute % 7) - 3) * 2}px, ${((minute % 5) - 2) * 2}px)`;

  // The clock without "am" or "pm", which is smaller beside it.
  const clock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" })
    .formatToParts(now)
    .filter((part) => part.type !== "dayPeriod");
  const lift = native ? "10.5rem" : "6.75rem";

  return (
    <main
      className="dark fixed inset-0 overflow-hidden bg-black text-foreground"
      onClick={() => setControls(true)}
    >
      <div
        className="absolute inset-0 transition-[opacity,transform] duration-1000"
        style={{ transform: drift, opacity: night && !controls ? 0.35 : 1 }}
      >
        {/* A little larger than the screen, so the drift never shows an edge. */}
        <div className="absolute -inset-2 bottom-[14%] overflow-hidden landscape:-bottom-2 landscape:right-1/2">
          <div key={weather?.sky ?? ""} className="fade absolute inset-0 bottom-1">
            <Scene weather={weather} hour={now.getHours()} low />
          </div>
          <div
            aria-hidden
            className="absolute inset-0 bg-[linear-gradient(to_bottom,rgb(0_0_0/.55),rgb(0_0_0/.42)_22%,transparent_36%,transparent_58%,black_97%)] landscape:bg-[linear-gradient(to_right,transparent_70%,black)]"
          />
          {fit && (
            <Suspense>
              <div
                className={cn(
                  "absolute inset-0 origin-top transition-transform duration-400 ease-drawer portrait:bottom-[15%] portrait:top-[calc(var(--inset-top)+9.5rem)]",
                  // Steps back a little, so that the taller controls don't hide the shoes.
                  controls && native && "portrait:scale-[0.78]",
                )}
              >
                <LazyFigure items={today.wearing} look={look} className="h-full" />
              </div>
            </Suspense>
          )}
        </div>

        {/* Only the pieces and links take touches here, so the character can still be turned. */}
        <div className="pointer-events-none absolute inset-0 flex flex-col justify-between gap-5 px-6 pb-7 pt-[calc(var(--inset-top)+2.25rem)] landscape:left-1/2 landscape:px-8">
          <header
            className={cn(
              "[text-shadow:0_1px_14px_rgb(0_0_0/.4)] transition-opacity duration-300",
              controls && "landscape:opacity-0", // The pieces move up into its place.
            )}
          >
            <time className="block text-[clamp(4.5rem,24vw,7.5rem)] font-semibold leading-[0.9] tracking-[-0.055em] tabular-nums landscape:text-[clamp(4rem,11vw,9rem)]">
              {clock
                .map((part) => part.value)
                .join("")
                .trim()}
            </time>
            <p className="mt-3 text-lg font-medium">
              <span>
                {now.toLocaleDateString(undefined, {
                  weekday: "long",
                  day: "numeric",
                  month: "long",
                })}
              </span>
            </p>
          </header>

          {fit ? (
            <section
              // Upright, the controls take the place of the pieces. Lying down, the pieces move up.
              className={cn(
                "transition-[opacity,transform] duration-400 ease-drawer",
                controls && "landscape:-translate-y-(--lift) portrait:opacity-0",
              )}
              style={{ "--lift": lift } as CSSProperties}
            >
              <h1 className="text-[1.75rem] landscape:text-2xl">Today's fit</h1>
              <p className="mt-1 text-[0.9375rem] text-foreground/80">
                {weather
                  ? `Feels like ${degrees(weather.now)}. ${umbrella(weather)}. ${degrees(weather.low)} to ${degrees(weather.high)} today.`
                  : today.noWeather === "failed"
                    ? "The weather isn't available right now."
                    : fit.reasons[0]}
              </p>
              <ul
                key={today.wearing.map((i) => i.id).join()}
                className="stagger mt-3.5 flex gap-2.5"
              >
                {pieces.slice(0, 5).map((item) => (
                  <li key={item.id} className="min-w-0 max-w-24 flex-1">
                    <span className="block aspect-square rounded-2xl bg-white/12 p-1.5">
                      <GarmentSticker item={item} />
                    </span>
                    <span className="mt-1.5 block truncate text-center text-xs font-medium">
                      {item.name}
                    </span>
                  </li>
                ))}
                {today.standIns.map((item) => (
                  <li key={item.id} className="min-w-0 max-w-24 flex-1 text-muted-foreground">
                    <span className="grid aspect-square place-items-center rounded-2xl border-2 border-dashed border-white/25">
                      <Shirt className="size-6 opacity-70" strokeWidth={1.4} aria-hidden />
                    </span>
                    <span className="mt-1.5 block truncate text-center text-xs font-medium">
                      {item.name}
                    </span>
                    <span className="block text-center text-[11px] leading-tight">
                      Stand-in, not yours
                    </span>
                  </li>
                ))}
              </ul>
              {today.next && <p className="mt-3 text-sm font-medium text-sun">{today.next}</p>}
            </section>
          ) : (
            <p className="text-lg text-muted-foreground" role="status">
              {today.failed
                ? "Your wardrobe couldn't load. Check the connection."
                : "Getting today's fit"}
            </p>
          )}
        </div>
      </div>

      {shown && (
        <footer
          className={cn(
            "absolute inset-x-0 bottom-0 px-4 pb-[calc(var(--inset-bottom)+1rem)] transition-[opacity,transform] duration-300 ease-drawer landscape:left-1/2",
            "starting:translate-y-6 starting:opacity-0 motion-reduce:starting:translate-y-0",
            !controls && "pointer-events-none translate-y-6 opacity-0 duration-200",
          )}
          onClick={(e) => e.stopPropagation()}
        >
          {native && (
            <button
              className="press mx-auto mb-2.5 block w-full max-w-md rounded-3xl bg-sun px-5 py-3 text-left text-sun-foreground"
              onClick={() => native?.openScreenSaver()}
            >
              <span className="block text-[0.9375rem] font-semibold">
                Show this whenever the phone is charging
              </span>
              <span className="block text-xs leading-snug opacity-80">
                Choose DripDock there. Then set &ldquo;When to start&rdquo; to &ldquo;While
                charging&rdquo;.
              </span>
            </button>
          )}
          <nav
            aria-label="Display controls"
            className="glass mx-auto flex max-w-md justify-between rounded-[1.75rem] p-1"
          >
            <Link to="/home" className={CONTROL}>
              <ArrowLeft className={ICON} /> Home
            </Link>
            <button
              className={CONTROL}
              disabled={!pieces.length || today.worn || today.wear.isPending}
              onClick={() => {
                tick();
                today.wear.mutate();
              }}
            >
              <Check className={cn(ICON, today.worn && "pop")} key={String(today.worn)} />{" "}
              {today.worn ? "Worn" : "Wear this"}
            </button>
            <button
              className={CONTROL}
              disabled={fit?.source !== "pick" || pieces.length < 2}
              onClick={() => {
                tick();
                today.swap();
              }}
            >
              <RefreshCw className={ICON} /> Swap
            </button>
            <TodaySettings today={today} look={look} onLook={setLook}>
              <button className={CONTROL}>
                <SlidersHorizontal className={ICON} /> Settings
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
              <Maximize className={ICON} /> Start
            </button>
          </nav>
          <p className="mt-2 text-center text-xs text-muted-foreground" role="status">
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

const ICON = "size-5";
const CONTROL =
  "press flex h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-3xl text-xs font-medium active:bg-white/10 disabled:opacity-40";

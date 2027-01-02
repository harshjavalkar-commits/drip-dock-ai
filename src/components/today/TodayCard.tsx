import { lazy, Suspense, useEffect } from "react";
import { Link } from "@tanstack/react-router";
import {
  Check,
  ChevronRight,
  CloudSun,
  MonitorSmartphone,
  RefreshCw,
  Share2,
  Shirt,
  SlidersHorizontal,
} from "lucide-react";
import { GarmentSticker } from "@/components/LookBoard";
import { Button } from "@/components/ui/button";
import { ShareOutfit } from "@/components/ShareOutfit";
import { PieceTile } from "@/components/PieceTile";
import { isNight, Scene } from "@/components/today/Scene";
import { TodaySettings, useFigureLook } from "@/components/today/TodaySettings";
import { useToday } from "@/hooks/useToday";
import { openPiece, STAGE_AT_TOP, tick, underStatusBar } from "@/lib/feel";
import { followsClothes } from "@/lib/made-for";
import { umbrella } from "@/lib/today";
import { cn } from "@/lib/utils";

// The 3D library is large, so it only loads where the character is shown.
export const LazyFigure = lazy(() => import("@/components/today/TodayFigure"));

export const degrees = (n: number) => `${Math.round(n)}°`;

/** The top of Home: the character in today's weather, and the sheet that says what it wears. */
export function TodayCard({ hello }: { hello: string }) {
  const [look, setLook] = useFigureLook();
  const today = useToday({ mixed: !followsClothes(look) });
  const { fit, pieces, weather } = today;

  const night = isNight(today.now.getHours());
  useEffect(() => {
    const atTop = window.matchMedia(STAGE_AT_TOP);
    const tell = () => underStatusBar({ night: night && atTop.matches });
    tell();
    atTop.addEventListener("change", tell);
    return () => {
      atTop.removeEventListener("change", tell);
      underStatusBar({ night: false });
    };
  }, [night]);

  return (
    <section
      aria-labelledby="today-title"
      className="max-md:-mx-(--gutter) max-md:-mt-[calc(var(--bar)+0.25rem)] md:surface md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] md:overflow-clip short:-mt-13"
    >
      <div
        data-stage
        className={cn(
          // The colour before the sky fades in, as in phone/index.html.
          night ? "bg-[#1b1f45]" : "bg-[#a9d6dc]",
          "relative h-[max(24rem,58svh)] overflow-hidden max-md:[clip-path:inset(0)] md:h-auto md:min-h-[32rem] short:min-h-0 short:overflow-clip",
        )}
      >
        <div className="stage-drift absolute inset-0 short:sticky short:inset-auto short:top-(--top) short:h-[calc(100dvh-var(--top))]">
          {/* The sky of the previous weather is replaced without a cut. */}
          <div key={weather?.sky ?? ""} className="fade absolute inset-0">
            <Scene weather={weather} hour={today.now.getHours()} />
          </div>
          {fit && (
            <Suspense>
              <div className="absolute inset-0 max-md:bottom-6 max-md:top-[calc(var(--top)+1rem)]">
                <LazyFigure items={today.wearing} look={look} className="h-full" />
              </div>
            </Suspense>
          )}
        </div>
        {fit && (
          <div className="absolute bottom-11 right-4 flex gap-2 md:bottom-4 short:bottom-auto short:top-[calc(100dvh-var(--top)-4.25rem)]">
            <ShareOutfit
              title={fit.source === "plan" ? fit.title : "Today's fit"}
              weather={weather}
              hour={today.now.getHours()}
            >
              <button
                aria-label="Share this outfit"
                className="glass press grid size-11 place-items-center rounded-full"
              >
                <Share2 className="size-5" strokeWidth={1.9} />
              </button>
            </ShareOutfit>
            <TodaySettings today={today} look={look} onLook={setLook}>
              <button
                aria-label="Settings"
                className="glass press grid size-11 place-items-center rounded-full"
              >
                <SlidersHorizontal className="size-5" strokeWidth={1.9} />
              </button>
            </TodaySettings>
          </div>
        )}
      </div>

      <div className="relative flex min-w-0 flex-col bg-background px-(--gutter) pt-6 max-md:-mt-7 max-md:rounded-t-[1.75rem] md:bg-card md:p-7">
        <h1 className="text-[0.9375rem] font-medium tracking-normal text-muted-foreground">
          {hello}
        </h1>
        <h2
          id="today-title"
          className="mt-0.5 text-[2.125rem] font-bold leading-[1.08] tracking-[-0.032em]"
        >
          {fit?.source === "plan" ? fit.title : "Today's fit"}
        </h2>
        {!today.ready || !fit ? (
          <div role="status" aria-label="Loading">
            <div className="waiting mt-3 h-4 w-52 rounded-full" />
            <div className="mt-6 flex gap-3 overflow-hidden">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="waiting h-28 w-24 shrink-0 rounded-2xl" />
              ))}
            </div>
            <div className="waiting mt-7 h-13 rounded-full" />
          </div>
        ) : (
          <>
            {weather ? (
              <p className="fade mt-2 flex items-center gap-2 text-[0.9375rem]">
                <CloudSun className="size-5 shrink-0 text-clay" strokeWidth={1.9} aria-hidden />
                Feels like {degrees(weather.now)}. {umbrella(weather)}.
              </p>
            ) : (
              <p className="mt-2 text-[0.9375rem] text-muted-foreground">
                {
                  {
                    failed: "The weather isn't available, so this goes by the season.",
                    "no-city": "Add your city in Settings to dress for the weather.",
                    coming: "Checking the weather.",
                  }[today.noWeather]
                }
              </p>
            )}
            {/* A new outfit brings its own list in, one piece after the other. */}
            <ul
              key={today.wearing.map((i) => i.id).join()}
              className="stagger bleed mt-5 snap-x gap-3 pb-1 md:-mx-7 md:px-7"
            >
              {pieces.map((item) => (
                <li key={item.id} className="w-24 shrink-0 snap-start">
                  <Link
                    to="/item/$itemId"
                    params={{ itemId: item.id }}
                    onClick={(e) => openPiece(e.currentTarget)}
                    className="press block"
                  >
                    <span className="block aspect-[5/6] rounded-2xl bg-card p-2 shadow-[var(--shadow-soft)] md:bg-muted md:shadow-none">
                      <PieceTile place="today" id={item.id} className="block h-full">
                        <GarmentSticker item={item} />
                      </PieceTile>
                    </span>
                    <span className="mt-2 block truncate text-[0.8125rem] font-medium">
                      {item.name}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {item.brand || item.category}
                    </span>
                  </Link>
                </li>
              ))}
              {today.standIns.map((item) => (
                <li key={item.id} className="w-24 shrink-0 snap-start text-muted-foreground">
                  <span className="grid aspect-[5/6] place-items-center rounded-2xl border-2 border-dashed border-input">
                    <Shirt className="size-7 opacity-60" strokeWidth={1.4} aria-hidden />
                  </span>
                  <span className="mt-2 block truncate text-[0.8125rem] font-medium">
                    {item.name}
                  </span>
                  <span className="block text-xs leading-tight">Stand-in, not yours</span>
                </li>
              ))}
            </ul>
            {today.next && (
              <Link
                to="/upload"
                className="press mt-5 flex items-center justify-between gap-3 rounded-2xl bg-sun px-4 py-3.5 text-[0.9375rem] font-semibold text-sun-foreground"
              >
                {today.next}
                <ChevronRight className="size-5 shrink-0" aria-hidden />
              </Link>
            )}
            <p className="mt-5 text-[0.9375rem] leading-relaxed text-muted-foreground">
              {fit.reasons.join(" ")}
            </p>
            {pieces.length > 0 && (
              <div className="mt-5 flex gap-2.5 md:mb-6">
                <Button
                  className={cn(
                    "h-13 min-w-0 flex-1 text-base",
                    today.worn && "bg-sun text-sun-foreground disabled:opacity-100",
                  )}
                  disabled={today.worn || today.wear.isPending}
                  onClick={() => {
                    tick();
                    today.wear.mutate();
                  }}
                >
                  <Check key={String(today.worn)} className={today.worn ? "pop size-5" : ""} />
                  {today.worn ? "Worn today" : "Wear this"}
                </Button>
                {fit.source === "pick" && pieces.length > 1 && (
                  <Button
                    variant="outline"
                    className="h-13 px-5"
                    onClick={() => {
                      tick();
                      today.swap();
                    }}
                  >
                    <RefreshCw /> Swap
                  </Button>
                )}
              </div>
            )}
            <div className="rows mt-6 md:mt-auto md:bg-muted md:shadow-none">
              <Link to="/today" className="row">
                <MonitorSmartphone className="size-5.5 shrink-0 text-primary" strokeWidth={1.7} />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">Phone display</span>
                  <span className="block text-[0.8125rem] leading-snug text-muted-foreground">
                    Show this on a phone while it charges
                  </span>
                </span>
                <ChevronRight className="size-5 text-muted-foreground/70" aria-hidden />
              </Link>
              {pieces.length > 0 && (
                <Link to="/outfits" search={{ items: fit.ids.join(",") }} className="row">
                  <Shirt className="size-5.5 shrink-0 text-primary" strokeWidth={1.7} />
                  <span className="flex-1 font-medium">Change this outfit</span>
                  <ChevronRight className="size-5 text-muted-foreground/70" aria-hidden />
                </Link>
              )}
            </div>
          </>
        )}
      </div>
    </section>
  );
}

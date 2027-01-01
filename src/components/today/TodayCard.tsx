import { lazy, Suspense } from "react";
import { Link } from "@tanstack/react-router";
import { Check, CloudSun, Layers3, MonitorSmartphone, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Scene } from "@/components/today/Scene";
import { TodaySettings, useFigureLook } from "@/components/today/TodaySettings";
import { useToday } from "@/hooks/useToday";
import { umbrella } from "@/lib/today";

// The 3D library is large, so it only loads where the character is shown.
export const LazyFigure = lazy(() => import("@/components/today/TodayFigure"));

export const degrees = (n: number) => `${Math.round(n)}°`;

export function TodayCard() {
  const today = useToday();
  const [look, setLook] = useFigureLook();
  const { fit, pieces, weather } = today;

  if (!today.ready)
    return (
      <div className="h-96 animate-pulse rounded-3xl bg-muted" role="status" aria-label="Loading" />
    );
  if (!fit) return null;

  return (
    <section
      aria-labelledby="today-title"
      className="surface grid overflow-hidden md:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]"
    >
      <div className="relative h-96 overflow-hidden md:h-auto md:min-h-[28rem]">
        <Scene weather={weather} hour={today.now.getHours()} />
        <Suspense>
          <LazyFigure items={today.wearing} look={look} className="h-full" />
        </Suspense>
      </div>
      <div className="flex flex-col p-5 sm:p-7">
        <h2 id="today-title" className="text-4xl">
          {fit.source === "plan" ? fit.title : "Today's fit"}
        </h2>
        {weather ? (
          <p className="mt-2 flex items-center gap-2 text-sm text-muted-foreground">
            <CloudSun size={16} aria-hidden />
            Feels like {degrees(weather.now)}. {umbrella(weather)}.
          </p>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">
            {today.weatherFailed
              ? "The weather isn't available, so this goes by the season."
              : "Add your city in Settings to dress for the weather."}
          </p>
        )}
        <ul className="mt-5 divide-y">
          {pieces.map((item) => (
            <li key={item.id}>
              <Link
                to="/item/$itemId"
                params={{ itemId: item.id }}
                className="flex items-baseline justify-between gap-3 py-2.5"
              >
                <span className="min-w-0 truncate">{item.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {item.brand || item.category}
                </span>
              </Link>
            </li>
          ))}
          {today.standIns.map((item) => (
            <li
              key={item.id}
              className="flex items-baseline justify-between gap-3 py-2.5 text-muted-foreground"
            >
              <span className="min-w-0 truncate">{item.name}</span>
              <span className="shrink-0 rounded-full border border-dashed border-current px-2 py-0.5 text-xs">
                Stand-in, not yours
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
          {fit.reasons.join(" ")}
          {today.next && (
            <>
              {" "}
              <Link
                to="/upload"
                className="font-medium text-foreground underline underline-offset-4"
              >
                {today.next}
              </Link>
            </>
          )}
        </p>
        <div className="mt-auto flex flex-wrap gap-2 pt-6">
          {pieces.length > 0 && (
            <Button
              className="h-11 rounded-full px-5"
              disabled={today.worn || today.wear.isPending}
              onClick={() => today.wear.mutate()}
            >
              <Check size={16} /> {today.worn ? "Worn today" : "Wear this"}
            </Button>
          )}
          {fit.source === "pick" && pieces.length > 1 && (
            <Button variant="outline" className="h-11 rounded-full bg-card" onClick={today.swap}>
              <RefreshCw size={16} /> Swap
            </Button>
          )}
          {pieces.length > 0 && (
            <Button asChild variant="outline" className="h-11 rounded-full bg-card">
              <Link to="/studio" search={{ items: fit.ids.join(",") }}>
                <Layers3 size={16} /> Open in Studio
              </Link>
            </Button>
          )}
          <Button asChild variant="outline" className="h-11 rounded-full bg-card">
            <Link to="/today">
              <MonitorSmartphone size={16} /> Phone display
            </Link>
          </Button>
          <TodaySettings today={today} look={look} onLook={setLook} />
        </div>
      </div>
    </section>
  );
}

import { useMemo, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useDeviceState, type useToday } from "@/hooks/useToday";
import { findPlaces } from "@/lib/weather";
import {
  BODIES,
  DEFAULT_LOOK,
  HAIR_COLORS,
  HAIR_STYLES,
  SKIN_TONES,
  type FigureLook,
} from "@/lib/figure-look";

export function useFigureLook() {
  const [saved, save] = useDeviceState<Partial<FigureLook>>("dripdock:figure", DEFAULT_LOOK);
  // A look saved by an earlier version may lack newer options.
  const look = useMemo<FigureLook>(() => ({ ...DEFAULT_LOOK, ...saved }), [saved]);
  return [look, save] as const;
}

export function TodaySettings({
  today,
  look,
  onLook,
  children,
}: {
  today: ReturnType<typeof useToday>;
  look: FigureLook;
  onLook: (look: FigureLook) => void;
  children?: React.ReactNode;
}) {
  const [query, setQuery] = useState("");
  const search = useMutation({ mutationFn: findPlaces });

  return (
    <Dialog>
      <DialogTrigger asChild>
        {children ?? (
          <Button variant="outline" className="h-11 rounded-full bg-card">
            <SlidersHorizontal size={16} /> Settings
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="display text-3xl">Today's fit</DialogTitle>
          <DialogDescription>
            Your city is saved to your profile. The character is set on each device.
          </DialogDescription>
        </DialogHeader>

        <section className="space-y-3">
          <h3 className="text-sm font-medium">City for the weather</h3>
          {today.city && (
            <p className="flex items-center justify-between gap-3 text-sm">
              {today.city}
              <Button variant="ghost" size="sm" onClick={() => today.saveCity.mutate(null)}>
                Remove
              </Button>
            </p>
          )}
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (query.trim().length > 1) search.mutate(query);
            }}
          >
            <Input
              aria-label="City"
              value={query}
              maxLength={80}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search for a city"
              className="h-11"
            />
            <Button type="submit" className="h-11" disabled={search.isPending}>
              Search
            </Button>
          </form>
          {search.isError && (
            <p role="alert" className="text-sm text-destructive">
              The weather service didn't answer. Try again in a moment.
            </p>
          )}
          {search.data?.length === 0 && <p className="text-sm">No city found with that name.</p>}
          <ul className="space-y-1">
            {search.data?.map((place) => (
              <li key={`${place.label}${place.latitude}`}>
                <button
                  className="w-full rounded-lg px-3 py-2.5 text-left text-sm hover:bg-accent"
                  onClick={() =>
                    today.saveCity.mutate(place.label, {
                      onSuccess: () => {
                        search.reset();
                        setQuery("");
                      },
                    })
                  }
                >
                  {place.label}
                </button>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">
            Only the city is sent to{" "}
            <a
              className="underline"
              href="https://open-meteo.com/"
              target="_blank"
              rel="noreferrer"
            >
              Open-Meteo
            </a>
            , which provides the forecast.
          </p>
        </section>

        <section className="space-y-4 border-t pt-4">
          <h3 className="text-sm font-medium">Character</h3>
          <Choices
            label="Model"
            options={Object.entries(BODIES)}
            value={look.body}
            onChange={(value) => {
              const body = value as FigureLook["body"];
              // Each model starts with its own hair. A style the person picked stays.
              const usual = { male: "short", female: "long" } as const;
              const hair = look.hair === usual[look.body] ? usual[body] : look.hair;
              onLook({ ...look, body, hair });
            }}
          />
          <Swatches
            label="Skin"
            colors={SKIN_TONES}
            value={look.skin}
            onChange={(skin) => onLook({ ...look, skin })}
          />
          <Choices
            label="Hair"
            options={Object.entries(HAIR_STYLES)}
            value={look.hair}
            onChange={(hair) => onLook({ ...look, hair: hair as FigureLook["hair"] })}
          />
          <Swatches
            label="Hair colour"
            colors={HAIR_COLORS}
            value={look.hairColor}
            onChange={(hairColor) => onLook({ ...look, hairColor })}
          />
          <Choices
            label="Style"
            options={[
              ["pixel", "Pixel"],
              ["smooth", "Smooth"],
            ]}
            value={look.pixel ? "pixel" : "smooth"}
            onChange={(style) => onLook({ ...look, pixel: style === "pixel" })}
          />
        </section>
      </DialogContent>
    </Dialog>
  );
}

function Swatches(props: {
  label: string;
  colors: string[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div role="group" aria-label={props.label} className="flex flex-wrap items-center gap-2">
      <span className="w-20 text-sm text-muted-foreground">{props.label}</span>
      {props.colors.map((color, i) => (
        <button
          key={color}
          aria-label={`${props.label} ${i + 1}`}
          aria-pressed={props.value === color}
          onClick={() => props.onChange(color)}
          style={{ background: color }}
          className="h-9 w-9 rounded-full border aria-pressed:ring-2 aria-pressed:ring-foreground aria-pressed:ring-offset-2"
        />
      ))}
    </div>
  );
}

function Choices(props: {
  label: string;
  options: [string, string][];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div role="group" aria-label={props.label} className="flex flex-wrap items-center gap-2">
      <span className="w-20 text-sm text-muted-foreground">{props.label}</span>
      {props.options.map(([value, label]) => (
        <button
          key={value}
          aria-pressed={props.value === value}
          onClick={() => props.onChange(value)}
          className="rounded-full border px-3.5 py-2 text-sm aria-pressed:bg-primary aria-pressed:text-primary-foreground"
        >
          {label}
        </button>
      ))}
    </div>
  );
}
